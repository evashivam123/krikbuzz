import assert from 'node:assert/strict';
import test from 'node:test';
import { bucketForRuns, pointsForPrediction } from './PredictionRules.js';

test('assigns run buckets at their inclusive boundaries', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
});

test('awards exact, adjacent and zero prediction points', () => {
  assert.equal(pointsForPrediction('6-10', '6-10'), 10);
  assert.equal(pointsForPrediction('0-5', '6-10'), 3);
  assert.equal(pointsForPrediction('0-5', '11+'), 0);
});
