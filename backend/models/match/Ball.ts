import { model, Schema } from 'mongoose';
import type { SimulatedBall } from '../../application/match/CricketSimulator.js';

const ballSchema = new Schema<SimulatedBall>(
  {
    matchId: { type: String, required: true },
    matchCycle: { type: Number, required: true },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    ballNumber: { type: Number, required: true },
    runs: { type: Number, required: true },
    extras: { type: Number, required: true },
    isWicket: { type: Boolean, required: true },
    isLegal: { type: Boolean, required: true },
  },
  { timestamps: true, collection: 'balls' },
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

export const BallModel = model<SimulatedBall>('Ball', ballSchema);
