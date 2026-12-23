export const TEAM_ONE = 'India';
export const TEAM_TWO = 'Australia';
export const MATCH_ID = 'demo';
export const OVERS_PER_INNINGS = 20;
export const WICKETS_PER_INNINGS = 10;

export const TEAM_ONE_PLAYERS = [
  'Rohit Sharma',
  'Yashasvi Jaiswal',
  'Virat Kohli',
  'Suryakumar Yadav',
  'Hardik Pandya',
  'Rishabh Pant',
  'Ravindra Jadeja',
  'Axar Patel',
  'Jasprit Bumrah',
  'Mohammed Siraj',
  'Kuldeep Yadav',
];

export const TEAM_TWO_PLAYERS = [
  'Travis Head',
  'Mitchell Marsh',
  'Steve Smith',
  'Glenn Maxwell',
  'Marcus Stoinis',
  'Josh Inglis',
  'Alex Carey',
  'Pat Cummins',
  'Mitchell Starc',
  'Josh Hazlewood',
  'Adam Zampa',
];

const TEAM_ONE_BOWLERS = [
  'Hardik Pandya',
  'Ravindra Jadeja',
  'Axar Patel',
  'Jasprit Bumrah',
  'Mohammed Siraj',
  'Kuldeep Yadav',
];
const TEAM_TWO_BOWLERS = [
  'Mitchell Marsh',
  'Glenn Maxwell',
  'Marcus Stoinis',
  'Pat Cummins',
  'Mitchell Starc',
  'Josh Hazlewood',
  'Adam Zampa',
];

export interface BatterScore {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissal: string | null;
}

export interface BowlerFigures {
  name: string;
  legalDeliveries: number;
  maidens: number;
  runs: number;
  wickets: number;
}

export interface InningsScorecard {
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalDeliveries: number;
  extras: number;
  fallOfWickets: Array<{
    wicket: number;
    player: string;
    score: number;
    legalDeliveries: number;
  }>;
  batting: BatterScore[];
  bowling: BowlerFigures[];
}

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
  scorecards: [InningsScorecard, InningsScorecard];
  striker: string | null;
  nonStriker: string | null;
  nextBatterIndex: number;
  currentBowler: string | null;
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

export function createScorecards(
  team1 = TEAM_ONE,
  team2 = TEAM_TWO,
): [InningsScorecard, InningsScorecard] {
  return [
    createInningsScorecard(team1, team2),
    createInningsScorecard(team2, team1),
  ];
}

export function normalizeScorecards(
  scorecards: [InningsScorecard, InningsScorecard] | null | undefined,
  team1 = TEAM_ONE,
  team2 = TEAM_TWO,
): [InningsScorecard, InningsScorecard] {
  const defaults = createScorecards(team1, team2);
  return [
    normalizeInningsScorecard(scorecards?.[0], defaults[0]),
    normalizeInningsScorecard(scorecards?.[1], defaults[1]),
  ];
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
    scorecards: createScorecards(),
    striker: TEAM_ONE_PLAYERS[0],
    nonStriker: TEAM_ONE_PLAYERS[1],
    nextBatterIndex: 2,
    currentBowler: null,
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
  const scorecards = normalizeScorecards(state.scorecards, state.team1, state.team2);
  const inningsScorecard = scorecards[state.innings - 1];
  const batter = inningsScorecard.batting.find((player) => player.name === state.striker)
    ?? inningsScorecard.batting.find((player) => !player.isOut && player.balls === 0);
  const bowler = getBowler(inningsScorecard.bowlingTeam, Math.floor(state.legalDeliveries / 6));
  const batterRuns = Math.max(0, runs - extras);
  const facesBall = isLegal || outcome === 'no-ball';
  const bowlerFigures = inningsScorecard.bowling.find((player) => player.name === bowler);

  if (batter) {
    batter.runs += batterRuns;
    batter.balls += Number(facesBall);
    batter.fours += Number(batterRuns === 4);
    batter.sixes += Number(batterRuns === 6);
  }
  if (bowlerFigures) {
    bowlerFigures.runs += runs;
    bowlerFigures.legalDeliveries += Number(isLegal);
    bowlerFigures.wickets += Number(isWicket);
  }
  inningsScorecard.runs = runsAfterBall;
  inningsScorecard.wickets = wicketsAfterBall;
  inningsScorecard.legalDeliveries = legalDeliveriesAfterBall;
  inningsScorecard.extras += extras;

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
    batsman: batter?.name ?? null,
    bowler,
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
  const currentOverRuns = (state.currentOverRuns ?? 0) + runs;
  if (overComplete && currentOverRuns === 0 && bowlerFigures) {
    bowlerFigures.maidens += 1;
  }
  let striker = state.striker ?? inningsScorecard.batting[0]?.name ?? null;
  let nonStriker = state.nonStriker ?? inningsScorecard.batting[1]?.name ?? null;
  let nextBatterIndex = state.nextBatterIndex ?? 2;
  if (isWicket && batter) {
    batter.isOut = true;
    batter.dismissal = `b ${bowler}`;
    inningsScorecard.fallOfWickets.push({
      wicket: wicketsAfterBall,
      player: batter.name,
      score: runsAfterBall,
      legalDeliveries: legalDeliveriesAfterBall,
    });
    striker = inningsScorecard.batting[nextBatterIndex]?.name ?? null;
    if (striker) nextBatterIndex += 1;
  }
  const strikeChangingRuns = batterRuns + (outcome === 'wide' ? extras : 0);
  if (strikeChangingRuns % 2 === 1) {
    [striker, nonStriker] = [nonStriker, striker];
  }
  if (overComplete) {
    [striker, nonStriker] = [nonStriker, striker];
  }
  const currentOverStarted = !overComplete && !inningsComplete;
  const nextCurrentOverRuns = currentOverStarted ? currentOverRuns : 0;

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
    currentOverRuns: nextCurrentOverRuns,
    predictionRevision: state.predictionRevision ?? 0,
    scorecards,
    striker,
    nonStriker,
    nextBatterIndex,
    currentBowler: bowler,
  };

  if (inningsComplete && state.innings === 1) {
    nextState.innings = 2;
    nextState.runs = 0;
    nextState.wickets = 0;
    nextState.legalDeliveries = 0;
    nextState.overs = '0.0';
    nextState.target = runsAfterBall + 1;
    nextState.inningsOneRuns = runsAfterBall;
    nextState.striker = scorecards[1].batting[0]?.name ?? null;
    nextState.nonStriker = scorecards[1].batting[1]?.name ?? null;
    nextState.nextBatterIndex = 2;
    nextState.currentBowler = null;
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
    nextState.scorecards = createScorecards(state.team1, state.team2);
    nextState.striker = nextState.scorecards[0].batting[0]?.name ?? null;
    nextState.nonStriker = nextState.scorecards[0].batting[1]?.name ?? null;
    nextState.nextBatterIndex = 2;
    nextState.currentBowler = null;
  }

  return { ball, nextState };
}

