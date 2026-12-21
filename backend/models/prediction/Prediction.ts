import { model, Schema, type Types } from 'mongoose';

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'pending' | 'locked' | 'settled' | 'cancelled';

export interface PredictionRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  status: PredictionStatus;
  createdAt: Date;
  lockedAt: Date | null;
  settledAt: Date | null;
}

const predictionSchema = new Schema<PredictionRecord>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    matchId: { type: String, required: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1, max: 20 },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+', null], default: null },
    points: { type: Number, default: 0, required: true },
    status: {
      type: String,
      enum: ['pending', 'locked', 'settled', 'cancelled'],
      default: 'pending',
      required: true,
    },
    createdAt: { type: Date, default: Date.now, required: true },
    lockedAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
  },
  { collection: 'predictions', versionKey: false },
);

predictionSchema.index(
  { userId: 1, matchId: 1, matchCycle: 1, innings: 1, over: 1 },
  { unique: true },
);
predictionSchema.index({ matchId: 1, matchCycle: 1, innings: 1, over: 1, status: 1 });
predictionSchema.index({ matchId: 1, matchCycle: 1, status: 1 });

export const PredictionModel = model<PredictionRecord>('Prediction', predictionSchema);
