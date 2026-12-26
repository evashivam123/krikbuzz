import 'dotenv/config';
import express, { type ErrorRequestHandler } from 'express';
import type { Server } from 'node:http';
import { AuthApplication } from './application/auth/AuthApplication.js';
import { connectToDatabase, disconnectFromDatabase } from './config/database.js';
import { getAwsClientConfig } from './config/aws.js';
import { getRuntimeConfig } from './config/runtime.js';
import { AuthDelivery } from './delivery/auth/AuthDelivery.js';
import { HttpError } from './errors/HttpError.js';
import { BallScheduler } from './application/match/BallScheduler.js';
import { OutboxWorker } from './application/match/OutboxWorker.js';
import { CommentaryWorker } from './application/commentary/CommentaryWorker.js';
import { ChatApplication } from './application/chat/ChatApplication.js';
import { ChatRateLimiter } from './application/chat/ChatRateLimiter.js';
import { DashboardApplication } from './application/match/DashboardApplication.js';
import { DashboardCacheService } from './application/match/DashboardCacheService.js';
import { RecentBallCacheService } from './application/match/RecentBallCacheService.js';
import { createSqsClient } from './delivery/commentary/SqsClient.js';
import { SqsConsumer } from './delivery/commentary/SqsConsumer.js';
import { MatchDelivery } from './delivery/match/MatchDelivery.js';
import { SnsPublisher } from './delivery/match/SnsPublisher.js';
import { MatchWebSocketHub } from './delivery/match/MatchWebSocketHub.js';
import { MatchWebSocketGateway } from './delivery/match/MatchWebSocketGateway.js';
import { ChatDelivery } from './delivery/match/ChatDelivery.js';
import { MatchCycleCleanupSqsConsumer } from './delivery/match/MatchCycleCleanupSqsConsumer.js';
import { createRedisClient, connectToRedis } from './config/redis.js';
import { MatchRepository } from './repository/match/MatchRepository.js';
import { OutboxRepository } from './repository/match/OutboxRepository.js';
import { CommentaryRepository } from './repository/commentary/CommentaryRepository.js';
import { AuthRepository } from './repository/auth/AuthRepository.js';
import { AuthRouter } from './router/AuthRouter.js';
import { MatchRouter } from './router/match/MatchRouter.js';
import { MatchSimulationApplication } from './application/match/MatchSimulationApplication.js';
import { MatchAskApplication } from './application/match/MatchAskApplication.js';
import { authenticate, authorizeRoles } from './middleware/authentication.js';
import { createCorsMiddleware } from './middleware/cors.js';
import { PredictionApplication } from './application/predictions/PredictionApplication.js';
import { PredictionCacheService } from './application/predictions/PredictionCacheService.js';
import { PredictionSettlementWorker } from './application/predictions/PredictionSettlementWorker.js';
import { PredictionDelivery } from './delivery/predictions/PredictionDelivery.js';
import { PredictionSqsConsumer } from './delivery/predictions/PredictionSqsConsumer.js';
import { PredictionRepository } from './repository/predictions/PredictionRepository.js';
import { ChatRepository } from './repository/chat/ChatRepository.js';
import { MatchCycleCleanupRepository } from './repository/match/MatchCycleCleanupRepository.js';
import { MatchCycleCleanupWorker } from './application/match/MatchCycleCleanupWorker.js';
import { MatchAskDelivery } from './delivery/match/MatchAskDelivery.js';
import type { Redis } from 'ioredis';

