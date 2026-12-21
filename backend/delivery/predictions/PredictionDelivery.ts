import type { RequestHandler } from 'express';
import { PredictionApplication } from '../../application/predictions/PredictionApplication.js';

export class PredictionDelivery {
  constructor(private readonly application: PredictionApplication) {}

  submit: RequestHandler = async (request, response) => {
    if (!request.auth) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const prediction = await this.application.submit(request.auth.id, matchId, request.body);
    response.status(201).json({ prediction });
  };

  getLeaderboard: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const leaderboard = await this.application.getLeaderboard(matchId);
    response.status(200).json({ leaderboard });
  };

  getMine: RequestHandler = async (request, response) => {
    if (!request.auth) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const predictions = await this.application.getMyPredictions(request.auth.id, matchId);
    response.status(200).json({ predictions });
  };
}
