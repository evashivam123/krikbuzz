import mongoose from 'mongoose';
import { HttpError } from '../../errors/HttpError.js';
import { Types } from 'mongoose';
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
    const session = await mongoose.startSession();
    let created: ChatMessage | undefined;

    try {
      await session.withTransaction(async () => {
        const state = await MatchStateModel.findById(input.matchId)
          .select('matchCycle')
          .session(session)
          .lean()
          .exec();
        if (!state) {
          throw new HttpError('Match not found', 404);
        }
        if (state.matchCycle !== input.matchCycle) {
          throw new HttpError('The match cycle changed; refresh chat and try again', 409);
        }

        const lock = await MatchStateModel.updateOne(
          { _id: input.matchId, matchCycle: input.matchCycle },
          { $inc: { chatRevision: 1 } },
          { session, timestamps: false },
        ).exec();
        if (lock.modifiedCount !== 1) {
          throw new HttpError('The match cycle changed; refresh chat and try again', 409);
        }

        const user = await UserModel.findById(input.userId)
          .select('name')
          .session(session)
          .lean()
          .exec();
        if (!user) {
          throw new HttpError('Authenticated user not found', 401);
        }

        const [message] = await ChatMessageModel.create(
          [{ ...input, userName: user.name }],
          { session },
        );
        created = toChatMessage(message);
      });
    } finally {
      await session.endSession();
    }

    if (!created) {
      throw new Error('Chat message transaction completed without creating a message');
    }
    return created;
  }

  async listMessages(
    matchId: string,
    matchCycle: number,
    limit: number,
    before?: ChatCursor,
  ): Promise<ChatMessage[]> {
    const query = before
      ? {
          matchId,
          matchCycle,
          $or: [
            { createdAt: { $lt: before.createdAt } },
            { createdAt: before.createdAt, _id: { $lt: new Types.ObjectId(before.id) } },
          ],
        }
      : { matchId, matchCycle };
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
