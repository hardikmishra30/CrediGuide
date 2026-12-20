import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { ClerkProvider, SignIn, SignUp } from '@clerk/react'
import Home from './pages/Home.jsx'
import Upload from './pages/Upload.jsx'
import Results from './pages/Results.jsx'
import SavedReports from './pages/SavedReports.jsx'
import { AnalysisSessionGuard } from './layouts/AnalysisLayout.jsx'
import GettingStarted from './pages/GettingStarted.jsx'
import SiteLayout from './layouts/SiteLayout.jsx'
import './index.css'

function ClerkRoutes() {
  const navigate = useNavigate()
  return (
    <ClerkProvider publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY}
      routerPush={to => navigate(to)} routerReplace={to => navigate(to, { replace: true })}
      signInUrl="/sign-in" signUpUrl="/sign-up" signInFallbackRedirectUrl="/upload"
      signUpFallbackRedirectUrl="/upload" afterSignOutUrl="/">
      <Routes>
        <Route element={<SiteLayout />}>
          <Route path="/" element={<Home />} />
          <Route element={<AnalysisSessionGuard />}>
            <Route path="/upload" element={<Upload />} />
            <Route path="/results" element={<Results />} />
            <Route path="/reports" element={<SavedReports />} />
            <Route path="/reports/:reportId" element={<SavedReports />} />
          </Route>
          <Route path="/get-started" element={<GettingStarted />} />
          <Route path="/sign-in/*" element={<main id="main" className="auth-page">
            <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" />
          </main>} />
          <Route path="/sign-up/*" element={<main id="main" className="auth-page">
            <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
          </main>} />
        </Route>
      </Routes>
    </ClerkProvider>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ClerkRoutes />
    </BrowserRouter>
  </StrictMode>,
)
