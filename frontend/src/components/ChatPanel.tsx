import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, CircleAlert, LockKeyhole, MessageCircle, Send, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { api, ApiError } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { useMatchStore } from '../stores/matchStore'
import type { ChatMessage, ConnectionStatus } from '../types'
import { Button, Card, EmptyState, Input, SectionHeading, Skeleton } from './ui'

const MAX_MESSAGE_LENGTH = 500

interface ChatPage {
  messages: ChatMessage[]
  nextCursor: string | null
}

export function ChatPanel({ matchId }: { matchId: string }) {
  const user = useAuthStore((state) => state.user)
  const connection = useMatchStore((state) => state.connection)
  const matchCycle = useMatchStore((state) => state.dashboard?.matchCycle ?? 1)
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [rateLimitUntil, setRateLimitUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasNewMessages, setHasNewMessages] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const loadingOlderRef = useRef(false)
  const pendingScrollAdjustmentRef = useRef<{
    scrollHeight: number
    scrollTop: number
    firstMessageId: string | null
  } | null>(null)
  const lastMessageIdRef = useRef<string | null>(null)
  const queryKey = ['chat', matchId, matchCycle]
  const query = useQuery<ChatPage>({
    queryKey,
    queryFn: async ({ signal }) => {
      const history = await api.getChat(matchId, undefined, signal)
      const current = queryClient.getQueryData<ChatPage>(queryKey)
      return mergeChatPages(current, history, current?.nextCursor ?? history.nextCursor)
    },
    refetchOnWindowFocus: true,
  })

  const mutation = useMutation({
    mutationFn: (body: string) => api.sendChat(matchId, body),
    onSuccess: ({ message }) => {
      queryClient.setQueryData<ChatPage>(queryKey, (current) =>
        mergeChatPages(current, { messages: [message], nextCursor: current?.nextCursor ?? null }),
      )
      setText('')
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        toast.error('Your session has expired. Sign in again to send a message.')
      } else if (error instanceof ApiError && error.status === 422) {
        toast.error('That message couldn’t be posted. Keep it respectful and try again.')
      } else if (error instanceof ApiError && error.status === 429) {
        const wait = Math.max(1, error.retryAfterSeconds ?? 10)
        setRateLimitUntil(Date.now() + wait * 1000)
        setNow(Date.now())
        toast.error(`You’re sending messages too quickly. Try again in ${wait} seconds.`)
      } else {
        toast.error('Unable to send your message. Please try again.')
      }
    },
  })

  const data = query.data
  const cooldownSeconds = Math.max(0, Math.ceil((rateLimitUntil - now) / 1000))

  useLayoutEffect(() => {
    const element = listRef.current
    if (!element) return

    const pendingAdjustment = pendingScrollAdjustmentRef.current
    const firstMessageId = data?.messages[0]?.id ?? null
    if (pendingAdjustment && firstMessageId !== pendingAdjustment.firstMessageId) {
      element.scrollTop =
        element.scrollHeight - pendingAdjustment.scrollHeight + pendingAdjustment.scrollTop
      pendingScrollAdjustmentRef.current = null
      nearBottomRef.current = false
    } else if (pendingAdjustment) {
      const latestId = data?.messages.at(-1)?.id ?? null
      if (lastMessageIdRef.current && latestId && latestId !== lastMessageIdRef.current) {
        setHasNewMessages(true)
      }
    } else if (nearBottomRef.current) {
      element.scrollTop = element.scrollHeight
      setHasNewMessages(false)
    } else {
      const latestId = data?.messages.at(-1)?.id ?? null
      if (lastMessageIdRef.current && latestId && latestId !== lastMessageIdRef.current) {
        setHasNewMessages(true)
      }
    }

    lastMessageIdRef.current = data?.messages.at(-1)?.id ?? null
  }, [data?.messages])

  useLayoutEffect(() => {
    if (rateLimitUntil <= now) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [now, rateLimitUntil])

  const loadOlder = async () => {
    const before = queryClient.getQueryData<ChatPage>(queryKey)?.nextCursor
    if (!before || loadingOlderRef.current) return

    loadingOlderRef.current = true
    setLoadingOlder(true)
    const element = listRef.current
    if (element) {
      pendingScrollAdjustmentRef.current = {
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
        firstMessageId: data?.messages[0]?.id ?? null,
      }
    }

    try {
      const older = await api.getChat(matchId, before)
      const knownIds = new Set(
        queryClient.getQueryData<ChatPage>(queryKey)?.messages.map((message) => message.id) ?? [],
      )
      if (!older.messages.some((message) => !knownIds.has(message.id))) {
        pendingScrollAdjustmentRef.current = null
      }
      queryClient.setQueryData<ChatPage>(queryKey, (current) =>
        mergeChatPages(current, older, older.nextCursor),
      )
    } catch {
      pendingScrollAdjustmentRef.current = null
      toast.error('Could not load older messages. Please try again.')
    } finally {
      loadingOlderRef.current = false
      setLoadingOlder(false)
    }
  }

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!user) {
      toast('Sign in to join the conversation.')
      return
    }
    const message = text.trim()
    if (!message || cooldownSeconds > 0) return
    mutation.mutate(message)
  }

  const isMissingBackend = query.error instanceof ApiError && query.error.status === 404

  return (
    <Card className="chat-card">
      <SectionHeading
        title="Fan chat"
        action={<ChatConnectionStatus status={connection} />}
      />
      <p className="panel-description">Share the moment with other fans.</p>

      {query.isLoading ? (
        <div className="chat-skeletons"><Skeleton /><Skeleton /><Skeleton /></div>
      ) : query.isError && !data ? (
        <div className="chat-unavailable">
          <EmptyState
            icon={<CircleAlert size={21} />}
            title={isMissingBackend ? 'Chat isn’t available' : 'Chat couldn’t load'}
            description={query.error.message}
          />
          <Button variant="secondary" onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          {query.isError && (
            <p className="chat-inline-error" role="status">Couldn’t refresh chat history.</p>
          )}
          <div className="chat-list-wrap">
            <div
              ref={listRef}
              className="chat-messages"
              onScroll={(event) => {
                const element = event.currentTarget
                nearBottomRef.current =
                  element.scrollHeight - element.scrollTop - element.clientHeight < 72
                if (nearBottomRef.current) setHasNewMessages(false)
                if (element.scrollTop < 28 && data?.nextCursor && !loadingOlderRef.current) {
                  void loadOlder()
                }
              }}
              aria-live="polite"
              aria-busy={loadingOlder}
            >
              {data?.nextCursor && (
                <button
                  className="load-older"
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                >
                  <ArrowDown size={14} />
                  {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
                </button>
              )}
              {data?.messages.length ? (
                data.messages.map((message) => (
                  <ChatBubble key={message.id} message={message} own={message.userId === user?.id} />
                ))
              ) : (
                <EmptyState
                  icon={<MessageCircle size={20} />}
                  title="Start the conversation"
                  description="Be the first to say hello."
                />
              )}
            </div>
            {hasNewMessages && (
              <button
                className="chat-new-messages"
                type="button"
                onClick={() => {
                  nearBottomRef.current = true
                  setHasNewMessages(false)
                  if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
                }}
              >
                <ArrowDown size={13} /> New messages
              </button>
            )}
          </div>
        </>
      )}
      {!user ? (
        <div className="chat-guest">
          <LockKeyhole size={15} />
          <span>Sign in to send a message.</span>
          <Link to="/login">Log in</Link>
        </div>
      ) : (
        <>
          <form className="chat-compose" onSubmit={send}>
            <Input
              aria-label="Chat message"
              value={text}
              onChange={(event) => setText(Array.from(event.target.value).slice(0, MAX_MESSAGE_LENGTH).join(''))}
              placeholder="Say something nice…"
              maxLength={MAX_MESSAGE_LENGTH * 2}
              disabled={mutation.isPending}
            />
            <span className="message-counter">{Array.from(text).length}/{MAX_MESSAGE_LENGTH}</span>
            <Button
              type="submit"
              aria-label="Send message"
              className="chat-send"
              loading={mutation.isPending}
              disabled={!text.trim() || cooldownSeconds > 0}
            >
              <Send size={16} />
            </Button>
          </form>
          {cooldownSeconds > 0 && (
            <p className="chat-cooldown" role="status">
              You can send another message in {cooldownSeconds}s.
            </p>
          )}
        </>
      )}
    </Card>
  )
}

