import { model, Schema, type Types } from 'mongoose';

export interface ChatMessageRecord {
  _id: Types.ObjectId;
  matchId: string;
  matchCycle: number;
  userId: Types.ObjectId;
  userName: string;
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

const chatMessageSchema = new Schema<ChatMessageRecord>(
  {
    matchId: { type: String, required: true },
    matchCycle: { type: Number, required: true, min: 1 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true, trim: true, maxlength: 100 },
    text: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { collection: 'chatMessages', timestamps: true, versionKey: false },
);

chatMessageSchema.index({ matchId: 1, matchCycle: 1, createdAt: -1, _id: -1 });

export const ChatMessageModel = model<ChatMessageRecord>('ChatMessage', chatMessageSchema);