export function createApp(
  jwtSecret: string,
  matchRepository: MatchRepository,
  ballScheduler: BallScheduler,
  predictionApplication: PredictionApplication,
  chatDelivery?: ChatDelivery,
) {
  const app = express();
  const authApplication = new AuthApplication(new AuthRepository(), jwtSecret);
  const authDelivery = new AuthDelivery(authApplication);
  const authRouter = new AuthRouter(authDelivery);
  const dashboardApplication = new DashboardApplication(matchRepository);
  const matchDelivery = new MatchDelivery(
    dashboardApplication,
    new MatchSimulationApplication(ballScheduler),
  );
  const matchAskDelivery = new MatchAskDelivery(new MatchAskApplication(dashboardApplication));
  const predictionDelivery = new PredictionDelivery(predictionApplication);
  const matchRouter = new MatchRouter(
    matchDelivery,
    predictionDelivery,
    authenticate(jwtSecret),
    authorizeRoles('admin'),
    matchAskDelivery,
    chatDelivery,
  );

  app.use(createCorsMiddleware());
  app.use(express.json({ limit: '10kb' }));
  app.get('/api/health', (_request, response) => {
    response.status(200).json({ status: 'ok' });
  });
  app.use('/api/auth', authRouter.router);
  app.use('/api/matches', matchRouter.router);
  app.use(errorHandler);

  return app;
}

const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  if (error instanceof HttpError) {
    response.status(error.statusCode).json({ error: error.message });
    return;
  }

  if (isRequestParsingError(error)) {
    const statusCode = error.status;
    const message = statusCode === 413 ? 'Request body is too large' : 'Malformed JSON request body';
    response.status(statusCode).json({ error: message });
    return;
  }

  console.error('Unhandled request error:', error);
  response.status(500).json({ error: 'Internal server error' });
};

function isRequestParsingError(error: unknown): error is { status: 400 | 413 } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    'type' in error &&
    ((error.status === 400 && error.type === 'entity.parse.failed') ||
      (error.status === 413 && error.type === 'entity.too.large'))
  );
}

