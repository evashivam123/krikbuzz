import { model, Schema, type Types } from 'mongoose';
import type { PredictionBucket } from './Prediction.js';

export interface OverSettlementRecord {
  _id: Types.ObjectId;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  totalRuns: number;
  actualBucket: PredictionBucket;
  lastBallSeq: number;
  settledAt: Date;
}

const overSettlementSchema = new Schema<OverSettlementRecord>(
  {
    matchId: { type: String, required: true },
    matchCycle: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    totalRuns: { type: Number, required: true },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    lastBallSeq: { type: Number, required: true },
    settledAt: { type: Date, required: true },
  },
  { collection: 'oversettlements', versionKey: false },
);

overSettlementSchema.index(
  { matchId: 1, matchCycle: 1, innings: 1, over: 1 },
  { unique: true },
);

export const OverSettlementModel = model<OverSettlementRecord>(
  'OverSettlement',
  overSettlementSchema,
);
