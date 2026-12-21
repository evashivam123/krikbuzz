import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, LockKeyhole, Sparkles, Target } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ApiError, api } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { useMatchStore } from '../stores/matchStore'
import type { MatchDashboard, Prediction, PredictionBucket } from '../types'
import { Button, Card, SectionHeading, Skeleton } from './ui'

const OPTIONS: Array<{ value: PredictionBucket; label: string; caption: string }> = [
  { value: '0-5', label: '0–5', caption: 'A quiet over' },
  { value: '6-10', label: '6–10', caption: 'A steady over' },
  { value: '11+', label: '11+', caption: 'A big over' },
]

export function PredictionPanel({
  matchId,
  dashboard,
}: {
  matchId: string
  dashboard: MatchDashboard
}) {
  const user = useAuthStore((state) => state.user)
  const queryClient = useQueryClient()
  const storePredictions = useMatchStore((state) => state.predictions)
  const setPredictions = useMatchStore((state) => state.setPredictions)
  const [selected, setSelected] = useState<PredictionBucket | null>(null)
  const over = Math.floor(dashboard.legalDeliveries / 6) + 1
  const eligible =
    dashboard.legalDeliveries < 120 &&
    !dashboard.currentOverStarted &&
    dashboard.matchStatus === 'IN_PROGRESS'

  const predictionQuery = useQuery({
    queryKey: ['my-predictions', matchId, dashboard.matchCycle],
    queryFn: ({ signal }) => api.getMyPredictions(matchId, signal),
    enabled: Boolean(user),
  })

  useEffect(() => {
    if (predictionQuery.data) setPredictions(predictionQuery.data.predictions)
  }, [predictionQuery.data, setPredictions])

  const predictions = predictionQuery.data?.predictions ?? storePredictions
  const currentPrediction = useMemo(
    () =>
      predictions.find(
        (prediction) =>
          prediction.matchCycle === dashboard.matchCycle &&
          prediction.innings === dashboard.innings &&
          prediction.over === over,
      ) ?? null,
    [dashboard.innings, dashboard.matchCycle, over, predictions],
  )

  const mutation = useMutation({
    mutationFn: (bucket: PredictionBucket) =>
      api.submitPrediction(matchId, { innings: dashboard.innings, over, bucket }),
    onSuccess: ({ prediction }) => {
      const next = [
        ...predictions.filter(
          (item) =>
            !(
              item.matchCycle === prediction.matchCycle &&
              item.innings === prediction.innings &&
              item.over === prediction.over
            ),
        ),
        prediction,
      ]
      setPredictions(next)
      queryClient.setQueryData(['my-predictions', matchId, dashboard.matchCycle], {
        predictions: next,
      })
      setSelected(null)
      toast.success(`Prediction locked in for over ${over}.`)
    },
    onError: (error) => {
      const message =
        error instanceof ApiError && error.status === 409
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not submit your prediction.'
      toast.error(message)
      void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] })
      void queryClient.invalidateQueries({ queryKey: ['match', matchId] })
    },
  })

  return (
    <Card className="prediction-card">
      <SectionHeading
        title="Over predictor"
        action={<span className="prediction-icon"><Sparkles size={16} /></span>}
      />
      <p className="panel-description">Pick the total runs for the next over.</p>
      <div className="prediction-over">
        <div><span>YOUR NEXT OVER</span><strong>Over {over}</strong></div>
        <span className={eligible ? 'open-state' : 'locked-state'}>
          {eligible ? <><i /> OPEN</> : <><LockKeyhole size={12} /> LOCKED</>}
        </span>
      </div>

      {predictionQuery.isLoading && user ? (
        <div className="prediction-skeletons">{OPTIONS.map((item) => <Skeleton key={item.value} />)}</div>
      ) : currentPrediction ? (
        <PredictionResult prediction={currentPrediction} />
      ) : !user ? (
        <div className="guest-prompt">
          <div className="prompt-icon"><Target size={19} /></div>
          <strong>Make your call</strong>
          <p>Sign in to predict the runs in the next over.</p>
          <Link to="/login" className="panel-action-link">Log in or join free <span>→</span></Link>
        </div>
      ) : !eligible ? (
        <div className="locked-message"><LockKeyhole size={17} /> This over has started. Predictions are locked.</div>
      ) : (
        <>
          <div className="prediction-options" role="group" aria-label="Choose expected over runs">
            {OPTIONS.map((option) => (
              <button
                type="button"
                key={option.value}
                aria-pressed={selected === option.value}
                className={selected === option.value ? 'prediction-option selected' : 'prediction-option'}
                onClick={() => setSelected(option.value)}
              >
                <strong>{option.label}</strong><span>{option.caption}</span>
              </button>
            ))}
          </div>
          <Button
            className="prediction-submit"
            disabled={!selected || !eligible}
            loading={mutation.isPending}
            onClick={() => selected && mutation.mutate(selected)}
          >
            Submit prediction
          </Button>
          <p className="points-hint"><b>10 pts</b> exact · <b>3 pts</b> adjacent</p>
        </>
      )}
      {predictionQuery.isError && user && !currentPrediction && (
        <p className="inline-warning">Your saved prediction could not be loaded. {predictionQuery.error.message}</p>
      )}
    </Card>
  )
}

function PredictionResult({ prediction }: { prediction: Prediction }) {
  const state =
    prediction.status === 'settled'
      ? prediction.points > 0
        ? 'prediction-won'
        : 'prediction-settled'
      : prediction.status === 'locked'
        ? 'prediction-locked'
        : prediction.status === 'cancelled'
          ? 'prediction-cancelled'
          : 'prediction-pending'
  return (
    <div className={`prediction-result ${state}`}>
      <div className="prediction-result-icon">
        {prediction.status === 'settled' ? <Check size={18} /> : <LockKeyhole size={17} />}
      </div>
      <div className="prediction-result-copy">
        <span>YOUR PICK · OVER {prediction.over}</span>
        <strong>{prediction.bucket} runs</strong>
        <small>
          {prediction.status === 'settled'
            ? `${prediction.actualRuns ?? 0} runs · ${prediction.points} points`
            : prediction.status === 'cancelled'
              ? 'Over incomplete · no points awarded'
              : prediction.status === 'locked'
                ? 'Locked · waiting for over result'
                : 'Pending · waiting for the first delivery'}
        </small>
      </div>
      {prediction.status === 'settled' && <b className="points-awarded">+{prediction.points}</b>}
    </div>
  )
}
