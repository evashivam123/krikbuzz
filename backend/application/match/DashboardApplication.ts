import { HttpError } from '../../errors/HttpError.js';
import type { MatchRepository } from '../../repository/match/MatchRepository.js';
import { isValidMatchId } from '../../config/matchValidation.js';

export class DashboardApplication {
  constructor(private readonly repository: MatchRepository) {}

  async getMatches() {
    const matchIds = await this.repository.listMatchIds();
    const matches = await Promise.all(
      matchIds.map((matchId) => this.repository.getDashboardWithRecentBalls(matchId)),
    );
    return matches.filter((match) => match !== null);
  }

  async getMatch(matchId: string) {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }

    const match = await this.repository.getDashboardWithRecentBalls(matchId);
    if (!match) {
      throw new HttpError('Match not found', 404);
    }

    return match;
  }

  async getDashboard(matchId: string) {
    return (await this.getMatch(matchId)).dashboard;
  }

  async getBallHistory(matchId: string, since: number, limit?: number) {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }

    if (!(await this.repository.hasMatch(matchId))) {
      throw new HttpError('Match not found', 404);
    }

    return this.repository.getBallHistory(matchId, since, limit);
  }
}
