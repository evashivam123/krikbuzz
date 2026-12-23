import { Types } from 'mongoose';
import { isValidMatchId } from '../../config/matchValidation.js';
import { HttpError } from '../../errors/HttpError.js';
import type { ChatMessage, ChatCursor, ChatRepository } from '../../repository/chat/ChatRepository.js';
import type { ChatRateLimiter } from './ChatRateLimiter.js';
import { moderateMessage } from './MessageModeration.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export interface ChatBroadcast {
  type: 'chat';
  matchId: string;
  message: Pick<ChatMessage, 'id' | 'userId' | 'userName' | 'text' | 'createdAt'>;
}

export class ChatRateLimitError extends HttpError {
  constructor(readonly retryAfterSeconds: number) {
    super('You are sending messages too quickly. Please try again shortly.', 429);
  }
}

export class ChatApplication {
  constructor(
    private readonly repository: Pick<
      ChatRepository,
      'getMatchCycle' | 'createMessage' | 'listMessages'
    >,
    private readonly rateLimiter: Pick<ChatRateLimiter, 'consume'>,
    private readonly broadcast: (event: ChatBroadcast) => void = () => {},
    private readonly moderation: typeof moderateMessage = moderateMessage,
  ) {}

  async getHistory(matchId: string, limitValue?: string, beforeValue?: string) {
    const matchCycle = await this.getCurrentMatchCycle(matchId);
    const limit = parseLimit(limitValue);
    const before = beforeValue === undefined ? undefined : decodeCursor(beforeValue);
    const fetched = await this.repository.listMessages(matchId, matchCycle, limit + 1, before);
    const hasMore = fetched.length > limit;
    const messages = fetched.slice(0, limit).reverse();
    const nextCursor = hasMore && messages.length > 0
      ? encodeCursor(messages[0].createdAt, messages[0].id)
      : null;

    return { messages, nextCursor };
  }

  async sendMessage(userId: string, matchId: string, input: unknown): Promise<ChatMessage> {
    const matchCycle = await this.getCurrentMatchCycle(matchId);

    let rateLimit;
    try {
      rateLimit = await this.rateLimiter.consume(userId);
    } catch (error: unknown) {
      console.error(`Chat rate limiter unavailable for user '${userId}':`, error);
      throw new HttpError('Chat is temporarily unavailable', 503);
    }
    if (!rateLimit.allowed) {
      throw new ChatRateLimitError(rateLimit.retryAfterSeconds);
    }

    const text = validateMessage(input);
    const moderation = await this.moderation(text);
    if (!moderation.allowed) {
      throw new HttpError(moderation.reason ?? 'Message rejected by moderation', 422);
    }

    const message = await this.repository.createMessage({
      matchId,
      matchCycle,
      userId,
      text,
    });

    try {
      this.broadcast({
        type: 'chat',
        matchId,
        message: {
          id: message.id,
          userId: message.userId,
          userName: message.userName,
          text: message.text,
          createdAt: message.createdAt,
        },
      });
    } catch (error: unknown) {
      console.error(`Unable to broadcast chat message '${message.id}':`, error);
    }

    return message;
  }

  private async getCurrentMatchCycle(matchId: string): Promise<number> {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }
    const matchCycle = await this.repository.getMatchCycle(matchId);
    if (matchCycle === null) {
      throw new HttpError('Match not found', 404);
    }
    return matchCycle;
  }
}

function validateMessage(input: unknown): string {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new HttpError('Request body must be an object', 400);
  }

  const text = (input as Record<string, unknown>).text;
  if (typeof text !== 'string') {
    throw new HttpError('text must be a string', 400);
  }

  const trimmed = text.trim();
  const length = Array.from(trimmed).length;
  if (length === 0) {
    throw new HttpError('Message cannot be empty', 400);
  }
  if (length > 500) {
    throw new HttpError('Message cannot exceed 500 characters', 400);
  }
  return trimmed;
}

function parseLimit(value: string | undefined): number {
  if (value === undefined) {
    return DEFAULT_LIMIT;
  }
  if (!/^\d+$/.test(value)) {
    throw new HttpError('limit must be an integer from 1 to 100', 400);
  }
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new HttpError('limit must be an integer from 1 to 100', 400);
  }
  return limit;
}

function decodeCursor(value: string): ChatCursor {
  try {
    const decoded = Buffer.from(value, 'base64url').toString('utf8');
    const separator = decoded.lastIndexOf('|');
    const dateText = decoded.slice(0, separator);
    const id = decoded.slice(separator + 1);
    const createdAt = new Date(dateText);
    if (
      separator < 1 ||
      Number.isNaN(createdAt.getTime()) ||
      !/^[\da-f]{24}$/i.test(id) ||
      !Types.ObjectId.isValid(id)
    ) {
      throw new Error('invalid cursor fields');
    }
    return { createdAt, id };
  } catch {
    throw new HttpError('before must be a valid chat cursor', 400);
  }
}

function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');
}
