import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, getWebSocketUrl } from '../lib/api'
import { useMatchStore } from '../stores/matchStore'
import type {
  Ball,
  BallEvent,
  ChatEvent,
  ChatMessage,
  CommentaryEvent,
  LeaderboardEvent,
} from '../types'

const MAX_BACKOFF_MS = 30_000

export function useMatchSocket(matchId: string): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    let active = true
    let socket: WebSocket | null = null
    let reconnectTimer: number | undefined
    let reconnectAttempt = 0
    let processing = Promise.resolve()
    let backfilling = false
    useMatchStore.getState().setMatch(matchId)

    const processBall = async (event: BallEvent) => {
      if (!active || event.matchId !== matchId) return
      const state = useMatchStore.getState()
      if (state.dashboard && event.matchCycle < state.dashboard.matchCycle) return
      if (event.seq <= state.latestSeq) return

      let updates: Ball[] = []
      if (event.seq > state.latestSeq + 1 && !backfilling) {
        backfilling = true
        try {
          const history = await api.getBalls(matchId, state.latestSeq)
          updates = history.balls
        } catch (error) {
          console.warn('Unable to backfill missed match balls:', error)
        } finally {
          backfilling = false
        }

      }

      if (!active) return
      updates.push(eventToBall(event))
      const uniqueUpdates = [...new Map(updates.map((ball) => [ball.seq, ball])).values()]
        .sort((left, right) => left.seq - right.seq)
      const newest = uniqueUpdates.at(-1)
      const store = useMatchStore.getState()
      store.receiveBalls(uniqueUpdates)
      store.receiveLiveScorecard(event)
      if (
        newest &&
        state.dashboard &&
        (newest.matchCycle > state.dashboard.matchCycle ||
          newest.innings !== state.dashboard.innings ||
          (newest.innings === state.dashboard.innings &&
            (newest.scoreAfterDelivery.legalBalls >= 120 ||
              newest.scoreAfterDelivery.wickets >= 10 ||
              (state.dashboard.innings === 2 &&
                state.dashboard.target !== null &&
                newest.scoreAfterDelivery.runs >= state.dashboard.target))))
      ) {
        await queryClient.invalidateQueries({ queryKey: ['match', matchId] })
        await queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] })
        await queryClient.invalidateQueries({ queryKey: ['leaderboard', matchId] })
      }
    }

    const recoverChatHistory = async () => {
      try {
        const history = await api.getChat(matchId)
        if (!active) return
        const matchCycle = useMatchStore.getState().dashboard?.matchCycle ?? 1
        queryClient.setQueryData<ChatQueryData>(['chat', matchId, matchCycle], (current) =>
          mergeChatData(current, history),
        )
      } catch (error) {
        if (active) console.warn('Unable to recover missed chat messages:', error)
      }
    }

    const connect = () => {
      if (!active) return
      const since = useMatchStore.getState().latestSeq
      useMatchStore.getState().setConnection('reconnecting')
      const connection = new WebSocket(getWebSocketUrl(matchId, since))
      socket = connection
      let stableTimer: number | undefined

      connection.onopen = () => {
        if (!active) return
        stableTimer = window.setTimeout(() => {
          reconnectAttempt = 0
        }, 10_000)
        useMatchStore.getState().setConnection('connected')
        void recoverChatHistory()
      }

      connection.onmessage = (message) => {
        processing = processing
          .then(async () => {
            if (typeof message.data !== 'string') return
            let event: unknown
            try {
              event = JSON.parse(message.data) as unknown
            } catch {
              return
            }
            if (!isRecord(event) || typeof event.type !== 'string') return

            if (event.type === 'ball' && isBallEvent(event)) {
              await processBall(event)
            } else if (event.type === 'commentary' && isCommentaryEvent(event)) {
              useMatchStore.getState().receiveCommentary(event)
            } else if (event.type === 'leaderboard' && isLeaderboardEvent(event)) {
              useMatchStore.getState().setLeaderboard(event.matchCycle, event.leaderboard)
              queryClient.setQueryData(['leaderboard', matchId, event.matchCycle], {
                matchCycle: event.matchCycle,
                leaderboard: event.leaderboard,
              })
            } else if (
              event.type === 'chat' &&
              isChatEvent(event) &&
              event.matchId === matchId
            ) {
              const matchCycle = useMatchStore.getState().dashboard?.matchCycle ?? 1
              queryClient.setQueryData<ChatQueryData>(['chat', matchId, matchCycle], (current) =>
                mergeChatData(current, {
                  messages: [event.message],
                  nextCursor: current?.nextCursor ?? null,
                }),
              )
            } else if (event.type === 'prediction_locked') {
              await queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] })
            }
          })
          .catch((error: unknown) => {
            console.error('Unable to process live match event:', error)
          })
      }

      connection.onerror = () => connection.close()
      connection.onclose = () => {
        if (stableTimer !== undefined) window.clearTimeout(stableTimer)
        if (!active) return
        useMatchStore.getState().setConnection('reconnecting')
        reconnectAttempt += 1
        const baseDelay = Math.min(1000 * 2 ** (reconnectAttempt - 1), MAX_BACKOFF_MS)
        const delay = Math.round(baseDelay * (0.75 + Math.random() * 0.5))
        reconnectTimer = window.setTimeout(connect, delay)
      }
    }

    connect()
    return () => {
      active = false
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer)
      socket?.close()
      useMatchStore.getState().setConnection('disconnected')
    }
  }, [matchId, queryClient])
}

