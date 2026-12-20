import { Link, useOutletContext } from 'react-router-dom'
import ImprovementPlan from '../components/ImprovementPlan'
import { displayFinding, priorityLabel } from './findingLanguage'

const severities = ['critical', 'high', 'medium', 'low']
const missing = 'Not reported'

export default function Results() {
  const { result } = useOutletContext()
  return <ReportResults result={result} />
}

export function reportSource(source) {
  return source === 'synthetic_fixture' ? 'CrediGuide sample report' : source
}

export function reportDateLabel(date) {
  return date?.trim() ? `Report date: ${date}` : 'Report date not provided'
}

export function ReportResults({ result }) {
  const findings = (result?.findings ?? []).map(displayFinding)
  const categories = new Set()
  const counts = Object.fromEntries(severities.map(level => [level, 0]))
  findings.forEach(finding => {
    categories.add(finding.category)
    if (Object.hasOwn(counts, finding.severity)) counts[finding.severity]++
  })

  return <main id="main" className="tinted results">
    <div className="wrap section">
      <p className="eyebrow"><span className="dash" /> Report review</p>
      <h1>Your Credit Report Analysis</h1>
      {!result ? <>
        <p className="lead">No report is open. Choose a PDF to start, or open a saved report from your history.</p>
        <Link className="button" to="/upload">Choose a report</Link>
      </> : <>
        {result.report_id && <p className="lead">{reportSource(result.source)} · {reportDateLabel(result.report_date)}
          {result.uploaded_at && <> · Saved {new Date(result.uploaded_at).toLocaleDateString()}</>}</p>}
        <div className="results-toolbar">
          <p>Report check version used: {result.ruleset_version ?? missing}</p>
          <Link to="/upload" className="text-link">Analyse another report →</Link>
        </div>
        <section className="results-summary" aria-labelledby="summary-heading">
          <h2 id="summary-heading">Findings at a glance</h2>
          {findings.length === 0 ? <p>We found nothing to list from the details provided.</p> : <>
            <p>{findings.length} {findings.length === 1 ? 'finding' : 'findings'} across {categories.size} {categories.size === 1 ? 'category' : 'categories'}.</p>
            <dl className="severity-counts">{severities.map(level =>
              <div key={level}><dt>{priorityLabel(level)}</dt><dd>{counts[level]}</dd></div>
            )}</dl>
          </>}
        </section>
        <ImprovementPlan findings={findings} />
      </>}
    </div>
  </main>
}
