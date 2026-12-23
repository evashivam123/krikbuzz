export type UserRole = 'fan' | 'admin'
export type PredictionBucket = '0-5' | '6-10' | '11+'
export type PredictionStatus = 'pending' | 'locked' | 'settled' | 'cancelled'
export type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected'

export interface AuthUser {
  id: string
  name: string
  email: string
  role: UserRole
}

export interface AuthResponse {
  message: string
  token: string
  user: AuthUser
}

export interface MatchDashboard {
  matchId: string
  matchCycle: number
  teams: { team1: string; team2: string }
  innings: 1 | 2
  runs: number
  wickets: number
  overs: string
  legalDeliveries: number
  currentOverStarted: boolean
  currentRunRate: number
  target: number | null
  requiredRunRate: number | null
  currentBatsmen: string[] | null
  currentBowler: string | null
  scorecards: [InningsScorecard, InningsScorecard]
  matchStatus: 'IN_PROGRESS'
  result: {
    matchCycle: number
    winner: string
    team1Runs: number
    team2Runs: number
    completedAt: string
  } | null
  latestBallSequence: number
  lastUpdatedAt: string
  recentBalls?: Ball[]
}

export interface BatterScore {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  isOut: boolean
  dismissal: string | null
}

export interface BowlerFigures {
  name: string
  legalDeliveries: number
  maidens: number
  runs: number
  wickets: number
}

export interface InningsScorecard {
  battingTeam: string
  bowlingTeam: string
  runs: number
  wickets: number
  legalDeliveries: number
  extras: number
  fallOfWickets: Array<{
    wicket: number
    player: string
    score: number
    legalDeliveries: number
  }>
  batting: BatterScore[]
  bowling: BowlerFigures[]
}

export interface Ball {
  ballId: string
  matchId: string
  matchCycle: number
  seq: number
  innings: 1 | 2
  over: number
  ballNumber: number
  runs: number
  extras: number
  extraType: 'wide' | 'no-ball' | null
  batsman: string | null
  bowler: string | null
  scoreAfterDelivery: { runs: number; wickets: number; legalBalls: number }
  isWicket: boolean
  isLegal: boolean
  commentary: string | null
  commentaryStatus: 'pending' | 'completed'
  commentaryGeneratedAt: string | null
  createdAt: string
  updatedAt?: string
}

export interface BallEvent {
  type: 'ball'
  matchId: string
  matchCycle: number
  seq: number
  innings: 1 | 2
  over: number
  ballNumber: number
  runs: number
  extras: number
  extraType: 'wide' | 'no-ball' | null
  batsman: string | null
  bowler: string | null
  currentBatsmen?: string[]
  currentBowler?: string | null
  scorecards?: [InningsScorecard, InningsScorecard]
  isWicket: boolean
  isLegal: boolean
  scoreAfter: { runs: number; wickets: number; legalBalls: number }
  commentary: null
}

export interface CommentaryEvent {
  type: 'commentary'
  matchId: string
  ballSeq: number
  text: string
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  name: string
  points: number
  totalPredictions: number
  correctPredictions: number
}

export interface LeaderboardEvent {
  type: 'leaderboard'
  matchId: string
  matchCycle: number
  leaderboard: LeaderboardEntry[]
}

export interface Prediction {
  id: string
  matchId: string
  matchCycle: number
  innings: 1 | 2
  over: number
  bucket: PredictionBucket
  actualRuns: number | null
  actualBucket: PredictionBucket | null
  points: number
  status: PredictionStatus
  createdAt: string
  lockedAt: string | null
  settledAt: string | null
}

export interface PredictionListResponse {
  predictions: Prediction[]
}

export interface ChatMessage {
  id: string
  userId: string
  userName: string
  text: string
  createdAt: string
}

export interface ChatEvent {
  type: 'chat'
  matchId: string
  message: ChatMessage
}
