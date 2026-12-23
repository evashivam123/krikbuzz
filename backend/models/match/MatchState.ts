import { model, Schema } from 'mongoose';
import type { MatchSnapshot } from '../../application/match/CricketSimulator.js';

const lastResultSchema = new Schema<NonNullable<MatchSnapshot['lastResult']>>(
  {
    matchCycle: Number,
    winner: String,
    team1Runs: Number,
    team2Runs: Number,
    completedAt: Date,
  },
  { _id: false },
);

const matchStateSchema = new Schema<MatchSnapshot>(
  {
    _id: { type: String, required: true },
    matchCycle: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    team1: { type: String, required: true },
    team2: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    legalDeliveries: { type: Number, required: true },
    overs: { type: String, required: true },
    target: { type: Number, default: null },
    inningsOneRuns: { type: Number, default: null },
    currentOverStarted: { type: Boolean, default: false, required: true },
    currentOverRuns: { type: Number, default: 0, required: true },
    predictionRevision: { type: Number, default: 0, required: true },
    chatRevision: { type: Number, default: 0, required: true },
    scorecards: { type: Schema.Types.Mixed, default: null },
    striker: { type: String, default: null },
    nonStriker: { type: String, default: null },
    nextBatterIndex: { type: Number, default: 2 },
    currentBowler: { type: String, default: null },
    lastResult: { type: lastResultSchema, default: null },
  },
  { timestamps: true, collection: 'matchstates' },
);

export const MatchStateModel = model<MatchSnapshot>('MatchState', matchStateSchema);
