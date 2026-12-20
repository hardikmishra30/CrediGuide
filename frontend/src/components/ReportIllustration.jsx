import Icon from './Icon'

export default function ReportIllustration() {
  return <figure className="illustration" aria-label="Illustrated field guide to reading a credit report">
    <div className="art-label">CG / FIELD NOTES</div>
    <div className="report-paper">
      <div className="report-meta"><span>REFERENCE SERIES</span><span>№ 01</span></div>
      <div className="report-title">Your credit<br />field guide<span>.</span></div>
      <div className="report-rule" />
      {['Credit limit used', 'Payment history', 'Account status'].map((label, i) =>
        <div className="report-line" key={label}><span>0{i + 1}</span>{label}<Icon name="check" size={14} /></div>
      )}
    </div>
    <figcaption>FIG. 01 <span>/</span> REPORT ANATOMY</figcaption>
  </figure>
}
