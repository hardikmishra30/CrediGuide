import { useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '@clerk/react'

export function AnalysisSessionGuard() {
  const { isLoaded, isSignedIn, userId, sessionId } = useAuth()
  if (!isLoaded) return <main id="main" className="wrap section" role="status">Loading…</main>
  if (!isSignedIn || !userId || !sessionId) return <Navigate to="/sign-in" replace />
  return <AnalysisLayout key={`${userId}:${sessionId}`} />
}

export default function AnalysisLayout() {
  const [result, setResult] = useState(null)
  return <Outlet context={{ result, setResult }} />
}
