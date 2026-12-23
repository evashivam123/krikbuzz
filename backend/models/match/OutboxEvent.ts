import { model, Schema, type Types } from 'mongoose';
import type { InningsScorecard } from '../../application/match/CricketSimulator.js';

export interface BallGeneratedEvent {
  eventType: 'BALL_GENERATED';
  ballId: string;
  matchId: string;
  matchCycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ballNumber: number;
  runs: number;
  extras: number;
  extraType: 'wide' | 'no-ball' | null;
  batsman: string | null;
  bowler: string | null;
  currentBatsmen: string[];
  currentBowler: string | null;
  scorecards: [InningsScorecard, InningsScorecard];
  scoreAfterDelivery: { runs: number; wickets: number; legalBalls: number };
  isWicket: boolean;
  isLegal: boolean;
  createdAt: string;
}

export interface OverCompletedEvent {
  eventType: 'OVER_COMPLETED';
  matchId: string;
  matchCycle: number;
  innings: 1 | 2;
  over: number;
  totalRuns: number;
  lastBallSeq: number;
}

export interface MatchCycleCompletedEvent {
  eventType: 'MATCH_CYCLE_COMPLETED';
  matchId: string;
  matchCycle: number;
  nextMatchCycle: number;
  completedAt: string;
}

export type MatchOutboxEvent =
  | BallGeneratedEvent
  | OverCompletedEvent
  | MatchCycleCompletedEvent;

export interface OutboxEventRecord {
  _id: Types.ObjectId;
  event: MatchOutboxEvent;
  status: 'pending' | 'processing' | 'published';
  attempts: number;
  nextAttemptAt: Date;
  leaseUntil: Date | null;
  publishedAt: Date | null;
  lastError: string | null;
}

const outboxEventSchema = new Schema<OutboxEventRecord>(
  {
    event: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'published'],
      default: 'pending',
      required: true,
    },
    attempts: { type: Number, default: 0, required: true },
    nextAttemptAt: { type: Date, default: Date.now, required: true },
    leaseUntil: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: 'outboxevents' },
);

outboxEventSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });
outboxEventSchema.index({ status: 1, leaseUntil: 1 });

export const OutboxEventModel = model<OutboxEventRecord>('OutboxEvent', outboxEventSchema);
