import { Router } from 'express';
import { MatchDelivery } from '../../delivery/match/MatchDelivery.js';
import type { RequestHandler } from 'express';
import { PredictionDelivery } from '../../delivery/predictions/PredictionDelivery.js';
import type { ChatDelivery } from '../../delivery/match/ChatDelivery.js';

type MatchRouteHandlers = Pick<
  MatchDelivery,
  'getMatches' | 'getBallHistory' | 'getDashboard' | 'getMatch' | 'simulate'
>;

export class MatchRouter {
  readonly router = Router();

  constructor(
    delivery: MatchRouteHandlers,
    predictionDelivery: Pick<PredictionDelivery, 'submit' | 'getLeaderboard' | 'getMine'>,
    authenticate: RequestHandler,
    authorizeAdmin: RequestHandler,
    chatDelivery?: Pick<ChatDelivery, 'getHistory' | 'send'>,
  ) {
    this.router.post('/:matchId/simulate', authenticate, authorizeAdmin, delivery.simulate);
    this.router.post(
      '/:matchId/predictions',
      authenticate,
      predictionDelivery.submit,
    );
    this.router.get(
      '/:matchId/predictions/me',
      authenticate,
      predictionDelivery.getMine,
    );
    this.router.get('/:matchId/leaderboard', predictionDelivery.getLeaderboard);
    if (chatDelivery) {
      this.router.get('/:matchId/chat', chatDelivery.getHistory);
      this.router.post('/:matchId/chat', authenticate, chatDelivery.send);
    }
    this.router.get('/', delivery.getMatches);
    this.router.get('/:matchId/balls', delivery.getBallHistory);
    this.router.get('/:matchId/dashboard', delivery.getDashboard);
    this.router.get('/:matchId', delivery.getMatch);
  }
}
