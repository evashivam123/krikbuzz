import { Router } from 'express';
import { MatchDelivery } from '../../delivery/match/MatchDelivery.js';

export class MatchRouter {
  readonly router = Router();

  constructor(delivery: MatchDelivery) {
    this.router.get('/', delivery.getMatches);
    this.router.get('/:matchId/balls', delivery.getBallHistory);
    this.router.get('/:matchId/dashboard', delivery.getDashboard);
    this.router.get('/:matchId', delivery.getMatch);
  }
}
