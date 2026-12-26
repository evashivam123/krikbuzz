import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  CircleAlert,
  LockKeyhole,
  LoaderCircle,
  MessageSquareText,
  Radio,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '../lib/api'
import { useMatchSocket } from '../hooks/useMatchSocket'
import { useAuthStore } from '../stores/authStore'
import { useMatchStore } from '../stores/matchStore'
import type { Ball, MatchDashboard } from '../types'
import { Button, Card, EmptyState, SectionHeading, Skeleton } from '../components/ui'
import { PredictionPanel } from '../components/PredictionPanel'
import { LeaderboardPanel } from '../components/LeaderboardPanel'
import { ChatPanel } from '../components/ChatPanel'

type MatchTab = 'scorecard' | 'commentary' | 'prediction' | 'leaderboard' | 'chat' | 'ask'
type ScoreFeedback = { id: string; label: string; kind: 'run' | 'four' | 'six' | 'wicket' }

const MATCH_TABS: Array<{ id: MatchTab; label: string }> = [
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'prediction', label: 'Predict' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'chat', label: 'Fan chat' },
  { id: 'ask', label: 'Ask match' },
]

export function MatchDetailPage() {
  const { matchId = 'demo' } = useParams()
  useMatchSocket(matchId)
  const queryClient = useQueryClient()
  const storeDashboard = useMatchStore((state) => state.dashboard)
  const setMatch = useMatchStore((state) => state.setMatch)
  const hydrateDashboard = useMatchStore((state) => state.hydrateDashboard)
  const hydrateBalls = useMatchStore((state) => state.hydrateBalls)
  const balls = useMatchStore((state) => state.balls)
  const [matchTab, setMatchTab] = useState<MatchTab>('scorecard')
  const [scoreFeedback, setScoreFeedback] = useState<ScoreFeedback | null>(null)
  const lastAnimatedBallSeq = useRef<number | null>(null)
  const scoreFeedbackTimer = useRef<number | null>(null)
  const latestBall = balls.reduce<Ball | null>((latest, ball) => {
    if (
      ball.matchCycle !== storeDashboard?.matchCycle ||
      ball.innings !== storeDashboard.innings
    ) {
      return latest
    }
    return !latest || ball.seq > latest.seq ? ball : latest
  }, null)

  const dashboardQuery = useQuery({
    queryKey: ['match', matchId],
    queryFn: ({ signal }) => api.getMatch(matchId, signal),
    refetchInterval: 30_000,
  })
  const historyQuery = useQuery({
    queryKey: ['balls', matchId],
    queryFn: ({ signal }) => api.getBalls(matchId, 0, 20, signal),
    enabled: dashboardQuery.isSuccess,
  })

  useEffect(() => {
    setMatch(matchId)
  }, [matchId, setMatch])

  useEffect(() => {
    if (dashboardQuery.data) hydrateDashboard(dashboardQuery.data)
  }, [dashboardQuery.data, hydrateDashboard])

  useEffect(() => {
    if (historyQuery.data) hydrateBalls(historyQuery.data.balls)
  }, [historyQuery.data, hydrateBalls])

  useEffect(() => {
    if (!latestBall) {
      lastAnimatedBallSeq.current = null
      return
    }
    if (lastAnimatedBallSeq.current === null) {
      lastAnimatedBallSeq.current = latestBall.seq
      return
    }
    if (latestBall.seq <= lastAnimatedBallSeq.current) return

    lastAnimatedBallSeq.current = latestBall.seq
    const feedback: ScoreFeedback | null = latestBall.isWicket
      ? { id: `${latestBall.matchCycle}-${latestBall.seq}`, label: 'WICKET', kind: 'wicket' }
      : latestBall.runs === 6
        ? { id: `${latestBall.matchCycle}-${latestBall.seq}`, label: 'SIX!', kind: 'six' }
        : latestBall.runs === 4
          ? { id: `${latestBall.matchCycle}-${latestBall.seq}`, label: 'FOUR!', kind: 'four' }
          : latestBall.runs > 0
            ? {
                id: `${latestBall.matchCycle}-${latestBall.seq}`,
                label: `+${latestBall.runs}`,
                kind: 'run',
              }
            : null
    if (!feedback) return

    setScoreFeedback(feedback)
    if (scoreFeedbackTimer.current !== null) window.clearTimeout(scoreFeedbackTimer.current)
    scoreFeedbackTimer.current = window.setTimeout(() => {
      scoreFeedbackTimer.current = null
      setScoreFeedback((current) => current?.id === feedback.id ? null : current)
    }, 1100)
  }, [latestBall])

  useEffect(() => () => {
    if (scoreFeedbackTimer.current !== null) window.clearTimeout(scoreFeedbackTimer.current)
  }, [])

  useEffect(() => {
    const cycle = storeDashboard?.matchCycle
    if (!cycle) return
    void queryClient.invalidateQueries({ queryKey: ['leaderboard', matchId] })
    void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] })
  }, [matchId, queryClient, storeDashboard?.matchCycle])

  if (dashboardQuery.isLoading && !storeDashboard) {
    return <MatchLoading />
  }
  if (dashboardQuery.isError && !storeDashboard) {
    const error = dashboardQuery.error
    return (
      <main className="page-container">
        <Link to="/" className="back-link"><ArrowLeft size={16} /> All matches</Link>
        <Card className="error-card">
          <EmptyState
            icon={<CircleAlert size={22} />}
            title={error instanceof ApiError && error.status === 404 ? 'Match not found' : 'Match unavailable'}
            description={error instanceof Error ? error.message : 'Try again shortly.'}
          />
          <Button variant="secondary" onClick={() => void dashboardQuery.refetch()}>Try again</Button>
        </Card>
      </main>
    )
  }

  const dashboard = storeDashboard ?? dashboardQuery.data
  if (!dashboard) return null

  const currentBalls = balls.filter(
    (ball) => ball.matchCycle === dashboard.matchCycle && ball.innings === dashboard.innings,
  )

  return (
    <main className="page-container match-page">
      <div className="match-page-topline">
        <Link to="/" className="back-link"><ArrowLeft size={16} /> All matches</Link>
        <div className="cycle-label">DEMO MATCH <span>·</span> CYCLE {dashboard.matchCycle}</div>
      </div>
      <Scoreboard dashboard={dashboard} feedback={scoreFeedback} />

      <div className="match-view-tabs" role="tablist" aria-label="Match panels">
        {MATCH_TABS.map((tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={matchTab === tab.id}
            className={matchTab === tab.id ? 'match-view-tab active' : 'match-view-tab'}
            key={tab.id}
            onClick={() => setMatchTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {matchTab === 'scorecard' && <ScorecardPanel dashboard={dashboard} />}
      {matchTab === 'commentary' && (
        <div className="match-tab-content commentary-tab-content">
          <CurrentOver dashboard={dashboard} balls={currentBalls} loading={historyQuery.isLoading} />
          <CommentaryFeed balls={currentBalls} loading={historyQuery.isLoading} />
          <div className="sidebar-note">
            <Radio size={15} /> Live updates are delivered ball by ball
          </div>
        </div>
      )}
      {matchTab === 'prediction' && (
        <div className="match-tab-content"><PredictionPanel matchId={matchId} dashboard={dashboard} /></div>
      )}
      {matchTab === 'leaderboard' && (
        <div className="match-tab-content"><LeaderboardPanel matchId={matchId} dashboard={dashboard} /></div>
      )}
      {matchTab === 'chat' && (
        <div className="match-tab-content"><ChatPanel matchId={matchId} /></div>
      )}
      {matchTab === 'ask' && (
        <div className="match-tab-content"><AskTheMatch key={matchId} matchId={matchId} /></div>
      )}
    </main>
  )
}

function Scoreboard({
  dashboard,
  feedback,
}: {
  dashboard: MatchDashboard
  feedback: ScoreFeedback | null
}) {
  const connection = useMatchStore((state) => state.connection)
  const inningsScorecard = dashboard.scorecards[dashboard.innings - 1]
  const teamOneFlag = countryFlag(dashboard.teams.team1)
  const teamTwoFlag = countryFlag(dashboard.teams.team2)
  const currentBatsmen = dashboard.currentBatsmen ?? []
  const currentBatterNames = new Set(currentBatsmen)
  const striker = currentBatsmen[0]
  const activeBatterScores = new Map<string, (typeof inningsScorecard.batting)[number]>()
  for (const batter of inningsScorecard.batting) {
    if (!currentBatterNames.has(batter.name)) continue
    const existing = activeBatterScores.get(batter.name)
    if (
      !existing ||
      batter.balls > existing.balls ||
      (batter.balls === existing.balls && batter.runs > existing.runs)
    ) {
      activeBatterScores.set(batter.name, batter)
    }
  }
  const currentBowler = dashboard.currentBowler
  const currentBowlerFigures = currentBowler
    ? inningsScorecard.bowling.find((player) => player.name === currentBowler)
    : undefined
  const inningsOneScore =
    dashboard.innings === 2 && dashboard.target !== null ? dashboard.target - 1 : null
  const chase = dashboard.innings === 2 && dashboard.target !== null
  const currentCycleResult =
    dashboard.result?.matchCycle === dashboard.matchCycle ? dashboard.result : null

  return (
    <Card className="scoreboard-card">
      {feedback && (
        <div
          key={feedback.id}
          className={`scoreboard-feedback ${feedback.kind}`}
          aria-live="polite"
        >
          {feedback.label}
        </div>
      )}
      <div className="scoreboard-top">
        <span className="live-pill"><i /> {dashboard.matchStatus === 'IN_PROGRESS' ? 'LIVE' : dashboard.matchStatus}</span>
        <span className="innings-label">{dashboard.innings === 1 ? '1ST INNINGS' : '2ND INNINGS'} <b>·</b> {dashboard.overs} OVERS</span>
        <ConnectionBadge status={connection} />
      </div>
      <div className="scoreboard-main">
        <div className="team-score-block">
          <div
            className={`large-crest${teamOneFlag ? ' flag-crest' : ''}`}
            role="img"
            aria-label={`${dashboard.teams.team1} flag`}
          >
            {teamOneFlag ?? teamInitials(dashboard.teams.team1)}
          </div>
          <div className="score-team-name">{dashboard.teams.team1}</div>
          {dashboard.innings === 1 ? (
            <strong className="score-value">{dashboard.runs}<span>/{dashboard.wickets}</span></strong>
          ) : (
            <strong className="score-sub-value">{inningsOneScore ?? '—'}<small> 1st inns</small></strong>
          )}
        </div>
        <div className="scoreboard-vs">
          <span>VS</span>
          <div className="score-divider" />
          <small>MATCH<br />CYCLE {dashboard.matchCycle}</small>
        </div>
        <div className="team-score-block">
          <div
            className={`large-crest crest-alt${teamTwoFlag ? ' flag-crest' : ''}`}
            role="img"
            aria-label={`${dashboard.teams.team2} flag`}
          >
            {teamTwoFlag ?? teamInitials(dashboard.teams.team2)}
          </div>
          <div className="score-team-name">{dashboard.teams.team2}</div>
          {dashboard.innings === 2 ? (
            <strong className="score-value">{dashboard.runs}<span>/{dashboard.wickets}</span></strong>
          ) : (
            <strong className="score-sub-value">Yet to bat</strong>
          )}
        </div>
      </div>
      <div className="scoreboard-players">
        <div className="scoreboard-player-group">
          <strong className="scoreboard-player-heading">{inningsScorecard.battingTeam} batting</strong>
          {activeBatterScores.size ? Array.from(activeBatterScores.values()).map((batter) => (
            <div className={`scoreboard-player-row${batter.name === striker ? ' striker' : ''}`} key={batter.name}>
              <strong>{batter.name}</strong>
              <span>{`${batter.runs}${batter.name === striker && !batter.isOut ? '*' : ''} (${batter.balls})`}</span>
            </div>
          )) : <span className="scoreboard-player-empty">Batters not available</span>}
        </div>
        <div className="scoreboard-player-group">
          <strong className="scoreboard-player-heading">{inningsScorecard.bowlingTeam} bowling</strong>
          {currentBowler ? (
            <div className="scoreboard-player-row">
              <strong>{currentBowler}</strong>
              <span>
                {currentBowlerFigures
                  ? `${currentBowlerFigures.wickets}/${currentBowlerFigures.runs} (${formatOvers(currentBowlerFigures.legalDeliveries)})`
                  : '0/0 (0.0)'}
              </span>
            </div>
          ) : <span className="scoreboard-player-empty">Bowler not available</span>}
        </div>
      </div>
      <div className="scoreboard-bottom">
        <div className="score-stat">
          <span>{chase ? 'TARGET' : 'CURRENT RUN RATE'}</span>
          <strong>{chase ? dashboard.target : dashboard.currentRunRate.toFixed(2)}</strong>
        </div>
        <div className="score-stat">
          <span>OVERS</span>
          <strong>{dashboard.overs}</strong>
        </div>
        <div className="score-stat">
          <span>{chase ? 'REQUIRED RUN RATE' : 'LEGAL DELIVERIES'}</span>
          <strong>{chase ? (dashboard.requiredRunRate?.toFixed(2) ?? '—') : dashboard.legalDeliveries}</strong>
        </div>
        <div className="score-stat score-status">
          <span>MATCH STATUS</span>
          <strong>{currentCycleResult?.winner ? `${currentCycleResult.winner} won` : 'In progress'}</strong>
        </div>
      </div>
    </Card>
  )
}

function CurrentOver({
  dashboard,
  balls,
  loading,
}: {
  dashboard: MatchDashboard
  balls: Ball[]
  loading: boolean
}) {
  const activeOver = Math.floor(dashboard.legalDeliveries / 6) + 1
  const displayOver =
    !dashboard.currentOverStarted && dashboard.legalDeliveries > 0
      ? Math.ceil(dashboard.legalDeliveries / 6)
      : activeOver
  const deliveries = useMemo(
    () => balls.filter((ball) => ball.over === displayOver).sort((a, b) => a.seq - b.seq),
    [balls, displayOver],
  )

  return (
    <Card className="over-card">
      <SectionHeading
        title={dashboard.currentOverStarted ? 'This over' : 'Last over'}
        action={<span className="over-number">OVER {displayOver}</span>}
      />
      <div className="delivery-strip" aria-label={`Deliveries in over ${displayOver}`}>
        {loading && deliveries.length === 0 ? (
          Array.from({ length: 6 }, (_, index) => <Skeleton className="delivery-skeleton" key={index} />)
        ) : deliveries.length ? (
          deliveries.map((ball) => <BallChip ball={ball} key={ball.seq} />)
        ) : (
          <span className="over-empty">The first delivery is coming up</span>
        )}
      </div>
      {dashboard.currentBatsmen?.length || dashboard.currentBowler ? (
        <div className="players-line">
          {dashboard.currentBatsmen?.length ? <span>Batting: {dashboard.currentBatsmen.join(' · ')}</span> : null}
          {dashboard.currentBowler ? <span>Bowling: {dashboard.currentBowler}</span> : null}
        </div>
      ) : (
        <div className="players-line muted-copy">Player details aren’t available yet.</div>
      )}
    </Card>
  )
}

function ScorecardPanel({ dashboard }: { dashboard: MatchDashboard }) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(dashboard.innings)

  useEffect(() => {
    setSelectedInnings(dashboard.innings)
  }, [dashboard.innings, dashboard.matchCycle])

  const scorecard = dashboard.scorecards?.[selectedInnings - 1]
  if (!scorecard) return null

  const activeBatters = selectedInnings === dashboard.innings
    ? dashboard.currentBatsmen ?? []
    : []
  const fallOfWickets = scorecard.fallOfWickets ?? []
  const bowlingFigures = scorecard.bowling.filter(
    (player) => player.legalDeliveries > 0 || player.runs > 0,
  )

  return (
    <Card className="scorecard-card">
      <SectionHeading
        title="Scorecard"
        action={<span className="scorecard-live-label"><i /> LIVE</span>}
      />
      <div className="scorecard-innings-tabs" role="tablist" aria-label="Choose innings scorecard">
        {dashboard.scorecards.map((innings, index) => {
          const inningsNumber = index === 0 ? 1 : 2
          return (
            <button
              type="button"
              role="tab"
              aria-selected={selectedInnings === inningsNumber}
              className={selectedInnings === inningsNumber ? 'scorecard-innings-tab active' : 'scorecard-innings-tab'}
              key={innings.battingTeam}
              onClick={() => setSelectedInnings(inningsNumber)}
            >
              <span>{innings.battingTeam}</span>
              <strong>{innings.runs}/{innings.wickets}</strong>
            </button>
          )
        })}
      </div>

      <div className="scorecard-section">
        <div className="scorecard-section-title">
          <strong>Batting</strong>
          <span className="scorecard-column-labels" aria-label="Runs, balls, fours, sixes and strike rate">
            <i>R</i><i>B</i><i>4s</i><i>6s</i><i>S/R</i>
          </span>
        </div>
        {scorecard.batting.map((player) => {
          const isAtCrease = activeBatters.includes(player.name)
          const strikeRate = player.balls > 0 ? (player.runs / player.balls) * 100 : 0
          const status = player.isOut
            ? player.dismissal ?? 'out'
            : isAtCrease || player.balls > 0
              ? 'not out'
              : 'yet to bat'
          return (
            <div className={`scorecard-player-row${isAtCrease ? ' at-crease' : ''}`} key={player.name}>
              <div className="scorecard-player">
                <span className="player-initials">{player.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>
                <div>
                  <strong>{player.name}{isAtCrease && <i aria-label="currently batting">*</i>}</strong>
                  <small>{status}</small>
                </div>
              </div>
              <div className="scorecard-batting-numbers">
                <strong>{player.runs}</strong>
                <span>{player.balls}</span>
                <span>{player.fours}</span>
                <span>{player.sixes}</span>
                <span>{strikeRate.toFixed(1)}</span>
              </div>
            </div>
          )
        })}
        <div className="scorecard-total-row">
          <span>Extras</span><strong>{scorecard.extras}</strong>
        </div>
        <div className="scorecard-total-row scorecard-grand-total">
          <span>Total</span>
          <strong>{scorecard.runs}/{scorecard.wickets} <small>({formatOvers(scorecard.legalDeliveries)} ov)</small></strong>
        </div>
        {fallOfWickets.length > 0 && (
          <div className="scorecard-fall-wickets">
            <strong>Fall of wickets</strong>
            <p>{fallOfWickets.map((wicket) =>
              `${wicket.score}/${wicket.wicket} (${wicket.player}, ${formatOvers(wicket.legalDeliveries)} ov)`,
            ).join(' · ')}</p>
          </div>
        )}
      </div>

      <div className="scorecard-section bowling-section">
        <div className="scorecard-section-title">
          <strong>Bowling · {scorecard.bowlingTeam}</strong>
          <span className="scorecard-column-labels" aria-label="Overs, maidens, runs, wickets and economy">
            <i>O</i><i>M</i><i>R</i><i>W</i><i>Econ</i>
          </span>
        </div>
        {bowlingFigures.length ? bowlingFigures.map((player) => (
          <div className="scorecard-bowler-row" key={player.name}>
            <strong>{player.name}{player.name === dashboard.currentBowler && selectedInnings === dashboard.innings && <i aria-label="currently bowling">*</i>}</strong>
            <span>{formatOvers(player.legalDeliveries)}</span>
            <span>{player.maidens}</span>
            <span>{player.runs}</span>
            <span>{player.wickets}</span>
            <span>{player.legalDeliveries > 0 ? (player.runs * 6 / player.legalDeliveries).toFixed(2) : '—'}</span>
          </div>
        )) : <p className="scorecard-empty">No bowling figures yet.</p>}
      </div>
    </Card>
  )
}

function formatOvers(legalDeliveries: number): string {
  return `${Math.floor(legalDeliveries / 6)}.${legalDeliveries % 6}`
}

function BallChip({ ball }: { ball: Ball }) {
  const label = ball.isWicket ? 'W' : ball.extraType ? ball.extraType === 'wide' ? 'WD' : 'NB' : `${ball.runs}`
  const kind = ball.isWicket
    ? 'wicket'
    : ball.extraType
      ? 'extra'
      : ball.runs === 4
        ? 'four'
        : ball.runs === 6
          ? 'six'
          : ''
  return <span className={`delivery-chip ${kind}`} title={`${ball.runs} runs${ball.isWicket ? ', wicket' : ''}`}>{label}</span>
}

function CommentaryFeed({ balls, loading }: { balls: Ball[]; loading: boolean }) {
  const currentCycle = useMatchStore((state) => state.dashboard?.matchCycle)
  const commentaryBalls = useMemo(
    () =>
      [...balls]
        .filter((ball) => ball.matchCycle === currentCycle),
    [balls, currentCycle],
  )

  return (
    <Card className="commentary-card">
      <SectionHeading title="Ball-by-ball" action={<span className="feed-live"><i /> LIVE FEED</span>} />
      {loading && commentaryBalls.length === 0 ? (
        <div className="feed-skeletons">{[1, 2, 3].map((item) => <Skeleton key={item} className="feed-skeleton" />)}</div>
      ) : commentaryBalls.length ? (
        <div className="commentary-list">
          {commentaryBalls.map((ball) => <CommentaryRow ball={ball} key={ball.seq} />)}
        </div>
      ) : (
        <EmptyState
          icon={<MessageSquareText size={22} />}
          title="Waiting for the first ball"
          description="The live feed will appear here as soon as play begins."
        />
      )}
    </Card>
  )
}

function CommentaryRow({ ball }: { ball: Ball }) {
  const label = ball.isWicket ? 'WICKET' : ball.extraType ? ball.extraType.toUpperCase() : ball.runs === 4 ? 'FOUR' : ball.runs === 6 ? 'SIX' : ball.runs === 0 ? 'DOT' : `${ball.runs} RUN${ball.runs === 1 ? '' : 'S'}`
  const kind = ball.isWicket ? 'wicket' : ball.extraType ? 'extra' : ball.runs === 4 ? 'four' : ball.runs === 6 ? 'six' : ''
  return (
    <article className="commentary-row">
      <div className={`commentary-outcome ${kind}`}>{label}</div>
      <div className="commentary-copy">
        <div className="commentary-meta">OVER {ball.over} <span>·</span> BALL {ball.ballNumber}</div>
        <p>{ball.commentary ?? (ball.commentaryStatus === 'pending' ? 'Commentary is on its way…' : 'No commentary available.')}</p>
        <small>{ball.scoreAfterDelivery.runs}/{ball.scoreAfterDelivery.wickets} <span>·</span> {ball.scoreAfterDelivery.legalBalls} legal deliveries</small>
      </div>
      <div className="row-run">{ball.isWicket ? 'W' : ball.runs}{ball.extraType && <small>+{ball.extras}</small>}</div>
    </article>
  )
}

function AskTheMatch({ matchId }: { matchId: string }) {
  const user = useAuthStore((state) => state.user)
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState<Array<{ question: string; answer: string }>>([])
  const mutation = useMutation({
    mutationFn: (text: string) => api.askMatch(matchId, text),
    onSuccess: ({ answer }, askedQuestion) => {
      setAnswers((current) => [...current, { question: askedQuestion, answer }])
      setQuestion('')
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 401
          ? 'Your session has expired. Sign in again to ask a question.'
          : error instanceof Error
            ? error.message
            : 'Unable to answer right now. Please try again.',
      )
    },
  })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedQuestion = question.trim()
    if (!trimmedQuestion || mutation.isPending) return
    if (!user) {
      toast('Sign in to ask a question about this match.')
      return
    }
    mutation.mutate(trimmedQuestion)
  }

  return (
    <Card className="ask-card">
      <SectionHeading title="Ask the Match" />
      <p className="ask-intro">Ask about the live score, batting or bowling, target, and run rates.</p>
      <div className="ask-examples">
        <span>What’s the current score?</span>
        <span>What’s the target?</span>
        <span>What’s the required run rate?</span>
      </div>
      {answers.length > 0 && (
        <div className="ask-answer-list" aria-live="polite">
          {answers.map((item, index) => (
            <article className="ask-turn" key={`${index}-${item.question}`}>
              <p className="ask-question"><strong>You</strong> {item.question}</p>
              <p className="ask-answer"><strong>Match</strong> {item.answer}</p>
            </article>
          ))}
        </div>
      )}
      {mutation.isPending && <p className="ask-pending" role="status">Checking current match data…</p>}
      {!user ? (
        <div className="ask-guest">
          <LockKeyhole size={15} />
          <span>Sign in to ask about this match.</span>
          <Link to="/login">Log in</Link>
        </div>
      ) : (
        <form className="ask-input-row" onSubmit={submit}>
          <input
            aria-label="Ask the match"
            autoComplete="off"
            maxLength={500}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask a question about this match…"
            value={question}
            disabled={mutation.isPending}
          />
          <button
            type="submit"
            disabled={!question.trim() || mutation.isPending}
            aria-label="Submit question"
          >
            {mutation.isPending
              ? <LoaderCircle className="spin" size={17} />
              : <ArrowUpRight size={17} />}
          </button>
        </form>
      )}
    </Card>
  )
}

function ConnectionBadge({ status }: { status: 'connected' | 'reconnecting' | 'disconnected' }) {
  return (
    <span className={`connection-badge ${status}`}>
      <i /> {status === 'connected' ? 'Connected' : status === 'reconnecting' ? 'Reconnecting' : 'Offline'}
    </span>
  )
}

function teamInitials(name: string): string {
  return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
}

function countryFlag(name: string): string | null {
  const normalizedName = name.toLowerCase()
  if (normalizedName.includes('india')) return '🇮🇳'
  if (normalizedName.includes('australia')) return '🇦🇺'
  return null
}

function MatchLoading() {
  return (
    <main className="page-container match-loading">
      <Skeleton className="score-skeleton" />
      <div className="loading-columns"><Skeleton /><Skeleton /></div>
    </main>
  )
}

export { PredictionPanel, LeaderboardPanel, ChatPanel }
