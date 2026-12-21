import 'dotenv/config';
import express, { type ErrorRequestHandler } from 'express';
import { AuthApplication } from './application/auth/AuthApplication.js';
import { connectToDatabase } from './config/database.js';
import { AuthDelivery } from './delivery/auth/AuthDelivery.js';
import { HttpError } from './errors/HttpError.js';
import { AuthRepository } from './repository/auth/AuthRepository.js';
import { AuthRouter } from './router/AuthRouter.js';

export function createApp(jwtSecret: string) {
  const app = express();
  const authApplication = new AuthApplication(new AuthRepository(), jwtSecret);
  const authDelivery = new AuthDelivery(authApplication);
  const authRouter = new AuthRouter(authDelivery);

  app.use(express.json({ limit: '10kb' }));
  app.use('/api/auth', authRouter.router);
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
  const mongoUri = process.env.MONGODB_URI;
  const jwtSecret = process.env.JWT_SECRET;
  const port = Number(process.env.PORT ?? 3000);

  if (!mongoUri) {
    throw new Error('MONGODB_URI must be set');
  }

  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters');
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }

  await connectToDatabase(mongoUri);
  const app = createApp(jwtSecret);
  app.listen(port, () => {
    console.log(`Server listening on port ${port}`);
  });
}

void startServer().catch((error: unknown) => {
  console.error('Failed to start server:', error);
  process.exitCode = 1;
});
