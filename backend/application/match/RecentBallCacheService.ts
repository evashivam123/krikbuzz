import type { Redis } from 'ioredis';
import { ballKey, ballKeyPrefix, recentBallsKey } from '../../config/redisKeys.js';
import type { CachedBall } from '../../models/match/Ball.js';

const ADD_BALL_SCRIPT = `
local zset = KEYS[1]
local ballKey = KEYS[2]
local prefix = ARGV[1]
local seq = ARGV[2]
local payload = ARGV[3]
local limit = tonumber(ARGV[4])
local ttl = tonumber(ARGV[5])

redis.call('ZADD', zset, seq, seq)
local members = redis.call('ZREVRANGE', zset, 0, -1)
while #members > limit do
  local removed = table.remove(members)
  redis.call('ZREM', zset, removed)
  redis.call('DEL', prefix .. removed)
end

if redis.call('ZSCORE', zset, seq) then
  redis.call('SET', ballKey, payload, 'EX', ttl)
else
  redis.call('DEL', ballKey)
end
redis.call('EXPIRE', zset, ttl)
return redis.call('ZSCORE', zset, seq) and 1 or 0
`;

const REBUILD_SCRIPT = `
local zset = KEYS[1]
local prefix = ARGV[1]
local limit = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local count = tonumber(ARGV[4])
local index = 5

for i = 1, count do
  redis.call('ZADD', zset, ARGV[index], ARGV[index])
  index = index + 2
end

local members = redis.call('ZREVRANGE', zset, 0, -1)
while #members > limit do
  local removed = table.remove(members)
  redis.call('ZREM', zset, removed)
  redis.call('DEL', prefix .. removed)
end

index = 5
for i = 1, count do
  local seq = ARGV[index]
  local payload = ARGV[index + 1]
  local key = prefix .. seq
  if redis.call('ZSCORE', zset, seq) then
    local current = redis.call('GET', key)
    local shouldReplace = not current
    if current then
      local oldOk, oldBall = pcall(cjson.decode, current)
      local newOk, newBall = pcall(cjson.decode, payload)
      if newOk and (
        not oldOk or
        type(oldBall) ~= 'table' or
        (newBall.updatedAt or '') > (oldBall.updatedAt or '') or
        (newBall.commentaryStatus == 'completed' and oldBall.commentaryStatus ~= 'completed')
      ) then
        shouldReplace = true
      end
    end
    if shouldReplace then
      redis.call('SET', key, payload, 'EX', ttl)
    else
      redis.call('EXPIRE', key, ttl)
    end
  else
    redis.call('DEL', key)
  end
  index = index + 2
end

redis.call('EXPIRE', zset, ttl)
return #members
`;

const GET_BALL_SCRIPT = `
if not redis.call('ZSCORE', KEYS[1], ARGV[1]) then
  return false
end
return redis.call('GET', KEYS[2])
`;

const GET_RECENT_SCRIPT = `
local result = {}
local members = redis.call('ZREVRANGE', KEYS[1], 0, tonumber(ARGV[1]) - 1)
for _, seq in ipairs(members) do
  local payload = redis.call('GET', ARGV[2] .. seq)
  if payload then
    table.insert(result, payload)
  end
end
return result
`;

const REMOVE_CYCLE_SCRIPT = `
local zset = KEYS[1]
local prefix = ARGV[1]
local matchCycle = tonumber(ARGV[2])
local members = redis.call('ZRANGE', zset, 0, -1)
local removed = 0

for _, seq in ipairs(members) do
  local key = prefix .. seq
  local payload = redis.call('GET', key)
  if payload then
    local ok, ball = pcall(cjson.decode, payload)
    if ok and tonumber(ball.matchCycle) == matchCycle then
      redis.call('ZREM', zset, seq)
      redis.call('DEL', key)
      removed = removed + 1
    end
  else
    redis.call('ZREM', zset, seq)
  end
end

return removed
`;

