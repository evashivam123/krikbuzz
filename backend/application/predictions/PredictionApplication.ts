import { HttpError } from '../../errors/HttpError.js';
import { isValidMatchId } from '../../config/matchValidation.js';
import type { MatchRepository } from '../../repository/match/MatchRepository.js';
import type { PredictionRepository } from '../../repository/predictions/PredictionRepository.js';
import type { PredictionBucket } from '../../models/prediction/Prediction.js';
import { PREDICTION_BUCKETS } from './PredictionRules.js';
import { PredictionCacheService } from './PredictionCacheService.js';

export class PredictionApplication {
  constructor(
    private readonly predictionRepository: Pick<
      PredictionRepository,
      'createPrediction' | 'getCurrentMatchCycle' | 'getLeaderboard' | 'getMyPredictions'
    >,
    private readonly matchRepository: Pick<MatchRepository, 'getCachedDashboard'>,
    private readonly predictionCache: Pick<
      PredictionCacheService,
      'hasPrediction' | 'cachePrediction'
    >,
  ) {}

  async submit(userId: string, matchId: string, input: unknown) {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }

    const prediction = validatePredictionInput(input);
    const cachedDashboard = await this.matchRepository.getCachedDashboard(matchId);
    const cachedDuplicateHint = cachedDashboard
      ? await this.predictionCache.hasPrediction(
          userId,
          matchId,
          cachedDashboard.matchCycle,
          prediction.innings,
          prediction.over,
        )
      : false;

    const created = await this.predictionRepository.createPrediction({
      userId,
      matchId,
      ...prediction,
      cachedMatchCycle: cachedDashboard?.matchCycle,
      cachedDuplicateHint,
    });

    await this.predictionCache.cachePrediction(
      userId,
      matchId,
      created.matchCycle,
      created.innings,
      created.over,
    );
    return created;
  }

  async getLeaderboard(matchId: string) {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }

    const matchCycle = await this.predictionRepository.getCurrentMatchCycle(matchId);
    return this.predictionRepository.getLeaderboard(matchId, matchCycle);
  }

  async getMyPredictions(userId: string, matchId: string) {
    if (!isValidMatchId(matchId)) {
      throw new HttpError('Invalid match ID', 400);
    }

    const matchCycle = await this.predictionRepository.getCurrentMatchCycle(matchId);
    return this.predictionRepository.getMyPredictions(userId, matchId, matchCycle);
  }
}

function validatePredictionInput(
  input: unknown,
): { innings: 1 | 2; over: number; bucket: PredictionBucket } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new HttpError('Request body must be an object', 400);
  }

  const body = input as Record<string, unknown>;
  if (body.innings !== 1 && body.innings !== 2) {
    throw new HttpError('innings must be 1 or 2', 400);
  }
  if (
    typeof body.over !== 'number' ||
    !Number.isSafeInteger(body.over) ||
    body.over < 1 ||
    body.over > 20
  ) {
    throw new HttpError('over must be an integer from 1 to 20', 400);
  }
  if (typeof body.bucket !== 'string') {
    throw new HttpError('bucket must be one of 0-5, 6-10 or 11+', 400);
  }
  const bucket = PREDICTION_BUCKETS.find((candidate) => candidate === body.bucket);
  if (!bucket) {
    throw new HttpError('bucket must be one of 0-5, 6-10 or 11+', 400);
  }

  return {
    innings: body.innings,
    over: body.over,
    bucket,
  };
}