function createInningsScorecard(battingTeam: string, bowlingTeam: string): InningsScorecard {
  const battingPlayers = getTeamPlayers(battingTeam);
  const bowlingPlayers = getTeamPlayers(bowlingTeam);
  return {
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalDeliveries: 0,
    extras: 0,
    fallOfWickets: [],
    batting: battingPlayers.map((name) => ({
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissal: null,
    })),
    bowling: bowlingPlayers.map((name) => ({
      name,
      legalDeliveries: 0,
      maidens: 0,
      runs: 0,
      wickets: 0,
    })),
  };
}

function normalizeInningsScorecard(
  scorecard: InningsScorecard | undefined,
  fallback: InningsScorecard,
): InningsScorecard {
  if (!scorecard || typeof scorecard !== 'object') {
    return fallback;
  }
  const batting = new Map(
    (Array.isArray(scorecard.batting) ? scorecard.batting : [])
      .filter((player) => player && typeof player.name === 'string')
      .map((player) => [player.name, player]),
  );
  const bowling = new Map(
    (Array.isArray(scorecard.bowling) ? scorecard.bowling : [])
      .filter((player) => player && typeof player.name === 'string')
      .map((player) => [player.name, player]),
  );
  return {
    ...fallback,
    ...scorecard,
    battingTeam: scorecard.battingTeam ?? fallback.battingTeam,
    bowlingTeam: scorecard.bowlingTeam ?? fallback.bowlingTeam,
    runs: scorecard.runs ?? fallback.runs,
    wickets: scorecard.wickets ?? fallback.wickets,
    legalDeliveries: scorecard.legalDeliveries ?? fallback.legalDeliveries,
    extras: scorecard.extras ?? fallback.extras,
    fallOfWickets: Array.isArray(scorecard.fallOfWickets)
      ? scorecard.fallOfWickets.map((wicket) => ({ ...wicket }))
      : [],
    batting: fallback.batting.map((player) => ({
      ...player,
      ...batting.get(player.name),
    })),
    bowling: fallback.bowling.map((player) => ({
      ...player,
      ...bowling.get(player.name),
    })),
  };
}

function getTeamPlayers(team: string): string[] {
  return team === TEAM_TWO ? TEAM_TWO_PLAYERS : TEAM_ONE_PLAYERS;
}

function getBowler(team: string, overIndex: number): string {
  const bowlers = team === TEAM_TWO ? TEAM_TWO_BOWLERS : TEAM_ONE_BOWLERS;
  return bowlers[overIndex % bowlers.length];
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
