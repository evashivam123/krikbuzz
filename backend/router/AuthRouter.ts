import { Router } from 'express';
import { AuthDelivery } from '../delivery/auth/AuthDelivery.js';

export class AuthRouter {
  readonly router = Router();

  constructor(delivery: AuthDelivery) {
    this.router.post('/signup', delivery.signup);
    this.router.post('/login', delivery.login);
  }
}
