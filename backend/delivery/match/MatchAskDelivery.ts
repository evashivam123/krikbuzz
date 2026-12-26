import type { RequestHandler } from 'express';
import { MatchAskApplication } from '../../application/match/MatchAskApplication.js';

export class MatchAskDelivery {
  constructor(private readonly application: MatchAskApplication) {}

  ask: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const answer = await this.application.answer(matchId, request.body);
    response.status(200).json({ answer });
  };
}
