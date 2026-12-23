import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatRateLimiter } from './ChatRateLimiter.js';

test('uses the per-user sorted-set key and returns Retry-After seconds', async () => {
  let captured: unknown[] = [];
  const redis = {
    eval: async (...args: Array<string | number>) => {
      captured = args;
      return [0, 1501];
    },
  };
  const limiter = new ChatRateLimiter(redis);

  const result = await limiter.consume('user-123');

  assert.equal(captured[1], 1);
  assert.equal(captured[2], 'rate-limit:chat:user-123');
  assert.equal(captured[3], 10_000);
  assert.equal(captured[4], 5);
  assert.deepEqual(result, { allowed: false, retryAfterSeconds: 2 });
});

test('surfaces Redis failures to the application', async () => {
  const limiter = new ChatRateLimiter({
    eval: async () => {
      throw new Error('Redis unavailable');
    },
  });

  await assert.rejects(limiter.consume('user-123'), /Redis unavailable/);
});