const UPDATE_COMMENTARY_SCRIPT = `
if not redis.call('ZSCORE', KEYS[1], ARGV[1]) then
  return 0
end
local payload = redis.call('GET', KEYS[2])
if not payload then
  return 0
end
local ok, ball = pcall(cjson.decode, payload)
if not ok or ball.ballId ~= ARGV[2] then
  return 0
end
ball.commentary = ARGV[3]
ball.commentaryStatus = 'completed'
ball.commentaryGeneratedAt = ARGV[4]
ball.updatedAt = ARGV[4]
redis.call('SET', KEYS[2], cjson.encode(ball), 'EX', ARGV[5])
redis.call('EXPIRE', KEYS[1], ARGV[5])
return 1
`;

export class RecentBallCacheService {
  constructor(
    private readonly redis: Redis,
    private readonly limit: number,
    private readonly ttlSeconds: number,
  ) {}

  async cacheBall(ball: CachedBall): Promise<void> {
    await this.redis.eval(
      ADD_BALL_SCRIPT,
      2,
      recentBallsKey(ball.matchId),
      ballKey(ball.matchId, ball.seq),
      ballKeyPrefix(ball.matchId),
      ball.seq,
      JSON.stringify(ball),
      this.limit,
      this.ttlSeconds,
    );
  }

  async getCachedBall(matchId: string, seq: number, expectedBallId: string): Promise<CachedBall | null> {
    const payload = await this.redis.eval(
      GET_BALL_SCRIPT,
      2,
      recentBallsKey(matchId),
      ballKey(matchId, seq),
      seq,
    );
    if (typeof payload !== 'string') {
      return null;
    }

    try {
      const ball = JSON.parse(payload) as CachedBall;
      return ball.ballId === expectedBallId && ball.matchId === matchId && ball.seq === seq
        ? ball
        : null;
    } catch (error: unknown) {
      console.warn(`Invalid recent-ball cache for match '${matchId}' sequence ${seq}:`, error);
      return null;
    }
  }

  async updateCommentary(
    matchId: string,
    seq: number,
    ballId: string,
    commentary: string,
    generatedAt: Date,
  ): Promise<boolean> {
    const result = await this.redis.eval(
      UPDATE_COMMENTARY_SCRIPT,
      2,
      recentBallsKey(matchId),
      ballKey(matchId, seq),
      seq,
      ballId,
      commentary,
      generatedAt.toISOString(),
      this.ttlSeconds,
    );
    return result === 1;
  }

  async getRecentBalls(matchId: string): Promise<CachedBall[]> {
    const result = await this.redis.eval(
      GET_RECENT_SCRIPT,
      1,
      recentBallsKey(matchId),
      this.limit,
      ballKeyPrefix(matchId),
    );
    if (!Array.isArray(result)) {
      return [];
    }

    return result.flatMap((payload: unknown) => {
      if (typeof payload !== 'string') {
        return [];
      }
      try {
        return [JSON.parse(payload) as CachedBall];
      } catch (error: unknown) {
        console.warn(`Invalid recent-ball entry for match '${matchId}':`, error);
        return [];
      }
    });
  }

  async removeCycle(matchId: string, matchCycle: number): Promise<number> {
    const result = await this.redis.eval(
      REMOVE_CYCLE_SCRIPT,
      1,
      recentBallsKey(matchId),
      ballKeyPrefix(matchId),
      matchCycle,
    );
    if (typeof result !== 'number') {
      throw new Error('Redis returned an invalid result while removing match-cycle cache');
    }
    return result;
  }

  async rebuild(matchId: string, balls: CachedBall[]): Promise<void> {
    const args: Array<string | number> = [
      ballKeyPrefix(matchId),
      this.limit,
      this.ttlSeconds,
      balls.length,
    ];
    for (const ball of balls) {
      args.push(ball.seq, JSON.stringify(ball));
    }

    await this.redis.eval(REBUILD_SCRIPT, 1, recentBallsKey(matchId), ...args);
  }
}
