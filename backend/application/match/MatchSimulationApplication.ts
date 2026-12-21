import { HttpError } from '../../errors/HttpError.js';
import { MATCH_ID } from './CricketSimulator.js';
import type { BallScheduler } from './BallScheduler.js';
import { isValidMatchId } from '../../config/matchValidation.js';

export class MatchSimulationApplication {
  constructor(private readonly scheduler: BallScheduler) {}

  async simulate(matchId: string) {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }
    if (matchId !== MATCH_ID) {
      throw new HttpError('Match not found', 404);
    }

    return this.scheduler.simulateOnce();
  }
}
