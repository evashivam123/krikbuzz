import type { PredictionBucket } from '../../models/prediction/Prediction.js';

export type { PredictionBucket } from '../../models/prediction/Prediction.js';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) {
    return '0-5';
  }
  if (runs <= 10) {
    return '6-10';
  }
  return '11+';
}

export function pointsForPrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  if (predicted === actual) {
    return 10;
  }

  const bucketIndex = PREDICTION_BUCKETS.indexOf(predicted);
  return Math.abs(bucketIndex - PREDICTION_BUCKETS.indexOf(actual)) === 1 ? 3 : 0;
}
