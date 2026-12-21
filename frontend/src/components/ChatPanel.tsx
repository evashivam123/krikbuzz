import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, LockKeyhole, MessageCircle, Send, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { api, ApiError } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import type { ChatMessage } from '../types'
import { Button, Card, EmptyState, Input, SectionHeading, Skeleton } from './ui'

const MAX_MESSAGE_LENGTH = 280

export function ChatPanel({ matchId }: { matchId: string }) {
  const user = useAuthStore((state) => state.user)
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [rateLimitUntil, setRateLimitUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const listRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const queryKey = ['chat', matchId]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.getChat(matchId, undefined, signal),
    refetchOnWindowFocus: true,
  })

  const mutation = useMutation({
    mutationFn: (body: string) => api.sendChat(matchId, body),
    onSuccess: ({ message }) => {
      queryClient.setQueryData<typeof query.data>(queryKey, (current) => {
        const messages = current?.messages ?? []
        if (messages.some((item) => item.id === message.id)) return current
        return { messages: [...messages, message], nextCursor: current?.nextCursor ?? null }
      })
      setText('')
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422) {
        toast.error('That message couldn’t be posted. Keep it respectful and try again.')
      } else if (error instanceof ApiError && error.status === 429) {
        const wait = error.retryAfterSeconds ?? 10
        setRateLimitUntil(Date.now() + wait * 1000)
        setNow(Date.now())
        toast.error(`You’re sending messages too quickly. Try again in ${wait} seconds.`)
      } else {
        toast.error(error instanceof Error ? error.message : 'Unable to send your message.')
      }
    },
  })

  const data = query.data
  useEffect(() => {
    if (rateLimitUntil <= now) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [now, rateLimitUntil])

  useEffect(() => {
    if (nearBottomRef.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [data?.messages.length])

  const loadOlder = async () => {
    if (!data?.nextCursor) return
    try {
      const older = await api.getChat(matchId, data.nextCursor)
      queryClient.setQueryData<typeof query.data>(queryKey, (current) => {
        if (!current) return older
        const known = new Set(current.messages.map((item) => item.id))
        return {
          ...current,
          messages: [
            ...older.messages.filter((item) => !known.has(item.id)),
            ...current.messages,
          ],
          nextCursor: older.nextCursor,
        }
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load older messages.')
    }
  }

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!user) {
      toast('Sign in to join the conversation.')
      return
    }
    const message = text.trim()
    if (!message) return
    if (Date.now() < rateLimitUntil) {
      toast.error(`Please wait ${Math.ceil((rateLimitUntil - Date.now()) / 1000)} seconds before sending again.`)
      return
    }
    mutation.mutate(message)
  }

  const isMissingBackend = query.error instanceof ApiError && query.error.status === 404

  return (
    <Card className="chat-card">
      <SectionHeading
        title="Fan chat"
        action={<span className="chat-online"><Users size={13} /> LIVE</span>}
      />
      <p className="panel-description">Share the moment with other fans.</p>

      {query.isLoading ? (
        <div className="chat-skeletons"><Skeleton /><Skeleton /><Skeleton /></div>
      ) : isMissingBackend ? (
        <div className="chat-unavailable">
          <EmptyState
            icon={<MessageCircle size={21} />}
            title="Chat isn’t connected yet"
            description="This backend doesn’t currently expose match chat endpoints."
          />
          {!user && <Link className="panel-action-link" to="/login">Log in to chat when it’s available →</Link>}
        </div>
      ) : query.isError ? (
        <div className="chat-unavailable">
          <EmptyState icon={<MessageCircle size={21} />} title="Chat unavailable" description={query.error.message} />
        </div>
      ) : (
        <>
          <div
            ref={listRef}
            className="chat-messages"
            onScroll={(event) => {
              const element = event.currentTarget
              nearBottomRef.current =
                element.scrollHeight - element.scrollTop - element.clientHeight < 72
            }}
            aria-live="polite"
          >
            {data?.nextCursor && (
              <button className="load-older" type="button" onClick={() => void loadOlder()}>
                <ArrowDown size={14} /> Load older
              </button>
            )}
            {data?.messages.length ? (
              data.messages.map((message) => <ChatBubble key={message.id} message={message} own={message.userId === user?.id} />)
            ) : (
              <EmptyState icon={<MessageCircle size={20} />} title="Start the conversation" description="Be the first to say hello." />
            )}
          </div>
          {!user ? (
            <div className="chat-guest">
              <LockKeyhole size={15} /> <span>Sign in to send a message.</span> <Link to="/login">Log in</Link>
            </div>
          ) : (
            <form className="chat-compose" onSubmit={send}>
              <Input
                aria-label="Chat message"
                value={text}
                onChange={(event) => setText(event.target.value.slice(0, MAX_MESSAGE_LENGTH))}
                placeholder="Say something nice…"
                maxLength={MAX_MESSAGE_LENGTH}
                disabled={mutation.isPending}
              />
              <span className="message-counter">{text.length}/{MAX_MESSAGE_LENGTH}</span>
              <Button
                type="submit"
                aria-label="Send message"
                className="chat-send"
                loading={mutation.isPending}
                disabled={!text.trim() || now < rateLimitUntil}
              >
                <Send size={16} />
              </Button>
            </form>
          )}
        </>
      )}
    </Card>
  )
}

function ChatBubble({ message, own }: { message: ChatMessage; own: boolean }) {
  return (
    <article className={own ? 'chat-message own' : 'chat-message'}>
      <span className="chat-avatar">{message.userName.slice(0, 1).toUpperCase()}</span>
      <div>
        <div className="chat-author">{message.userName}<time>{formatTime(message.createdAt)}</time></div>
        <p>{message.text}</p>
      </div>
    </article>
  )
}

function formatTime(date: string): string {
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime())
    ? ''
    : parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
