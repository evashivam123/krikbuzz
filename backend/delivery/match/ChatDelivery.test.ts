import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { ChatApplication } from '../../application/chat/ChatApplication.js';
import type { moderateMessage } from '../../application/chat/MessageModeration.js';
import { HttpError } from '../../errors/HttpError.js';
import type { ChatRepository } from '../../repository/chat/ChatRepository.js';
import type { ChatRateLimiter } from '../../application/chat/ChatRateLimiter.js';
import { ChatDelivery } from './ChatDelivery.js';
import { authenticate } from '../../middleware/authentication.js';

const secret = 'chat-test-secret-that-is-long-enough-to-sign';
const userId = '507f1f77bcf86cd799439011';

function authToken(): string {
  return jwt.sign(
    { id: userId, email: 'fan@example.com', role: 'fan' },
    secret,
    { subject: userId, expiresIn: '1h' },
  );
}

async function setup(
  rateLimit = { allowed: true, retryAfterSeconds: 0 },
  moderation: typeof moderateMessage = async () => ({ allowed: true }),
) {
  const repository = {
    getMatchCycle: async () => 1,
    createMessage: async (input: { matchId: string; matchCycle: number; userId: string; text: string }) => ({
      id: '507f1f77bcf86cd799439012',
      ...input,
      userName: 'Test User',
      createdAt: new Date().toISOString(),
    }),
    listMessages: async () => [],
  } satisfies Pick<ChatRepository, 'getMatchCycle' | 'createMessage' | 'listMessages'>;
  const limiter = {
    consume: async () => rateLimit,
  } satisfies Pick<ChatRateLimiter, 'consume'>;
  const application = new ChatApplication(repository, limiter, undefined, moderation);
  const delivery = new ChatDelivery(application);
  const app = express();
  app.use(express.json());
  app.get('/api/matches/:matchId/chat', delivery.getHistory);
  app.post('/api/matches/:matchId/chat', authenticate(secret), delivery.send);
  const errors: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
    if (error instanceof HttpError) {
      response.status(error.statusCode).json({ error: error.message });
      return;
    }
    response.status(500).json({ error: 'Internal server error' });
  };
  app.use(errors);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  return {
    baseUrl: `http://127.0.0.1:${address.port}/api/matches/demo/chat`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

test('exposes public history and requires authentication to send', async () => {
  const setupResult = await setup();
  try {
    const history = await fetch(setupResult.baseUrl);
    const unauthorized = await fetch(setupResult.baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Hello' }),
    });
    const created = await fetch(setupResult.baseUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${authToken()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Hello' }),
    });

    assert.equal(history.status, 200);
    assert.equal(unauthorized.status, 401);
    assert.equal(created.status, 201);
  } finally {
    await setupResult.close();
  }
});

test('returns HTTP 429 with Retry-After when the user is rate limited', async () => {
  const setupResult = await setup({ allowed: false, retryAfterSeconds: 4 });
  try {
    const limited = await fetch(setupResult.baseUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${authToken()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Hello' }),
    });

    test('returns HTTP 422 when moderation rejects a message', async () => {
      const setupResult = await setup(
        { allowed: true, retryAfterSeconds: 0 },
        async () => ({ allowed: false, reason: 'Abusive language' }),
      );
      try {
        const rejected = await fetch(setupResult.baseUrl, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${authToken()}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ text: 'Not acceptable' }),
        });

        assert.equal(rejected.status, 422);
      } finally {
        await setupResult.close();
      }
    });

    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '4');
  } finally {
    await setupResult.close();
  }
});
