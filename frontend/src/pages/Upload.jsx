import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@clerk/react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import Icon from '../components/Icon'
import { validateReport } from './validateReport'
import { analyzeReport } from '../services/reportAnalysis'

export default function Upload() {
  const { getToken } = useAuth()
  const picker = useRef(null)
  const revision = useRef(0)
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const active = useRef(null)
  const { setResult } = useOutletContext()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [explain, setExplain] = useState(false)
  const [save, setSave] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    setResult(null)
    return () => {
      ++revision.current
      active.current?.abort()
    }
  }, [setResult])

  async function submit() {
    if (!selected || active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setError('')
    try {
      const analysis = await analyzeReport(selected, { save, explain }, controller.signal, getToken)
      if (!controller.signal.aborted) {
        if (!save) setResult(analysis)
        setSelected(null)
        navigate(save ? `/reports/${encodeURIComponent(analysis.report_id)}` : '/results')
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message)
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        setPending(false)
      }
    }
  }

  async function select(files) {
    if (!files.length || active.current) return
    const current = ++revision.current
    setSelected(null)
    setResult(null)
    setError('')
    if (files.length !== 1) {
      setError('Choose just one credit report at a time.')
      return
    }
    const file = files[0]
    const message = await validateReport(file)
    if (current !== revision.current) return
    if (message) setError(message)
    else setSelected(file)
  }

  function remove() {
    ++revision.current
    setSelected(null)
    active.current?.abort()
    active.current = null
    setPending(false)
    setResult(null)
    setError('')
    picker.current.focus()
  }

  return <main id="main" className="tinted">
    <div className="wrap section">
      <p className="eyebrow"><span className="dash" /> Report preparation</p>
      <h1>Select your credit report for analysis.</h1>
      <p className="lead">Choose a CrediGuide sample PDF, then select Continue. We read the file without keeping a copy.</p>
      <div className="upload-grid">
        <section className="upload-card" aria-labelledby="select-title">
          <h2 id="select-title">Choose your report</h2>
          <div className={`drop-zone${dragging ? ' over' : ''}`}
            onDragOver={event => { event.preventDefault(); setDragging(true) }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
            onDrop={event => {
              event.preventDefault()
              setDragging(false)
              select(Array.from(event.dataTransfer.files))
            }}>
            <strong>Drop your PDF here</strong>
            <span id="file-help">One PDF, up to 5 MiB</span>
            <label className="file-choice">
              Choose a PDF
              <input ref={picker} type="file" accept=".pdf,application/pdf" className="sr-only" disabled={pending}
                aria-describedby="file-help" onChange={event => {
                  select(Array.from(event.target.files))
                  event.target.value = ''
                }} />
            </label>
          </div>
          {error && <p className="upload-error" role="alert">{error}</p>}
          <div aria-live="polite">
            {selected && <div className="file-summary">
              <div><strong>{selected.name}</strong><p>{selected.size.toLocaleString()} bytes</p></div>
              <button type="button" className="text-link" disabled={pending} onClick={remove}>Remove</button>
            </div>}
            {pending && <p className="upload-note">Analysing your report…</p>}
          </div>
          <label className="mb-4 block"><input type="checkbox" checked={save} disabled={pending}
            onChange={event => setSave(event.target.checked)} /> Save this analysis to my report history.
            We keep the findings and basic report details, not the PDF.</label>
          {!save && <label className="mb-4 block"><input type="checkbox" checked={explain} disabled={pending}
            onChange={event => setExplain(event.target.checked)} /> Request Gemini explanations (optional).
            Gemini chooses from general credit tips. Your PDF and report findings are not sent to Gemini.</label>}
          <button type="button" className="button" disabled={!selected || pending}
            onClick={submit}>Continue <Icon name="arrow" size={16} /></button>
        </section>
        <aside className="upload-card upload-guide">
          <Icon name="shield" size={28} /><h2>Before you choose a file</h2>
          <h3>Permission matters</h3>
          <p>Credit reports contain sensitive financial details. Only select your own report or one you have explicit authorisation to use.</p>
          <h3>Which PDFs work?</h3>
          <p>You can use either CrediGuide sample format. We can't read real credit reports yet.</p>
        </aside>
      </div>
    </div>
  </main>
}
