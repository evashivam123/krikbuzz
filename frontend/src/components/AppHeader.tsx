import { useEffect, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { LogOut, Moon, Sun } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { Button } from './ui'

function initialTheme(): boolean {
  const saved = localStorage.getItem('krikbuzz-theme')
  if (saved) return saved === 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function AppHeader() {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const navigate = useNavigate()
  const [darkMode, setDarkMode] = useState(initialTheme)
  const [profileOpen, setProfileOpen] = useState(false)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const toggleTheme = () => {
    const next = !darkMode
    setDarkMode(next)
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem('krikbuzz-theme', next ? 'dark' : 'light')
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand" aria-label="Krikbuzz Live home">
          <span className="brand-mark">K</span>
          <span className="brand-word">krik<span>buzz</span></span>
          <span className="brand-live">LIVE</span>
        </Link>
        <nav className="main-nav" aria-label="Main navigation">
          <NavLink to="/" end>Matches</NavLink>
          <Link to="/matches/demo">Live match</Link>
        </nav>
        <div className="topbar-actions">
          <button
            type="button"
            className="icon-button theme-toggle"
            aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
            onClick={toggleTheme}
          >
            {darkMode ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {user ? (
            <div className="profile-wrap">
              <button
                type="button"
                className="profile-button"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen((open) => !open)}
              >
                <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
                <span className="profile-name">{user.name}</span>
              </button>
              {profileOpen && (
                <div className="profile-menu">
                  <div className="profile-menu-user">
                    <strong>{user.name}</strong>
                    <span>{user.email}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      logout()
                      setProfileOpen(false)
                      navigate('/')
                    }}
                  >
                    <LogOut size={15} /> Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link className="header-login" to="/login">Log in</Link>
              <Button className="header-signup" onClick={() => navigate('/signup')}>
                Join free
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
