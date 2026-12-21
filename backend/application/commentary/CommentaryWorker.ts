import {
  generateCommentary,
  type CommentaryBall,
} from './CommentaryGenerator.js';
import type { CommentaryRepository } from '../../repository/commentary/CommentaryRepository.js';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import type { CachedBall } from '../../models/match/Ball.js';

type CommentaryGeneratorFunction = (ball: CommentaryBall) => Promise<string>;

export interface RecentBallCache {
  getCachedBall(matchId: string, seq: number, expectedBallId: string): Promise<CachedBall | null>;
  updateCommentary(
    matchId: string,
    seq: number,
    ballId: string,
    commentary: string,
    generatedAt: Date,
  ): Promise<boolean>;
  rebuild(matchId: string, balls: CachedBall[]): Promise<void>;
}

export interface CommentaryBroadcast {
  matchId: string;
  ballSeq: number;
  text: string;
}

export class CommentaryWorker {
  constructor(
    private readonly repository: CommentaryRepository,
    private readonly recentBallCache: RecentBallCache,
    private readonly loadRecentBalls: (matchId: string) => Promise<CachedBall[]>,
    private readonly commentaryGenerator: CommentaryGeneratorFunction = generateCommentary,
    private readonly broadcastCommentary: (event: CommentaryBroadcast) => void = () => {},
  ) {}

  async processBall(event: Pick<BallGeneratedEvent, 'ballId' | 'matchId' | 'seq'>): Promise<void> {
    let ball: CachedBall | null = null;
    try {
      ball = await this.recentBallCache.getCachedBall(event.matchId, event.seq, event.ballId);
    } catch (error: unknown) {
      console.warn(`Unable to read cached ball seq=${event.seq}; falling back to MongoDB:`, error);
    }

    if (!ball) {
      ball = await this.repository.findForCommentary(event.ballId);
      if (ball) {
        await this.rebuildRecentCacheBestEffort(event.matchId);
      }
    }

    if (!ball) {
      throw new Error(`Ball '${event.ballId}' was not found`);
    }

    if (ball.matchId !== event.matchId || ball.seq !== event.seq) {
      throw new Error(`Ball '${event.ballId}' does not match the received event`);
    }

    const commentary =
      ball.commentaryStatus === 'completed' && ball.commentary
        ? ball.commentary
        : await this.commentaryGenerator(ball);
    const persisted = await this.repository.completeCommentary(event.ballId, commentary, new Date());
    if (persisted.updated) {
      try {
        this.broadcastCommentary({
          matchId: event.matchId,
          ballSeq: event.seq,
          text: persisted.commentary,
        });
      } catch (error: unknown) {
        console.error(`Unable to broadcast commentary for ball seq=${event.seq}:`, error);
      }
    }

    try {
      await this.recentBallCache.updateCommentary(
        event.matchId,
        event.seq,
        event.ballId,
        persisted.commentary,
        persisted.commentaryGeneratedAt,
      );
    } catch (error: unknown) {
      console.warn(`Unable to cache commentary for ball seq=${event.seq}:`, error);
    }
  }

  private async rebuildRecentCacheBestEffort(matchId: string): Promise<void> {
    try {
      await this.recentBallCache.rebuild(matchId, await this.loadRecentBalls(matchId));
    } catch (error: unknown) {
      console.warn(`Unable to rebuild recent-ball cache for match '${matchId}':`, error);
    }
  }
}
