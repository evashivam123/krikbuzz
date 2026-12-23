import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatApplication, ChatRateLimitError } from './ChatApplication.js';
import type { ChatBroadcast } from './ChatApplication.js';
import type { ChatRepository, ChatMessage } from '../../repository/chat/ChatRepository.js';
import type { ChatRateLimiter } from './ChatRateLimiter.js';

const userId = '507f1f77bcf86cd799439011';
const createdAt = '2026-03-01T10:00:00.000Z';

function message(id: string, date = createdAt): ChatMessage {
  return {
    id,
    matchId: 'demo',
    matchCycle: 1,
    userId,
    userName: 'Test User',
    text: `Message ${id}`,
    createdAt: date,
  };
}

function createApplication(options: {
  matchCycle?: number | null;
  rateLimit?: { allowed: boolean; retryAfterSeconds: number };
  onConsume?: () => void;
  moderate?: (text: string) => Promise<{ allowed: boolean; reason?: string }>;
  messages?: ChatMessage[];
  broadcast?: (event: ChatBroadcast) => void;
} = {}) {
  const saved: Array<Parameters<ChatRepository['createMessage']>[0]> = [];
  const broadcasts: unknown[] = [];
  const requestedHistorySizes: number[] = [];
  const repository = {
    getMatchCycle: async (matchId: string) =>
      options.matchCycle === undefined ? (matchId === 'demo' ? 1 : null) : options.matchCycle,
    createMessage: async (input: Parameters<ChatRepository['createMessage']>[0]) => {
      saved.push(input);
      return message('message-1');
    },
    listMessages: async (_matchId: string, _matchCycle: number, limit: number) => {
      requestedHistorySizes.push(limit);
      return (options.messages ?? []).slice(0, limit);
    },
  } satisfies Pick<ChatRepository, 'getMatchCycle' | 'createMessage' | 'listMessages'>;
  const rateLimiter = {
    consume: async () => {
      options.onConsume?.();
      return options.rateLimit ?? { allowed: true, retryAfterSeconds: 0 };
    },
  } satisfies Pick<ChatRateLimiter, 'consume'>;
  const application = new ChatApplication(
    repository,
    rateLimiter,
    options.broadcast ?? ((event) => broadcasts.push(event)),
    options.moderate ?? (async () => ({ allowed: true })),
  );
  return { application, saved, broadcasts, requestedHistorySizes };
}

test('persists and broadcasts approved messages with the authenticated identity', async () => {
  const { application, saved, broadcasts } = createApplication();
  const result = await application.sendMessage(userId, 'demo', { text: '  What a six!  ' });

  assert.equal(result.userName, 'Test User');
  assert.deepEqual(saved, [{
    matchId: 'demo',
    matchCycle: 1,
    userId,
    text: 'What a six!',
  }]);
  assert.deepEqual(broadcasts, [{
    type: 'chat',
    matchId: 'demo',
    message: {
      id: 'message-1',
      userId,
      userName: 'Test User',
      text: 'Message message-1',
      createdAt,
    },
  }]);
});

test('counts moderation-rejected messages against the rate limit without saving or broadcasting', async () => {
  let attempts = 0;
  let rateLimitAttempts = 0;
  const { application, saved, broadcasts } = createApplication({
    onConsume: () => {
      rateLimitAttempts += 1;
    },
    moderate: async () => {
      attempts += 1;
      return { allowed: false, reason: 'Abusive language' };
    },
  });

  await assert.rejects(
    application.sendMessage(userId, 'demo', { text: 'you are an idiot' }),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 422,
  );
  assert.equal(attempts, 1);
  assert.equal(rateLimitAttempts, 1);
  assert.equal(saved.length, 0);
  assert.equal(broadcasts.length, 0);
});

test('returns a rate-limit error with the retry delay', async () => {
  const { application } = createApplication({
    rateLimit: { allowed: false, retryAfterSeconds: 7 },
  });

  await assert.rejects(
    application.sendMessage(userId, 'demo', { text: 'Hello' }),
    (error: unknown) =>
      error instanceof ChatRateLimitError &&
      error.statusCode === 429 &&
      error.retryAfterSeconds === 7,
  );
});

test('rejects invalid text and unknown matches before persistence', async () => {
  const { application, saved } = createApplication();
  await assert.rejects(application.sendMessage(userId, 'demo', { text: '  ' }));
  await assert.rejects(application.sendMessage(userId, 'demo', { text: 'x'.repeat(501) }));
  await assert.rejects(application.sendMessage(userId, 'missing-match', { text: 'Hello' }));
  assert.equal(saved.length, 0);
});

test('returns history in chronological order with an older-page cursor', async () => {
  const latestFirst = [
    message('507f1f77bcf86cd799439013', '2026-03-03T10:00:00.000Z'),
    message('507f1f77bcf86cd799439012', '2026-03-02T10:00:00.000Z'),
    message('507f1f77bcf86cd799439011', '2026-03-01T10:00:00.000Z'),
  ];
  const { application, requestedHistorySizes } = createApplication({ messages: latestFirst });
  const page = await application.getHistory('demo', '2');

  assert.deepEqual(page.messages.map((item) => item.id), [
    '507f1f77bcf86cd799439012',
    '507f1f77bcf86cd799439013',
  ]);
  assert.ok(page.nextCursor);
  assert.equal(
    Buffer.from(page.nextCursor, 'base64url').toString(),
    '2026-03-02T10:00:00.000Z|507f1f77bcf86cd799439012',
  );
  assert.equal(requestedHistorySizes[0], 3);
  await application.getHistory('demo');
  assert.equal(requestedHistorySizes[1], 51);
  await application.getHistory('demo', '100');
  assert.equal(requestedHistorySizes[2], 101);
  await assert.rejects(application.getHistory('demo', '101'));
  await assert.rejects(application.getHistory('demo', '10', 'invalid-cursor'));
});

test('returns 503 when Redis rate limiting is unavailable', async () => {
  const unavailable = new ChatApplication(
    {
      getMatchCycle: async () => 1,
      createMessage: async () => message('unused'),
      listMessages: async () => [],
    },
    {
      consume: async () => {
        throw new Error('Redis unavailable');
      },
    },
    () => {},
  );

  await assert.rejects(
    unavailable.sendMessage(userId, 'demo', { text: 'Hello' }),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 503,
  );
});