function ChatBubble({ message, own }: { message: ChatMessage; own: boolean }) {
  return (
    <article className={own ? 'chat-message own' : 'chat-message'}>
      <span className="chat-avatar" aria-hidden="true">{initials(message.userName)}</span>
      <div className="chat-message-content">
        <div className="chat-author">
          <strong>{message.userName}</strong>
          <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
        </div>
        <p>{message.text}</p>
      </div>
    </article>
  )
}

function ChatConnectionStatus({ status }: { status: ConnectionStatus }) {
  const label = status === 'connected'
    ? 'LIVE'
    : status === 'reconnecting'
      ? 'RECONNECTING'
      : 'OFFLINE'
  return (
    <span className={`chat-connection ${status}`} role="status">
      <i /> <Users size={13} /> {label}
    </span>
  )
}

function mergeChatPages(
  current: ChatPage | undefined,
  incoming: ChatPage,
  nextCursor: string | null = current?.nextCursor ?? incoming.nextCursor,
): ChatPage {
  const messages = new Map<string, ChatMessage>()
  for (const message of current?.messages ?? []) messages.set(message.id, message)
  for (const message of incoming.messages) messages.set(message.id, message)
  return {
    messages: [...messages.values()].sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    ),
    nextCursor,
  }
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('') || '?'
}

function formatTime(date: string): string {
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime())
    ? ''
    : parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
