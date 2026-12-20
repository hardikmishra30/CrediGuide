import { Link } from 'react-router-dom'

export default function GettingStarted() {
  return <main id="main" className="wrap section guide">
    <p className="eyebrow">CrediGuide / Getting started</p>
    <h1>Prepare your credit report.</h1>
    <p className="lead">Choose a CrediGuide sample PDF, up to 5 MiB. The samples use made-up accounts so you can try the guide. Real credit reports are not supported yet.</p>
    <Link className="button" to="/upload">Choose a PDF</Link>
  </main>
}
