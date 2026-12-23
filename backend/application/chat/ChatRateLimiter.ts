import { randomUUID } from 'node:crypto';

const WINDOW_MS = 10_000;
const MAX_ATTEMPTS = 5;

const CONSUME_ATTEMPT_SCRIPT = `
local key = KEYS[1]
local redisTime = redis.call('TIME')
local now = tonumber(redisTime[1]) * 1000 + math.floor(tonumber(redisTime[2]) / 1000)
local window = tonumber(ARGV[1])
local maxAttempts = tonumber(ARGV[2])
local member = ARGV[3]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= maxAttempts then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryAfter = tonumber(oldest[2]) + window - now
  redis.call('PEXPIRE', key, window)
  return { 0, math.max(1, retryAfter) }
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return { 1, 0 }
`;

export interface ChatRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RedisEvalClient {
  eval(script: string, keyCount: number, ...args: Array<string | number>): Promise<unknown>;
}

export class ChatRateLimiter {
  constructor(private readonly redis: RedisEvalClient) {}

  async consume(userId: string): Promise<ChatRateLimitResult> {
    const result = await this.redis.eval(
      CONSUME_ATTEMPT_SCRIPT,
      1,
      `rate-limit:chat:${userId}`,
      WINDOW_MS,
      MAX_ATTEMPTS,
      randomUUID(),
    );
    if (!Array.isArray(result) || result.length !== 2) {
      throw new Error('Redis returned an invalid chat rate-limit result');
    }

    const allowed = Number(result[0]) === 1;
    const retryAfterMilliseconds = Number(result[1]);
    if (!Number.isFinite(retryAfterMilliseconds)) {
      throw new Error('Redis returned an invalid chat rate-limit delay');
    }

    return {
      allowed,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMilliseconds / 1000)),
    };
  }
}
