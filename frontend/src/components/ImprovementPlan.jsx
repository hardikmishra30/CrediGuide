import { buildChecklist, buildImprovementPlan } from '../pages/improvementPlan'
import { priorityLabel } from '../pages/findingLanguage'

export default function ImprovementPlan({ findings }) {
  const plan = buildImprovementPlan(findings)
  const { high, other, verification } = plan
  const priorities = [...high, ...other]
  const checklist = buildChecklist(plan)
  const stepNumbers = new Map(checklist.map((task, index) => [task.title, index + 1]))

  function actionCards(actions) {
    return <ul className="findings-grid">{actions.map(action => {
      const number = stepNumbers.get(action.task)
      return <li key={`${number}:${action.step}`} className="plan-action">
        <h4>{action.title}</h4>
        {action.severity && <span className="severity" data-level={action.severity}>{priorityLabel(action.severity)}</span>}
        <dl>
          <dt>What we found</dt><dd>{[...action.reasons].join(' ')}</dd>
          {action.why && <><dt>Why this matters</dt><dd>{action.why}</dd></>}
          <dt>What you can do</dt><dd>{action.step}</dd>
        </dl>
        <a className="plan-step-link" href={`#roadmap-step-${number}`}>See next step {number}</a>
      </li>
    })}</ul>
  }

  return <section className="improvement-plan" aria-labelledby="plan-heading">
    <div className="roadmap-header">
      <h2 id="plan-heading">Your Credit Improvement Roadmap</h2>
      <p>Start with what the report shows, check what’s uncertain, then follow the steps that apply to you.</p>
      <ul className="roadmap-counts">
        <li><strong>{priorities.length}</strong> improvement priorities</li>
        <li><strong>{verification.length}</strong> to check</li>
        <li><strong>{checklist.length}</strong> next steps</li>
      </ul>
    </div>
    <div className="roadmap-body">
      <section className="plan-group">
        <h3>Improvement priorities</h3>
        {!priorities.length && <p>The details provided don't point to a specific change to make.</p>}
        {high.length > 0 && <><p className="plan-tier">High-priority actions</p>{actionCards(high)}</>}
        {other.length > 0 && <><p className="plan-tier">Other improvement actions</p>{actionCards(other)}</>}
      </section>
      <section className="plan-group">
        <h3>Needs checking</h3>
        {verification.length ? <>
          <p>These details need a closer look. A missing detail does not mean you paid late.</p>
          {actionCards(verification)}
        </> : <p>There are no other details to check here.</p>}
      </section>
      <section className="plan-group">
        <h3>Recommended next steps</h3>
        {checklist.length ? <ol className="plan-checklist">{checklist.map((task, index) =>
          <li key={task.title} id={`roadmap-step-${index + 1}`}>
            <label><input type="checkbox" aria-describedby={`step-details-${index}`} /> <strong>{task.title}</strong></label>
            <ul id={`step-details-${index}`}>{Array.from(task.details, ([key, detail]) =>
              <li key={key}>{detail.label}{detail.accounts.size > 0 &&
                <> · {detail.accounts.size === 1 ? 'Account' : 'Accounts'} {[...detail.accounts].sort((a, b) => a - b).join(', ')}</>}: {detail.instruction}</li>
            )}</ul>
          </li>)}</ol> : <p>No checklist items for this report.</p>}
      </section>
    </div>
  </section>
}
