import { model, Schema, type Types } from 'mongoose';
import type { SimulatedBall } from '../../application/match/CricketSimulator.js';

export interface BallDocumentData extends SimulatedBall {
  commentary?: string | null;
  commentaryStatus?: 'pending' | 'completed';
  commentaryGeneratedAt?: Date | null;
  batsman: string | null;
  bowler: string | null;
  scoreAfterDelivery: { runs: number; wickets: number; legalBalls: number };
}

export interface StoredBall extends BallDocumentData {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface CachedBall
  extends Omit<
    BallDocumentData,
    '_id' | 'createdAt' | 'updatedAt' | 'commentaryGeneratedAt'
  > {
  ballId: string;
  createdAt: string;
  updatedAt?: string;
  commentaryGeneratedAt?: string | null;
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
    batsman: { type: String, default: null },
    bowler: { type: String, default: null },
    scoreAfterDelivery: {
      runs: { type: Number, required: true },
      wickets: { type: Number, required: true },
      legalBalls: { type: Number, required: true },
    },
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
