import type { Redis } from 'ioredis';
import { dashboardKey } from '../../config/redisKeys.js';
import type { InningsScorecard, MatchSnapshot } from './CricketSimulator.js';

export interface MatchDashboard {
  matchId: string;
  matchCycle: number;
  teams: { team1: string; team2: string };
  innings: 1 | 2;
  runs: number;
  wickets: number;
  overs: string;
  legalDeliveries: number;
  currentOverStarted: boolean;
  currentRunRate: number;
  target: number | null;
  requiredRunRate: number | null;
  currentBatsmen: string[] | null;
  currentBowler: string | null;
  scorecards: [InningsScorecard, InningsScorecard];
  matchStatus: 'IN_PROGRESS';
  result: MatchSnapshot['lastResult'];
  latestBallSequence: number;
  lastUpdatedAt: string;
}

const SET_IF_NEWER_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current then
  local ok, decoded = pcall(cjson.decode, current)
  if ok and tonumber(decoded.latestBallSequence) >= tonumber(ARGV[2]) then
    return 0
  end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
return 1
`;

export class DashboardCacheService {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
  ) {}

  async getOrLoad(
    matchId: string,
    loadFromDatabase: () => Promise<MatchDashboard | null>,
  ): Promise<MatchDashboard | null> {
    const cached = await this.getCached(matchId);
    if (cached) {
      return cached;
    }

    const dashboard = await loadFromDatabase();
    if (dashboard) {
      await this.setIfNewer(dashboard);
    }
    return dashboard;
  }

  async getCached(matchId: string): Promise<MatchDashboard | null> {
    try {
      const cached = await this.redis.get(dashboardKey(matchId));
      if (cached) {
        try {
          const dashboard = JSON.parse(cached) as MatchDashboard;
          const validDashboard = dashboard.matchId === matchId &&
            Number.isSafeInteger(dashboard.matchCycle) &&
            Number.isSafeInteger(dashboard.latestBallSequence) &&
            isValidScorecards(dashboard.scorecards);
          if (validDashboard) {
            return dashboard;
          }
          await this.redis.del(dashboardKey(matchId));
        } catch (error: unknown) {
          console.warn(`Invalid dashboard cache for match '${matchId}':`, error);
          await this.redis.del(dashboardKey(matchId));
        }
      }
    } catch (error: unknown) {
      console.warn(`Unable to read dashboard cache for match '${matchId}':`, error);
    }
    return null;
  }

  async setIfNewer(dashboard: MatchDashboard): Promise<boolean> {
    try {
      const result = await this.redis.eval(
        SET_IF_NEWER_SCRIPT,
        1,
        dashboardKey(dashboard.matchId),
        JSON.stringify(dashboard),
        dashboard.latestBallSequence,
        this.ttlSeconds,
      );
      return result === 1;
    } catch (error: unknown) {
      console.warn(`Unable to update dashboard cache for match '${dashboard.matchId}':`, error);
      return false;
    }
  }
}

export function createMatchDashboard(
  state: MatchSnapshot,
  latestBallSequence: number,
  lastUpdatedAt: Date,
): MatchDashboard {
  const oversFaced = state.legalDeliveries / 6;
  const ballsRemaining = Math.max(0, 20 * 6 - state.legalDeliveries);
  const runsRequired = state.target === null ? null : Math.max(0, state.target - state.runs);

  return {
    matchId: state._id,
    matchCycle: state.matchCycle,
    teams: { team1: state.team1, team2: state.team2 },
    innings: state.innings,
    runs: state.runs,
    wickets: state.wickets,
    overs: state.overs,
    legalDeliveries: state.legalDeliveries,
    currentOverStarted: state.currentOverStarted ?? false,
    currentRunRate: oversFaced > 0 ? roundRate(state.runs / oversFaced) : 0,
    target: state.target,
    requiredRunRate:
      runsRequired === null
        ? null
        : ballsRemaining > 0
          ? roundRate(runsRequired / (ballsRemaining / 6))
          : null,
    currentBatsmen: [state.striker, state.nonStriker].filter(
      (player): player is string => player !== null,
    ),
    currentBowler: state.currentBowler,
    scorecards: state.scorecards,
    matchStatus: 'IN_PROGRESS',
    result: state.lastResult,
    latestBallSequence,
    lastUpdatedAt: lastUpdatedAt.toISOString(),
  };
}

function roundRate(rate: number): number {
  return Math.round(rate * 100) / 100;
}

function isValidScorecards(value: unknown): value is [InningsScorecard, InningsScorecard] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(
      (scorecard) =>
        typeof scorecard === 'object' &&
        scorecard !== null &&
        Array.isArray(scorecard.batting) &&
        Array.isArray(scorecard.bowling) &&
        Array.isArray(scorecard.fallOfWickets),
    )
  );
}
