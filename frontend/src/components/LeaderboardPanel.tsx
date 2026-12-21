import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Crown, Medal, Trophy } from 'lucide-react'
import { api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { useMatchStore } from '../stores/matchStore'
import type { MatchDashboard } from '../types'
import { Card, EmptyState, SectionHeading, Skeleton } from './ui'

export function LeaderboardPanel({
  matchId,
  dashboard,
}: {
  matchId: string
  dashboard: MatchDashboard
}) {
  const user = useAuthStore((state) => state.user)
  const liveBoard = useMatchStore((state) => state.leaderboard)
  const liveCycle = useMatchStore((state) => state.leaderboardCycle)
  const setLeaderboard = useMatchStore((state) => state.setLeaderboard)
  const query = useQuery({
    queryKey: ['leaderboard', matchId, dashboard.matchCycle],
    queryFn: ({ signal }) => api.getLeaderboard(matchId, signal),
  })

  useEffect(() => {
    if (query.data) setLeaderboard(dashboard.matchCycle, query.data.leaderboard)
  }, [dashboard.matchCycle, query.data, setLeaderboard])

  const entries = liveCycle === dashboard.matchCycle ? liveBoard : query.data?.leaderboard

  return (
    <Card className="leaderboard-card">
      <SectionHeading
        title="Leaderboard"
        action={<span className="leaderboard-cycle">CYCLE {dashboard.matchCycle}</span>}
      />
      <p className="panel-description">Fans making their calls count.</p>
      {query.isLoading && !entries ? (
        <div className="leader-skeletons">{[1, 2, 3].map((item) => <Skeleton key={item} />)}</div>
      ) : query.isError && !entries ? (
        <EmptyState icon={<Trophy size={21} />} title="Leaderboard unavailable" description={query.error.message} />
      ) : entries?.length ? (
        <div className="leaderboard-list">
          <div className="leaderboard-labels"><span>FAN</span><span>POINTS</span></div>
          {entries.map((entry) => (
            <LeaderboardRow key={entry.userId} entry={entry} highlight={entry.userId === user?.id} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<Trophy size={21} />} title="No points on the board yet" description="Make a prediction and claim the top spot." />
      )}
    </Card>
  )
}

function LeaderboardRow({
  entry,
  highlight,
}: {
  entry: import('../types').LeaderboardEntry
  highlight: boolean
}) {
  return (
    <div className={highlight ? 'leaderboard-row current-user' : 'leaderboard-row'}>
      <span className={`rank rank-${entry.rank}`}>
        {entry.rank === 1 ? <Crown size={15} /> : entry.rank < 4 ? <Medal size={15} /> : entry.rank}
      </span>
      <span className="leader-person">
        <strong>{entry.name}{highlight && <small>YOU</small>}</strong>
        <span>{entry.correctPredictions}/{entry.totalPredictions} exact picks</span>
      </span>
      <strong className="leader-points">{entry.points}<small> pts</small></strong>
    </div>
  )
}
