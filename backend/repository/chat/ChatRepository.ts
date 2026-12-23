import { Types } from 'mongoose';
import { HttpError } from '../../errors/HttpError.js';
import { ChatMessageModel, type ChatMessageRecord } from '../../models/chat/ChatMessage.js';
import { MatchStateModel } from '../../models/match/MatchState.js';
import { UserModel } from '../../models/User.js';

export interface ChatMessage {
  id: string;
  matchId: string;
  matchCycle: number;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface ChatCursor {
  createdAt: Date;
  id: string;
}

export interface CreateChatMessage {
  matchId: string;
  matchCycle: number;
  userId: string;
  text: string;
}

export class ChatRepository {
  async initialize(): Promise<void> {
    await ChatMessageModel.init();
  }

  async getMatchCycle(matchId: string): Promise<number | null> {
    const match = await MatchStateModel.findById(matchId).select('matchCycle').lean().exec();
    return match?.matchCycle ?? null;
  }

  async createMessage(input: CreateChatMessage): Promise<ChatMessage> {
    const user = await UserModel.findById(input.userId).select('name').lean().exec();
    if (!user) {
      throw new HttpError('Authenticated user not found', 401);
    }

    const message = await ChatMessageModel.create({
      ...input,
      userName: user.name,
    });
    return toChatMessage(message);
  }

  async listMessages(
    matchId: string,
    limit: number,
    before?: ChatCursor,
  ): Promise<ChatMessage[]> {
    const query = before
      ? {
          matchId,
          $or: [
            { createdAt: { $lt: before.createdAt } },
            { createdAt: before.createdAt, _id: { $lt: new Types.ObjectId(before.id) } },
          ],
        }
      : { matchId };
    const messages = await ChatMessageModel.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean<ChatMessageRecord[]>()
      .exec();
    return messages.map(toChatMessage);
  }
}

function toChatMessage(message: ChatMessageRecord): ChatMessage {
  return {
    id: message._id.toString(),
    matchId: message.matchId,
    matchCycle: message.matchCycle,
    userId: message.userId.toString(),
    userName: message.userName,
    text: message.text,
    createdAt: message.createdAt.toISOString(),
  };
}
