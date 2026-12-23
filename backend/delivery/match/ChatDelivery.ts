import type { RequestHandler } from 'express';
import { ChatApplication, ChatRateLimitError } from '../../application/chat/ChatApplication.js';
import { HttpError } from '../../errors/HttpError.js';

export class ChatDelivery {
  constructor(private readonly application: ChatApplication) {}

  getHistory: RequestHandler = async (request, response) => {
    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    const limit = singleQueryValue(request.query.limit, 'limit');
    const before = singleQueryValue(request.query.before, 'before');
    const result = await this.application.getHistory(matchId, limit, before);
    response.status(200).json(result);
  };

  send: RequestHandler = async (request, response) => {
    if (!request.auth) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    const matchId = request.params.matchId;
    if (typeof matchId !== 'string') {
      response.status(400).json({ error: 'Invalid match ID' });
      return;
    }

    try {
      const message = await this.application.sendMessage(request.auth.id, matchId, request.body);
      response.status(201).json({ message });
    } catch (error: unknown) {
      if (error instanceof ChatRateLimitError) {
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      }
      throw error;
    }
  };
}

function singleQueryValue(value: unknown, name: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(`${name} must be provided only once`, 400);
  }
  return value;
}
