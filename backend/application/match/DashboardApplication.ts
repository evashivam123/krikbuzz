import { HttpError } from '../../errors/HttpError.js';
import type { MatchRepository } from '../../repository/match/MatchRepository.js';

export class DashboardApplication {
  constructor(private readonly repository: MatchRepository) {}

  async getDashboard(matchId: string) {
    const dashboard = await this.repository.getDashboard(matchId);
    if (!dashboard) {
      throw new HttpError('Match not found', 404);
    }

    return dashboard;
  }
}
