import type { MatchCycleCompletedEvent } from '../../models/match/OutboxEvent.js';
import type { RecentBallCacheService } from './RecentBallCacheService.js';
import type { MatchCycleCleanupRepository } from '../../repository/match/MatchCycleCleanupRepository.js';

export class MatchCycleCleanupWorker {
  constructor(
    private readonly repository: Pick<MatchCycleCleanupRepository, 'cleanupCycle'>,
    private readonly recentBallCache: Pick<RecentBallCacheService, 'removeCycle'>,
  ) {}

  async process(event: MatchCycleCompletedEvent): Promise<boolean> {
    const cleaned = await this.repository.cleanupCycle(event);
    if (!cleaned) {
      console.info(
        `Deferring cleanup for match '${event.matchId}' cycle ${event.matchCycle}; asynchronous processing is still pending`,
      );
      return false;
    }

    await this.recentBallCache.removeCycle(event.matchId, event.matchCycle);
    console.info(`Removed completed match cycle ${event.matchCycle} for '${event.matchId}'`);
    return true;
  }
}
