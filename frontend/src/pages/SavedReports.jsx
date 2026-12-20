import { useEffect, useEffectEvent, useState } from 'react'
import { useAuth } from '@clerk/react'
import { Link, useParams } from 'react-router-dom'
import { loadSavedReports } from '../services/reportAnalysis'
import { ReportResults, reportDateLabel, reportSource } from './Results'

export default function SavedReports() {
  const { reportId } = useParams()
  return <SavedReportView key={reportId ?? ''} reportId={reportId} />
}

function SavedReportView({ reportId }) {
  const { getToken } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useEffectEvent(signal => loadSavedReports(reportId, getToken, signal))
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result)
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [reportId])

  if (data && reportId) return <ReportResults result={data} />
  return <main id="main" className="tinted results">
    <div className="wrap section">
      <h1>{reportId ? 'Saved report' : 'Report history'}</h1>
      {error ? <p role="alert" className="lead">{error}</p>
        : !data ? <p role="status" className="lead">{reportId ? 'Loading your saved report…' : 'Loading your report history…'}</p>
        : data.reports.length === 0 ? <p className="lead">No saved reports yet. Choose “Save this analysis” when uploading a PDF to keep its findings here.</p>
        : <><p className="lead">Choose a saved report to see its roadmap. The newest report is first.</p>
          <ul className="findings-grid">{data.reports.map(report => <li className="finding-card" key={report.report_id}>
            <Link className="text-link" to={`/reports/${encodeURIComponent(report.report_id)}`}>{reportSource(report.source)}</Link>
            <p>{reportDateLabel(report.report_date)}</p>
            <p>Saved {new Date(report.uploaded_at).toLocaleString()}</p>
          </li>)}</ul></>}
      <div className="results-toolbar"><Link className="button" to="/upload">Analyse a report</Link>
        {reportId && <Link className="text-link" to="/reports">Report history</Link>}</div>
    </div>
  </main>
}
