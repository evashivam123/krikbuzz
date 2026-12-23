export const TEAM_ONE = 'Harbor Hawks';
export const TEAM_TWO = 'Desert Foxes';
export const MATCH_ID = 'demo';
export const OVERS_PER_INNINGS = 20;
export const WICKETS_PER_INNINGS = 10;

export interface MatchSnapshot {
  _id: string;
  matchCycle: number;
  innings: 1 | 2;
  team1: string;
  team2: string;
  runs: number;
  wickets: number;
  legalDeliveries: number;
  overs: string;
  target: number | null;
  inningsOneRuns: number | null;
  lastResult: {
    matchCycle: number;
    winner: string;
    team1Runs: number;
    team2Runs: number;
    completedAt: Date;
  } | null;
  currentOverStarted?: boolean;
  currentOverRuns?: number;
  predictionRevision?: number;
  chatRevision?: number;
}

export interface SimulatedBall {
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
  scoreAfterDelivery: { runs: number; wickets: number; legalBalls: number };
  isWicket: boolean;
  isLegal: boolean;
  createdAt?: Date;
}

export interface SimulationResult {
  ball: SimulatedBall;
  nextState: Omit<MatchSnapshot, '_id'>;
}

type Outcome = 'dot' | 'single' | 'double' | 'triple' | 'four' | 'six' | 'wicket' | 'wide' | 'no-ball';

const OUTCOMES: Array<{ maximum: number; outcome: Outcome }> = [
  { maximum: 25, outcome: 'dot' },
  { maximum: 50, outcome: 'single' },
  { maximum: 62, outcome: 'double' },
  { maximum: 64, outcome: 'triple' },
  { maximum: 76, outcome: 'four' },
  { maximum: 82, outcome: 'six' },
  { maximum: 90, outcome: 'wicket' },
  { maximum: 95, outcome: 'wide' },
  { maximum: 100, outcome: 'no-ball' },
];

export function createInitialMatchState(): Omit<MatchSnapshot, '_id'> {
  return {
    matchCycle: 1,
    innings: 1,
    team1: TEAM_ONE,
    team2: TEAM_TWO,
    runs: 0,
    wickets: 0,
    legalDeliveries: 0,
    overs: '0.0',
    target: null,
    inningsOneRuns: null,
    lastResult: null,
    currentOverStarted: false,
    currentOverRuns: 0,
    predictionRevision: 0,
    chatRevision: 0,
  };
}

export function simulateNextBall(
  state: MatchSnapshot,
  seq: number,
  random: () => number = Math.random,
  now: Date = new Date(),
): SimulationResult {
  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new RangeError('Random source must return a number from 0 inclusive to 1 exclusive');
  }

  const outcome = selectOutcome(sample);
  const isLegal = outcome !== 'wide' && outcome !== 'no-ball';
  const isWicket = outcome === 'wicket';
  const extras = isLegal ? 0 : 1;
  const runs = runsForOutcome(outcome);
  const runsAfterBall = state.runs + runs;
  const wicketsAfterBall = state.wickets + Number(isWicket);
  const legalDeliveriesAfterBall = state.legalDeliveries + Number(isLegal);
  const ball: SimulatedBall = {
    matchId: state._id,
    matchCycle: state.matchCycle,
    seq,
    innings: state.innings,
    over: Math.floor(state.legalDeliveries / 6) + 1,
    ballNumber: (state.legalDeliveries % 6) + 1,
    runs,
    extras,
    extraType: outcome === 'wide' || outcome === 'no-ball' ? outcome : null,
    batsman: null,
    bowler: null,
    scoreAfterDelivery: {
      runs: runsAfterBall,
      wickets: wicketsAfterBall,
      legalBalls: legalDeliveriesAfterBall,
    },
    isWicket,
    isLegal,
  };

  const inningsComplete =
    wicketsAfterBall >= WICKETS_PER_INNINGS ||
    legalDeliveriesAfterBall >= OVERS_PER_INNINGS * 6 ||
    (state.innings === 2 && state.target !== null && runsAfterBall >= state.target);
  const overComplete = isLegal && legalDeliveriesAfterBall % 6 === 0;
  const currentOverStarted = !overComplete && !inningsComplete;
  const currentOverRuns = currentOverStarted
    ? (state.currentOverRuns ?? 0) + runs
    : 0;

  const nextState: Omit<MatchSnapshot, '_id'> = {
    matchCycle: state.matchCycle,
    innings: state.innings,
    team1: state.team1,
    team2: state.team2,
    runs: runsAfterBall,
    wickets: wicketsAfterBall,
    legalDeliveries: legalDeliveriesAfterBall,
    overs: formatOvers(legalDeliveriesAfterBall),
    target: state.target,
    inningsOneRuns: state.inningsOneRuns,
    lastResult: state.lastResult,
    currentOverStarted,
    currentOverRuns,
    predictionRevision: state.predictionRevision ?? 0,
  };

  if (inningsComplete && state.innings === 1) {
    nextState.innings = 2;
    nextState.runs = 0;
    nextState.wickets = 0;
    nextState.legalDeliveries = 0;
    nextState.overs = '0.0';
    nextState.target = runsAfterBall + 1;
    nextState.inningsOneRuns = runsAfterBall;
  } else if (inningsComplete) {
    const firstInningsRuns = state.inningsOneRuns ?? 0;
    const winner =
      runsAfterBall > firstInningsRuns
        ? state.team2
        : runsAfterBall < firstInningsRuns
          ? state.team1
          : 'Tie';

    nextState.lastResult = {
      matchCycle: state.matchCycle,
      winner,
      team1Runs: firstInningsRuns,
      team2Runs: runsAfterBall,
      completedAt: now,
    };
    nextState.matchCycle += 1;
    nextState.innings = 1;
    nextState.runs = 0;
    nextState.wickets = 0;
    nextState.legalDeliveries = 0;
    nextState.overs = '0.0';
    nextState.target = null;
    nextState.inningsOneRuns = null;
  }

  return { ball, nextState };
}

function selectOutcome(sample: number): Outcome {
  const percentile = Math.floor(sample * 100);
  return OUTCOMES.find(({ maximum }) => percentile < maximum)!.outcome;
}

function runsForOutcome(outcome: Outcome): number {
  switch (outcome) {
    case 'single':
      return 1;
    case 'double':
      return 2;
    case 'triple':
      return 3;
    case 'four':
      return 4;
    case 'six':
      return 6;
    case 'wide':
    case 'no-ball':
      return 1;
    default:
      return 0;
  }
}

function formatOvers(legalDeliveries: number): string {
  return `${Math.floor(legalDeliveries / 6)}.${legalDeliveries % 6}`;
}
