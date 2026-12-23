import { create } from 'zustand'
import type {
  Ball,
  BallEvent,
  CommentaryEvent,
  ConnectionStatus,
  LeaderboardEntry,
  MatchDashboard,
  Prediction,
} from '../types'

interface MatchState {
  matchId: string | null
  dashboard: MatchDashboard | null
  balls: Ball[]
  latestSeq: number
  connection: ConnectionStatus
  leaderboard: LeaderboardEntry[] | null
  leaderboardCycle: number | null
  predictions: Prediction[]
  setMatch: (matchId: string) => void
  hydrateDashboard: (dashboard: MatchDashboard) => void
  hydrateBalls: (balls: Ball[]) => void
  setConnection: (connection: ConnectionStatus) => void
  receiveBalls: (balls: Ball[]) => BallEvent | null
  receiveLiveScorecard: (event: BallEvent) => void
  receiveCommentary: (event: CommentaryEvent) => void
  setLeaderboard: (cycle: number, leaderboard: LeaderboardEntry[]) => void
  setPredictions: (predictions: Prediction[]) => void
}

function mergeBalls(current: Ball[], incoming: Ball[]): Ball[] {
  const merged = [...current]
  for (const ball of incoming) {
    const index = merged.findIndex((existing) => existing.seq === ball.seq)
    if (index < 0) {
      const insertAt = merged.findIndex((existing) => existing.seq < ball.seq)
      if (insertAt < 0) merged.push(ball)
      else merged.splice(insertAt, 0, ball)
      continue
    }
    const previous = merged[index]
    const incomingHasCommentary = ball.commentaryStatus === 'completed' && Boolean(ball.commentary)
    const previousHasCommentary =
      previous.commentaryStatus === 'completed' && Boolean(previous.commentary)
    merged[index] = {
      ...previous,
      ...ball,
      ballId: ball.ballId.startsWith('live-') ? previous.ballId : ball.ballId,
      extraType: ball.extraType ?? previous.extraType,
      batsman: ball.batsman ?? previous.batsman,
      bowler: ball.bowler ?? previous.bowler,
      commentary: incomingHasCommentary
        ? ball.commentary
        : previousHasCommentary
          ? previous.commentary
          : ball.commentary,
      commentaryStatus: incomingHasCommentary || !previousHasCommentary
        ? ball.commentaryStatus
        : previous.commentaryStatus,
      commentaryGeneratedAt: ball.commentaryGeneratedAt ?? previous.commentaryGeneratedAt,
    }
  }
  return merged
}