async function startServer(): Promise<void> {
  const awsClientConfig = getAwsClientConfig();
  const {
    mongoUri,
    jwtSecret,
    snsTopicArn,
    commentaryQueueUrl,
    predictionQueueUrl,
    matchCleanupQueueUrl,
    redisUrl,
    port,
    ballIntervalMs,
    commentaryWorkerConcurrency,
    predictionWorkerConcurrency,
    sqsVisibilityTimeout,
    matchCacheTtlSeconds,
    recentBallsLimit,
  } = getRuntimeConfig();

  let server: Server | undefined;
  let publisher: SnsPublisher | undefined;
  let sqsClient: ReturnType<typeof createSqsClient> | undefined;
  let redisClient: Redis | undefined;
  let ballScheduler: BallScheduler | undefined;
  let outboxWorker: OutboxWorker | undefined;
  let commentaryConsumer: SqsConsumer | undefined;
  let predictionConsumer: PredictionSqsConsumer | undefined;
  let matchCleanupConsumer: MatchCycleCleanupSqsConsumer | undefined;
  let webSocketHub: MatchWebSocketHub | undefined;

  try {
    redisClient = createRedisClient(redisUrl);
    void connectToRedis(redisClient);
    await connectToDatabase(mongoUri);
    await new AuthRepository().migrateMissingRoles();

    const dashboardCache = new DashboardCacheService(redisClient, matchCacheTtlSeconds);
    const recentBallCache = new RecentBallCacheService(
      redisClient,
      recentBallsLimit,
      matchCacheTtlSeconds,
    );
    const matchRepository = new MatchRepository(
      dashboardCache,
      recentBallCache,
      recentBallsLimit,
    );
    await matchRepository.initialize();
    const predictionRepository = new PredictionRepository();
    await predictionRepository.initialize();
    const chatRepository = new ChatRepository();
    await chatRepository.initialize();
    publisher = new SnsPublisher(awsClientConfig, snsTopicArn);
    webSocketHub = new MatchWebSocketHub();
    ballScheduler = new BallScheduler(
      matchRepository,
      ballIntervalMs,
      (event) => webSocketHub?.broadcastBall(event),
    );
    outboxWorker = new OutboxWorker(new OutboxRepository(), publisher);
    sqsClient = createSqsClient(awsClientConfig);
    commentaryConsumer = new SqsConsumer(
      sqsClient,
      new CommentaryWorker(
        new CommentaryRepository(),
        recentBallCache,
        (matchId) => matchRepository.loadRecentBalls(matchId),
        undefined,
        (event) => webSocketHub?.broadcastCommentary(event),
      ),
      {
        queueUrl: commentaryQueueUrl,
        concurrency: commentaryWorkerConcurrency,
        visibilityTimeout: sqsVisibilityTimeout,
      },
    );
    predictionConsumer = new PredictionSqsConsumer(
      sqsClient,
      new PredictionSettlementWorker(predictionRepository, (event) =>
        webSocketHub?.broadcastLeaderboard(event),
      ),
      {
        queueUrl: predictionQueueUrl,
        concurrency: predictionWorkerConcurrency,
        visibilityTimeout: sqsVisibilityTimeout,
      },
    );
    matchCleanupConsumer = new MatchCycleCleanupSqsConsumer(
      sqsClient,
      new MatchCycleCleanupWorker(
        new MatchCycleCleanupRepository(),
        recentBallCache,
      ),
      {
        queueUrl: matchCleanupQueueUrl,
        concurrency: predictionWorkerConcurrency,
        visibilityTimeout: sqsVisibilityTimeout,
      },
    );

    const predictionApplication = new PredictionApplication(
      predictionRepository,
      matchRepository,
      new PredictionCacheService(redisClient, matchCacheTtlSeconds),
    );
    const chatDelivery = new ChatDelivery(
      new ChatApplication(
        chatRepository,
        new ChatRateLimiter(redisClient),
        (event) => webSocketHub?.broadcastChat(event),
      ),
    );
    server = createApp(
      jwtSecret,
      matchRepository,
      ballScheduler,
      predictionApplication,
      chatDelivery,
    ).listen(port);
    new MatchWebSocketGateway(webSocketHub, matchRepository).attach(server);
    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve);
      server!.once('error', reject);
    });

    ballScheduler.start();
    outboxWorker.start();
    commentaryConsumer.start();
    predictionConsumer.start();
    matchCleanupConsumer.start();
    console.log(`Server listening on port ${port}`);

    let shuttingDown = false;
    const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
      console.info(`Received ${signal}; shutting down`);

      try {
        await ballScheduler?.stop();
        await outboxWorker?.stop();
        await commentaryConsumer?.stop();
        await predictionConsumer?.stop();
        await matchCleanupConsumer?.stop();
        await webSocketHub?.close();
        if (server?.listening) {
          await new Promise<void>((resolve, reject) => {
            server!.close((error) => (error ? reject(error) : resolve()));
          });
        }
        publisher?.close();
        sqsClient?.destroy();
        await closeRedis(redisClient);
        await disconnectFromDatabase();
      } catch (error: unknown) {
        console.error('Error during graceful shutdown:', error);
        process.exitCode = 1;
      }
    };

    process.once('SIGINT', () => void shutdown('SIGINT'));
    process.once('SIGTERM', () => void shutdown('SIGTERM'));
  } catch (error: unknown) {
    await ballScheduler?.stop();
    await outboxWorker?.stop();
    await commentaryConsumer?.stop();
    await predictionConsumer?.stop();
    await matchCleanupConsumer?.stop();
    await webSocketHub?.close();
    publisher?.close();
    sqsClient?.destroy();
    await closeRedis(redisClient);
    await disconnectFromDatabase();
    throw error;
  }
}

async function closeRedis(client: Redis | undefined): Promise<void> {
  if (!client) {
    return;
  }

  try {
    if (client.status === 'ready') {
      await client.quit();
      return;
    }
  } catch (error: unknown) {
    console.warn('Graceful Redis shutdown failed; disconnecting:', error);
  }

  client.disconnect();
}

void startServer().catch((error: unknown) => {
  console.error('Failed to start server:', error);
  process.exitCode = 1;
});
