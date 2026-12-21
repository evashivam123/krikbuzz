import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { api, ApiError } from '../lib/api'
import { useAuthStore } from '../stores/authStore'
import { Button, Input } from '../components/ui'

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const setAuth = useAuthStore((state) => state.setAuth)
  const navigate = useNavigate()

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (signup && !name.trim()) {
      toast.error('Enter your name to continue.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error('Enter a valid email address.')
      return
    }
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) {
      toast.error('Password must be 8–72 bytes.')
      return
    }

    setSubmitting(true)
    try {
      const result = signup
        ? await api.signup({ name: name.trim(), email: email.trim(), password })
        : await api.login({ email: email.trim(), password })
      setAuth(result.token, result.user)
      toast.success(signup ? 'Your account is ready.' : `Welcome back, ${result.user.name}.`)
      navigate('/matches/demo')
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Unable to authenticate right now.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page page-container">
      <Link to="/" className="back-link"><ArrowLeft size={16} /> Back to live scores</Link>
      <div className="auth-card card">
        <div className="auth-side">
          <div className="auth-badge"><ShieldCheck size={16} /> Your matchday, together</div>
          <h1>{signup ? 'Join the\nKrikbuzz crowd.' : 'Good to see\nyou again.'}</h1>
          <p>Follow every over, make your call, and stay close to the game.</p>
          <div className="auth-score">
            <span className="live-dot" /> LIVE NOW
            <strong>Harbor Hawks <b>vs</b> Desert Foxes</strong>
            <small>Follow the demo match while you’re here</small>
          </div>
        </div>
        <div className="auth-form-wrap">
          <span className="eyebrow">{signup ? 'CREATE ACCOUNT' : 'WELCOME BACK'}</span>
          <h2>{signup ? 'Create your account' : 'Log in to Krikbuzz'}</h2>
          <p className="form-subtitle">
            {signup ? 'It takes less than a minute.' : 'Pick up right where the match is.'}
          </p>
          <form onSubmit={submit} className="auth-form">
            {signup && (
              <label className="field-label">
                Name
                <Input
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  maxLength={100}
                  required
                />
              </label>
            )}
            <label className="field-label">
              Email
              <Input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            <label className="field-label">
              Password
              <span className="password-field">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((show) => !show)}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </label>
            <Button type="submit" className="auth-submit" loading={submitting}>
              {signup ? 'Create account' : 'Log in'} <ArrowRight size={17} />
            </Button>
          </form>
          <p className="auth-switch">
            {signup ? 'Already in the crowd?' : 'New to Krikbuzz?'}{' '}
            <Link to={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Create an account'}</Link>
          </p>
        </div>
      </div>
      <p className="auth-privacy">Your account is protected. We never display your password.</p>
    </main>
  )
}
