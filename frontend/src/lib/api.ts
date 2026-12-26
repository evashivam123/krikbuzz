import type {
  AuthResponse,
  Ball,
  ChatMessage,
  LeaderboardEntry,
  MatchDashboard,
  Prediction,
  PredictionBucket,
  PredictionListResponse,
} from '../types'
import { useAuthStore } from '../stores/authStore'

const API_URL = (import.meta.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  const token = useAuthStore.getState().token
  if (token) headers.set('authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('Unable to connect to Krikbuzz. Check that the backend is running.', 0)
  }

  if (response.status === 401 && token) {
    useAuthStore.getState().logout()
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const payload = (await response.json()) as { error?: string; message?: string }
      message = payload.error ?? payload.message ?? message
    } catch {
      // Some server errors have no JSON body.
    }
    const retryAfter = response.headers.get('retry-after')
    const retrySeconds =
      retryAfter && /^\d+$/.test(retryAfter)
        ? Number(retryAfter)
        : retryAfter
          ? Math.max(0, Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000))
          : null
    const seconds = retrySeconds !== null && Number.isFinite(retrySeconds) ? retrySeconds : null
    throw new ApiError(message, response.status, seconds)
  }

  return response.json() as Promise<T>
}

export const api = {
  signup: (input: { name: string; email: string; password: string }, signal?: AbortSignal) =>
    request<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
      signal,
    }),
  login: (input: { email: string; password: string }, signal?: AbortSignal) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
      signal,
    }),
  getMatches: (signal?: AbortSignal) =>
    request<{ matches: MatchDashboard[] }>('/api/matches', { signal }),
  getMatch: (matchId: string, signal?: AbortSignal) =>
    request<MatchDashboard>(`/api/matches/${encodeURIComponent(matchId)}`, { signal }),
  getBalls: (matchId: string, since: number, limit?: number, signal?: AbortSignal) => {
    const query = new URLSearchParams({ since: String(since) })
    if (limit !== undefined) query.set('limit', String(limit))
    return request<{ balls: Ball[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?${query}`,
      { signal },
    )
  },
  submitPrediction: (
    matchId: string,
    input: { innings: 1 | 2; over: number; bucket: PredictionBucket },
  ) =>
    request<{ prediction: Prediction }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getMyPredictions: (matchId: string, signal?: AbortSignal) =>
    request<PredictionListResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { signal },
    ),
  getLeaderboard: (matchId: string, signal?: AbortSignal) =>
    request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
      { signal },
    ),
  getChat: (matchId: string, before?: string, signal?: AbortSignal) => {
    const query = before ? `?before=${encodeURIComponent(before)}` : ''
    return request<{ messages: ChatMessage[]; nextCursor: string | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat${query}`,
      { signal },
    )
  },
  sendChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  askMatch: (matchId: string, question: string) =>
    request<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
}

export function getWebSocketUrl(matchId: string, since: number): string {
  const configured = import.meta.env.NEXT_PUBLIC_WS_URL
  const base = configured
    ? configured.replace(/\/$/, '')
    : API_URL.replace(/^http/, 'ws')
  return `${base}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`
}
