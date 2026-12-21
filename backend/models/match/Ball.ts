import { model, Schema } from 'mongoose';
import type { SimulatedBall } from '../../application/match/CricketSimulator.js';

export interface BallDocumentData extends SimulatedBall {
  commentary?: string | null;
  commentaryStatus?: 'pending' | 'completed';
  commentaryGeneratedAt?: Date | null;
}

const ballSchema = new Schema<BallDocumentData>(
  {
    matchId: { type: String, required: true },
    matchCycle: { type: Number, required: true },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    ballNumber: { type: Number, required: true },
    runs: { type: Number, required: true },
    extras: { type: Number, required: true },
    extraType: { type: String, enum: ['wide', 'no-ball', null], default: null },
    isWicket: { type: Boolean, required: true },
    isLegal: { type: Boolean, required: true },
    commentary: { type: String, default: null },
    commentaryStatus: {
      type: String,
      enum: ['pending', 'completed'],
      default: 'pending',
      required: true,
    },
    commentaryGeneratedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'balls' },
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

export const BallModel = model<BallDocumentData>('Ball', ballSchema);
