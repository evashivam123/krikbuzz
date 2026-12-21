import type { Redis } from 'ioredis';
import { predictionKey } from '../../config/redisKeys.js';

export class PredictionCacheService {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
  ) {}

  async hasPrediction(
    userId: string,
    matchId: string,
    matchCycle: number,
    innings: number,
    over: number,
  ): Promise<boolean> {
    try {
      return (await this.redis.exists(
        predictionKey(userId, matchId, matchCycle, innings, over),
      )) > 0;
    } catch (error: unknown) {
      console.warn('Unable to check prediction cache:', error);
      return false;
    }
  }

  async cachePrediction(
    userId: string,
    matchId: string,
    matchCycle: number,
    innings: number,
    over: number,
  ): Promise<void> {
    try {
      await this.redis.set(
        predictionKey(userId, matchId, matchCycle, innings, over),
        '1',
        'EX',
        this.ttlSeconds,
      );
    } catch (error: unknown) {
      console.warn('Unable to update prediction cache:', error);
    }
  }
}