export const useMatchStore = create<MatchState>((set, get) => ({
  matchId: null,
  dashboard: null,
  balls: [],
  latestSeq: 0,
  connection: 'disconnected',
  leaderboard: null,
  leaderboardCycle: null,
  predictions: [],
  setMatch: (matchId) => {
    if (get().matchId === matchId) return
    set({
      matchId,
      dashboard: null,
      balls: [],
      latestSeq: 0,
      connection: 'disconnected',
      leaderboard: null,
      leaderboardCycle: null,
      predictions: [],
    })
  },
  hydrateDashboard: (dashboard) => {
    const state = get()
    if (state.matchId !== dashboard.matchId) return
    if (state.dashboard && dashboard.matchCycle < state.dashboard.matchCycle) return
    if (dashboard.matchCycle > (state.dashboard?.matchCycle ?? 0)) {
      set({
        dashboard,
        balls: [],
        latestSeq: dashboard.latestBallSequence,
        leaderboard: null,
        leaderboardCycle: null,
        predictions: [],
      })
      return
    }
    if (dashboard.latestBallSequence < state.latestSeq) return
    set({
      dashboard,
      latestSeq: Math.max(state.latestSeq, dashboard.latestBallSequence),
      balls: dashboard.recentBalls ? mergeBalls(state.balls, dashboard.recentBalls) : state.balls,
    })
  },
  hydrateBalls: (balls) => {
    const current = get()
    const relevant = balls.filter(
      (ball) =>
        ball.matchId === current.matchId &&
        ball.matchCycle === current.dashboard?.matchCycle,
    )
    const newest = relevant.reduce<Ball | null>(
      (latest, ball) => (!latest || ball.seq > latest.seq ? ball : latest),
      null,
    )
    const latestSeq = Math.max(current.latestSeq, newest?.seq ?? 0)
    let dashboard = current.dashboard
    if (
      dashboard &&
      newest &&
      newest.matchCycle === dashboard.matchCycle &&
      newest.innings === dashboard.innings &&
      newest.seq >= dashboard.latestBallSequence
    ) {
      dashboard = {
        ...dashboard,
        runs: newest.scoreAfterDelivery.runs,
        wickets: newest.scoreAfterDelivery.wickets,
        legalDeliveries: newest.scoreAfterDelivery.legalBalls,
        overs: `${Math.floor(newest.scoreAfterDelivery.legalBalls / 6)}.${newest.scoreAfterDelivery.legalBalls % 6}`,
        currentRunRate:
          newest.scoreAfterDelivery.legalBalls > 0
            ? Math.round(
                (newest.scoreAfterDelivery.runs /
                  (newest.scoreAfterDelivery.legalBalls / 6)) *
                  100,
              ) / 100
            : 0,
        currentOverStarted: !(
          newest.isLegal &&
          newest.scoreAfterDelivery.legalBalls > 0 &&
          newest.scoreAfterDelivery.legalBalls % 6 === 0
        ),
        latestBallSequence: newest.seq,
      }
    }
    set({ balls: mergeBalls(current.balls, relevant), latestSeq, dashboard })
  },
  setConnection: (connection) => set({ connection }),
  receiveBalls: (balls) => {
    const current = get()
    if (!current.dashboard || current.matchId === null) return null
    const relevant = balls
      .filter(
        (ball) =>
          ball.matchId === current.matchId &&
          ball.matchCycle >= current.dashboard!.matchCycle,
      )
      .sort((left, right) => left.seq - right.seq)
    if (relevant.length === 0) return null

    let dashboard = current.dashboard
    let lastNewEvent: BallEvent | null = null
    let latestSeq = current.latestSeq
    let nextBalls = current.balls
    for (const incoming of relevant) {
      if (incoming.seq <= latestSeq) {
        nextBalls = mergeBalls(nextBalls, [incoming])
        continue
      }
      latestSeq = incoming.seq
      nextBalls = mergeBalls(nextBalls, [incoming])
      if (incoming.matchCycle > dashboard.matchCycle) {
        set({ latestSeq, balls: [], leaderboard: null, leaderboardCycle: null, predictions: [] })
        return incomingToEvent(incoming)
      }
      if (incoming.innings !== dashboard.innings) {
        lastNewEvent = incomingToEvent(incoming)
        continue
      }
      const score = incoming.scoreAfterDelivery
      const completedOver =
        incoming.isLegal && score.legalBalls > 0 && score.legalBalls % 6 === 0
      dashboard = {
        ...dashboard,
        runs: score.runs,
        wickets: score.wickets,
        legalDeliveries: score.legalBalls,
        overs: `${Math.floor(score.legalBalls / 6)}.${score.legalBalls % 6}`,
        currentRunRate:
          score.legalBalls > 0
            ? Math.round((score.runs / (score.legalBalls / 6)) * 100) / 100
            : 0,
        currentOverStarted: !completedOver,
        latestBallSequence: incoming.seq,
      }
      lastNewEvent = incomingToEvent(incoming)
    }
    set({ dashboard, balls: nextBalls, latestSeq })
    return lastNewEvent
  },
  receiveLiveScorecard: (event) => {
    const state = get()
    const dashboard = state.dashboard
    if (
      state.matchId !== event.matchId ||
      !dashboard ||
      !event.scorecards ||
      event.matchCycle !== dashboard.matchCycle ||
      event.innings !== dashboard.innings
    ) {
      return
    }
    set({
      dashboard: {
        ...dashboard,
        scorecards: event.scorecards,
        currentBatsmen: event.currentBatsmen ?? [event.batsman].filter(
          (player): player is string => player !== null,
        ),
        currentBowler: event.currentBowler ?? event.bowler,
      },
    })
  },
  receiveCommentary: (event) => {
    const state = get()
    if (state.matchId !== event.matchId) return
    set({
      balls: state.balls.map((ball) =>
        ball.seq === event.ballSeq
          ? {
              ...ball,
              commentary: event.text,
              commentaryStatus: 'completed',
              commentaryGeneratedAt: new Date().toISOString(),
            }
          : ball,
      ),
    })
  },
  setLeaderboard: (cycle, leaderboard) => {
    const dashboard = get().dashboard
    if (!dashboard || cycle !== dashboard.matchCycle) return
    set({ leaderboard, leaderboardCycle: cycle })
  },
  setPredictions: (predictions) => set({ predictions }),
}))

function incomingToEvent(ball: Ball): BallEvent {
  return {
    type: 'ball',
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballNumber: ball.ballNumber,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    isWicket: ball.isWicket,
    isLegal: ball.isLegal,
    scoreAfter: ball.scoreAfterDelivery,
    commentary: null,
  }
}
