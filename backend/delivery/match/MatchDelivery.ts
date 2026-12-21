import type { RequestHandler } from 'express';
import { DashboardApplication } from '../../application/match/DashboardApplication.js';
import { MatchSimulationApplication } from '../../application/match/MatchSimulationApplication.js';

export class MatchDelivery {
  constructor(
    private readonly application: DashboardApplication,
    private readonly simulationApplication: MatchSimulationApplication,
  ) {}

  getMatches: RequestHandler = async (_request, response) => {
    const matches = await this.application.getMatches();
    response.status(200).json({
      matches: matches.map(({ dashboard, recentBalls }) => ({ ...dashboard, recentBalls })),
    });
  };

  getMatch: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const { dashboard, recentBalls } = await this.application.getMatch(matchId);
    response.status(200).json({ ...dashboard, recentBalls });
  };

  getDashboard: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const dashboard = await this.application.getDashboard(matchId);
    response.status(200).json(dashboard);
  };

  getBallHistory: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const sinceValue = request.query.since;
    let since = 0;
    if (sinceValue !== undefined) {
      if (typeof sinceValue !== 'string' || !/^\d+$/.test(sinceValue)) {
        response.status(400).json({ error: 'since must be a non-negative integer' });
        return;
      }
      since = Number(sinceValue);
      if (!Number.isSafeInteger(since)) {
        response.status(400).json({ error: 'since must be a safe integer' });
        return;
      }
    }

    const balls = await this.application.getBallHistory(matchId, since);
    response.status(200).json({ balls });
  };

  simulate: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const ball = await this.simulationApplication.simulate(matchId);
    response.status(200).json({ ball });
  };
}
