import type { OverCompletedEvent } from '../../models/match/OutboxEvent.js';
import type { LeaderboardEntry, PredictionRepository } from '../../repository/predictions/PredictionRepository.js';

export interface LeaderboardBroadcast {
  matchId: string;
  matchCycle: number;
  leaderboard: LeaderboardEntry[];
}

export class PredictionSettlementWorker {
  constructor(
    private readonly repository: PredictionRepository,
    private readonly broadcastLeaderboard: (event: LeaderboardBroadcast) => void = () => {},
  ) {}

  async process(event: OverCompletedEvent): Promise<void> {
    await this.repository.settleOver(event);
    const leaderboard = await this.repository.getLeaderboard(event.matchId, event.matchCycle);

    try {
      this.broadcastLeaderboard({
        matchId: event.matchId,
        matchCycle: event.matchCycle,
        leaderboard,
      });
    } catch (error: unknown) {
      console.error(
        `Unable to broadcast leaderboard for match cycle ${event.matchCycle}:`,
        error,
      );
    }
  }
}
