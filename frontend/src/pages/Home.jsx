import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import ReportIllustration from '../components/ReportIllustration'

const steps = [
  ['Choose a sample report', 'Try a CrediGuide sample PDF. Real credit reports are not supported yet.'],
  ['See what the report says', 'Find your accounts, how much you owe and whether payments were on time.'],
  ['Know what to do next', 'Start with the roadmap. It shows what to check first and what to look for on your statement.'],
]
const features = [
  ['chart', 'How much of your limit you used', 'Your credit limit is the most your lender lets you borrow. Compare it with the amount you owe.'],
  ['calendar', 'When you paid', 'See which months the report marks as on time or late.'],
  ['wallet', 'Money you still owe', 'Your balance is the total you owe. Only money still due after its deadline is overdue.'],
  ['search', 'Who checked your credit', 'Lenders may check your report when you apply for a loan or card. Match the checks to applications you remember.'],
  ['accounts', 'Open and closed accounts', 'See how each account is listed and what to ask your lender if something looks wrong.'],
]

export default function Home() {
  return <main id="main">
    <section className="hero"><div className="wrap hero-grid">
      <div>
        <p className="eyebrow"><span className="dash" /> Personal credit guide</p>
        <h1>Understand Your Credit. <span>Take Control of Your Financial Health.</span></h1>
        <p className="lead">Turn the information in your credit report into plain-language findings and practical next steps, one account at a time.</p>
        <div className="hero-actions">
          <Link className="button" to="/upload">Analyse My Credit Report <Icon name="arrow" size={17} /></Link>
          <Link className="text-link" to="/#new-to-credit">I’m new to credit <span aria-hidden="true">↘</span></Link>
        </div>
      </div>
      <ReportIllustration />
    </div></section>
    <section id="how-it-works" className="wrap section">
      <p className="eyebrow">01 / How it works</p><h2>From report to next steps.</h2>
      <div className="steps">{steps.map(([title, text], i) =>
        <article key={title}><div className="step-number">0{i + 1}</div><h3>{title}</h3><p>{text}</p></article>
      )}</div>
    </section>
    <section id="features" className="tinted"><div className="wrap section">
      <p className="eyebrow">02 / Features</p><h2>Five things your report can tell you.</h2>
      <p className="section-intro">Findings depend on what is actually reported. Missing information stays unknown.</p>
      <div className="features">{features.map(([icon, title, text]) =>
        <article key={icon}><span className="icon-box"><Icon name={icon} /></span><h3>{title}</h3><p>{text}</p></article>
      )}</div>
    </div></section>
    <div className="wrap section resources">
      <section className="privacy"><Icon name="shield" size={30} /><p className="eyebrow">03 / Privacy &amp; security</p>
        <h2>Keep your report private.</h2><p>A report can contain addresses and account details. Selected PDFs are sent only when you continue and are processed in memory. Keep your copy private when checking an entry with your lender.</p>
      </section>
      <section id="new-to-credit"><Icon name="book" size={30} /><p className="eyebrow">04 / New to credit</p>
        <h2>No report yet?</h2><p>A credit bureau is a company that keeps credit records. You can ask if it has a report in your name. Having no payment history does not mean you missed payments.</p>
        <Link className="text-link" to="/#features">Explore the basics <Icon name="arrow" size={16} /></Link>
      </section>
    </div>
  </main>
}
