import { Router } from 'express';
import { MatchDelivery } from '../../delivery/match/MatchDelivery.js';

export class MatchRouter {
  readonly router = Router();

  constructor(delivery: MatchDelivery) {
    this.router.get('/:matchId/dashboard', delivery.getDashboard);
  }
}
