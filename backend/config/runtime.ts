export interface RuntimeConfig {
  mongoUri: string;
  jwtSecret: string;
  snsTopicArn: string;
  commentaryQueueUrl: string;
  predictionQueueUrl: string;
  matchCleanupQueueUrl: string;
  redisUrl: string;
  port: number;
  ballIntervalMs: number;
  commentaryWorkerConcurrency: number;
  predictionWorkerConcurrency: number;
  sqsVisibilityTimeout: number;
  matchCacheTtlSeconds: number;
  recentBallsLimit: number;
}

export function getRuntimeConfig(environment: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const mongoUri = environment.MONGODB_URI;
  const jwtSecret = environment.JWT_SECRET;
  const snsTopicArn = environment.SNS_TOPIC_ARN;
  const commentaryQueueUrl = environment.COMMENTARY_QUEUE_URL;
  const predictionQueueUrl = environment.PREDICTION_QUEUE_URL;
  const matchCleanupQueueUrl = environment.MATCH_CLEANUP_QUEUE_URL;
  const redisUrl = environment.REDIS_URL ?? 'redis://127.0.0.1:6379';
  const port = Number(environment.PORT ?? 3000);
  const ballIntervalMs = Number(environment.BALL_INTERVAL_MS ?? 3000);
  const commentaryWorkerConcurrency = Number(environment.COMMENTARY_WORKER_CONCURRENCY ?? 5);
  const predictionWorkerConcurrency = Number(environment.PREDICTION_WORKER_CONCURRENCY ?? 5);
  const sqsVisibilityTimeout = Number(environment.SQS_VISIBILITY_TIMEOUT ?? 60);
  const matchCacheTtlSeconds = Number(environment.MATCH_CACHE_TTL_SECONDS ?? 3600);
  const recentBallsLimit = Number(environment.RECENT_BALLS_LIMIT ?? 2);

  if (!mongoUri) {
    throw new Error('MONGODB_URI must be set');
  }

  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters');
  }

  if (!snsTopicArn) {
    throw new Error('SNS_TOPIC_ARN must be set');
  }

  if (!commentaryQueueUrl) {
    throw new Error('COMMENTARY_QUEUE_URL must be set');
  }

  if (!predictionQueueUrl) {
    throw new Error('PREDICTION_QUEUE_URL must be set');
  }

  if (!matchCleanupQueueUrl) {
    throw new Error('MATCH_CLEANUP_QUEUE_URL must be set');
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }

  if (!Number.isSafeInteger(ballIntervalMs) || ballIntervalMs < 1) {
    throw new Error('BALL_INTERVAL_MS must be a positive integer');
  }

  if (!Number.isSafeInteger(commentaryWorkerConcurrency) || commentaryWorkerConcurrency < 1) {
    throw new Error('COMMENTARY_WORKER_CONCURRENCY must be a positive integer');
  }

  if (!Number.isSafeInteger(predictionWorkerConcurrency) || predictionWorkerConcurrency < 1) {
    throw new Error('PREDICTION_WORKER_CONCURRENCY must be a positive integer');
  }

  if (
    !Number.isInteger(sqsVisibilityTimeout) ||
    sqsVisibilityTimeout < 1 ||
    sqsVisibilityTimeout > 43200
  ) {
    throw new Error('SQS_VISIBILITY_TIMEOUT must be an integer between 1 and 43200 seconds');
  }

  if (!Number.isSafeInteger(matchCacheTtlSeconds) || matchCacheTtlSeconds < 1) {
    throw new Error('MATCH_CACHE_TTL_SECONDS must be a positive integer');
  }

  if (!Number.isSafeInteger(recentBallsLimit) || recentBallsLimit < 1) {
    throw new Error('RECENT_BALLS_LIMIT must be a positive integer');
  }

  return {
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
  };
}
