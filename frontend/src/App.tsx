import { Navigate, Route, Routes } from 'react-router-dom'
import { AppHeader } from './components/AppHeader'
import { AuthPage } from './pages/AuthPage'
import { MatchDetailPage } from './pages/MatchDetailPage'
import { MatchListPage } from './pages/MatchListPage'

export default function App() {
  return (
    <div className="app-shell">
      <AppHeader />
      <Routes>
        <Route path="/" element={<MatchListPage />} />
        <Route path="/matches/:matchId" element={<MatchDetailPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <footer className="site-footer">
        <span className="brand-mark small">K</span>
        <span>Krikbuzz Live</span>
        <span className="footer-note">Every ball. Every moment.</span>
      </footer>
    </div>
  )
}
