import type { RequestHandler } from 'express';
import { DashboardApplication } from '../../application/match/DashboardApplication.js';

export class MatchDelivery {
  constructor(private readonly application: DashboardApplication) {}

  getDashboard: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const dashboard = await this.application.getDashboard(matchId);
    response.status(200).json(dashboard);
  };
}
