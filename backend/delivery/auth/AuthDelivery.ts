import type { RequestHandler } from 'express';
import { AuthApplication } from '../../application/auth/AuthApplication.js';

export class AuthDelivery {
  constructor(private readonly application: AuthApplication) {}

  signup: RequestHandler = async (request, response) => {
    const result = await this.application.signup(request.body);
    response.status(201).json({ message: 'Account created successfully', ...result });
  };

  login: RequestHandler = async (request, response) => {
    const result = await this.application.login(request.body);
    response.status(200).json({ message: 'Login successful', ...result });
  };
}
