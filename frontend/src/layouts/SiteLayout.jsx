import { useEffect } from 'react'
import { useAuth, UserButton } from '@clerk/react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import Brand from '../components/Brand'

export default function SiteLayout() {
  const { isLoaded, isSignedIn } = useAuth()
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash])

  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header><div className="wrap nav-bar">
      <Brand />
      <nav aria-label="Explore" className="nav-links">
        <Link to="/#how-it-works">How It Works</Link><Link to="/#features">Features</Link>
      </nav>
      <nav aria-label="Account" className="nav-actions">
        {isLoaded && (isSignedIn ? <><Link to="/reports">Report history</Link><UserButton /></> : <>
          <Link to="/sign-in">Sign In</Link><Link to="/sign-up">Sign Up</Link>
        </>)}
        <Link className="button small" to="/get-started">Get Started</Link>
      </nav>
    </div></header>
    <Outlet />
    <footer><div className="wrap footer-row"><Brand /><span>Credit education &amp; guidance</span></div>
      <div className="wrap fine-print">CrediGuide helps you understand a credit report. It does not issue reports,
        give personal financial advice or promise a change in your score.</div>
    </footer>
  </>
}
