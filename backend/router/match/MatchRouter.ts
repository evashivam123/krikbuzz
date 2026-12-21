import { Router } from 'express';
import { MatchDelivery } from '../../delivery/match/MatchDelivery.js';
import type { RequestHandler } from 'express';

type MatchRouteHandlers = Pick<
  MatchDelivery,
  'getMatches' | 'getBallHistory' | 'getDashboard' | 'getMatch' | 'simulate'
>;

export class MatchRouter {
  readonly router = Router();

  constructor(
    delivery: MatchRouteHandlers,
    authenticate: RequestHandler,
    authorizeAdmin: RequestHandler,
  ) {
    this.router.post('/:matchId/simulate', authenticate, authorizeAdmin, delivery.simulate);
    this.router.get('/', delivery.getMatches);
    this.router.get('/:matchId/balls', delivery.getBallHistory);
    this.router.get('/:matchId/dashboard', delivery.getDashboard);
    this.router.get('/:matchId', delivery.getMatch);
  }
}