interface ChatQueryData {
  messages: ChatMessage[]
  nextCursor: string | null
}

function mergeChatData(
  current: ChatQueryData | undefined,
  incoming: ChatQueryData,
): ChatQueryData {
  const messages = new Map<string, ChatMessage>()
  for (const message of current?.messages ?? []) messages.set(message.id, message)
  for (const message of incoming.messages) messages.set(message.id, message)
  return {
    messages: [...messages.values()].sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    ),
    nextCursor: current?.nextCursor ?? incoming.nextCursor,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isChatEvent(value: Record<string, unknown>): value is Record<string, unknown> & ChatEvent {
  return (
    typeof value.matchId === 'string' &&
    isRecord(value.message) &&
    typeof value.message.id === 'string' &&
    typeof value.message.userId === 'string' &&
    typeof value.message.userName === 'string' &&
    typeof value.message.text === 'string' &&
    typeof value.message.createdAt === 'string' &&
    value.message.id.length > 0
  )
}

function isBallEvent(value: Record<string, unknown>): value is Record<string, unknown> & BallEvent {
  return (
    typeof value.matchId === 'string' &&
    typeof value.matchCycle === 'number' &&
    typeof value.seq === 'number' &&
    (value.innings === 1 || value.innings === 2) &&
    typeof value.over === 'number' &&
    typeof value.ballNumber === 'number' &&
    typeof value.runs === 'number' &&
    typeof value.extras === 'number' &&
    (value.extraType === null || value.extraType === 'wide' || value.extraType === 'no-ball') &&
    (value.batsman === null || typeof value.batsman === 'string') &&
    (value.bowler === null || typeof value.bowler === 'string') &&
    (value.currentBatsmen === undefined ||
      (Array.isArray(value.currentBatsmen) && value.currentBatsmen.every((player) => typeof player === 'string'))) &&
    (value.currentBowler === undefined ||
      value.currentBowler === null ||
      typeof value.currentBowler === 'string') &&
    (value.scorecards === undefined ||
      (Array.isArray(value.scorecards) && value.scorecards.length === 2)) &&
    typeof value.isWicket === 'boolean' &&
    typeof value.isLegal === 'boolean' &&
    isRecord(value.scoreAfter) &&
    typeof value.scoreAfter.runs === 'number' &&
    typeof value.scoreAfter.wickets === 'number' &&
    typeof value.scoreAfter.legalBalls === 'number'
  )
}

function isCommentaryEvent(
  value: Record<string, unknown>,
): value is Record<string, unknown> & CommentaryEvent {
  return (
    typeof value.matchId === 'string' &&
    typeof value.ballSeq === 'number' &&
    typeof value.text === 'string'
  )
}

function isLeaderboardEvent(
  value: Record<string, unknown>,
): value is Record<string, unknown> & LeaderboardEvent {
  return (
    typeof value.matchId === 'string' &&
    typeof value.matchCycle === 'number' &&
    Array.isArray(value.leaderboard)
  )
}

function eventToBall(event: BallEvent): Ball {
  return {
    ballId: `live-${event.matchId}-${event.seq}`,
    matchId: event.matchId,
    matchCycle: event.matchCycle,
    seq: event.seq,
    innings: event.innings,
    over: event.over,
    ballNumber: event.ballNumber,
    runs: event.runs,
    extras: event.extras,
    extraType: event.extraType,
    batsman: event.batsman,
    bowler: event.bowler,
    scoreAfterDelivery: event.scoreAfter,
    isWicket: event.isWicket,
    isLegal: event.isLegal,
    commentary: event.commentary,
    commentaryStatus: 'pending',
    commentaryGeneratedAt: null,
    createdAt: new Date().toISOString(),
  }
}
