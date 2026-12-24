import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CircleAlert, Radio, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../lib/api'
import { Button, Card, EmptyState, SectionHeading, Skeleton } from '../components/ui'
import type { MatchDashboard } from '../types'

export function MatchListPage() {
  const matches = useQuery({
    queryKey: ['matches'],
    queryFn: ({ signal }) => api.getMatches(signal),
    refetchInterval: 10_000,
  })

  return (
    <main className="page-container matches-page">
      <section className="welcome-strip">
        <div>
          <span className="eyebrow light-eyebrow"><Radio size={14} /> KRICKBUZZ LIVE</span>
          <h1>Cricket, <span>live and unfiltered.</span></h1>
          <p>Follow every run, wicket, and turning point as it happens.</p>
          <a className="hero-cta" href="#live-matches">
            Explore live matches <ArrowRight size={16} />
          </a>
        </div>
        <div className="welcome-decoration" aria-hidden="true">
          <span className="orbit orbit-one" /><span className="orbit orbit-two" />
          <span className="ball-art" />
        </div>
      </section>

      <section className="matches-section" id="live-matches">
        <SectionHeading
          title="Live & upcoming"
          action={<span className="live-count"><i /> {matches.data?.matches.length ?? 0} MATCHES</span>}
        />
        {matches.isLoading ? (
          <div className="match-grid">
            {[1, 2].map((item) => <Skeleton className="match-skeleton" key={item} />)}
          </div>
        ) : matches.isError ? (
          <Card className="error-card">
            <EmptyState
              icon={<CircleAlert size={22} />}
              title="Scores aren’t loading"
              description={matches.error instanceof ApiError ? matches.error.message : 'Try again in a moment.'}
            />
            <Button variant="secondary" onClick={() => void matches.refetch()}>Try again</Button>
          </Card>
        ) : (matches.data?.matches.length ?? 0) === 0 ? (
          <Card>
            <EmptyState icon={<Trophy size={22} />} title="No matches yet" description="Check back soon for live cricket." />
          </Card>
        ) : (
          <div className={`match-grid${matches.data?.matches.length === 1 ? ' match-grid-single' : ''}`}>
            {matches.data?.matches.map((match) => <MatchCard key={match.matchId} match={match} />)}
          </div>
        )}
      </section>

      <section className="demo-banner">
        <div className="demo-icon"><Trophy size={20} /></div>
        <div><strong>New to Krikbuzz?</strong><span>Jump into the live demo match and see every ball in action.</span></div>
        <Link to="/matches/demo" className="demo-link">Open demo <ArrowRight size={16} /></Link>
      </section>
    </main>
  )
}

function MatchCard({ match }: { match: MatchDashboard }) {
  const battingTeam = match.innings === 1 ? match.teams.team1 : match.teams.team2
  const otherTeam = match.innings === 1 ? match.teams.team2 : match.teams.team1
  return (
    <Link to={`/matches/${encodeURIComponent(match.matchId)}`} className="match-card-link">
      <Card className="match-card">
        <div className="match-card-top">
          <span className="series-label">DEMO · CYCLE {match.matchCycle}</span>
          <span className="status-live"><i /> LIVE</span>
        </div>
        <div className="match-card-team">
          <span className="team-crest">{teamInitials(battingTeam)}</span>
          <strong>{battingTeam}</strong>
          <span className="team-score">{match.runs}/{match.wickets}</span>
        </div>
        <div className="match-card-team">
          <span className="team-crest muted-crest">{teamInitials(otherTeam)}</span>
          <strong>{otherTeam}</strong>
          <span className="team-score team-score-muted">
            {match.innings === 2 && match.target !== null ? `${match.target - 1} all out` : 'Yet to bat'}
          </span>
        </div>
        <div className="match-card-bottom">
          <span>{match.innings === 1 ? '1st innings' : '2nd innings'} · {match.overs} overs</span>
          <ArrowRight size={17} />
        </div>
      </Card>
    </Link>
  )
}

function teamInitials(name: string): string {
  return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
}
