import { getPool } from '../config/db.js'

export async function saveReport(owner, analysis, fileSize, startedAt) {
  const client = await getPool().connect()
  let discard = false
  try {
    await client.query('BEGIN')
    // Recheck after analysis; a suspension must not race the ownership write.
    const active = await client.query(
      "SELECT id FROM public.users WHERE id = $1 AND account_status = 'active' FOR SHARE", [owner])
    if (!active.rowCount) {
      await client.query('ROLLBACK')
      return null
    }
    const report = await client.query(`
      INSERT INTO public.credit_reports (user_id, bureau_name, report_date, file_size, mime_type, processing_status)
      VALUES ($1, $2, $3, $4, 'application/pdf', 'processed') RETURNING id`,
    [owner, analysis.source, analysis.report_date, fileSize])
    const reportId = report.rows[0].id
    const run = await client.query(`
      INSERT INTO public.analysis_runs (credit_report_id, ruleset_version, analysis_status, started_at, completed_at)
      VALUES ($1, $2, 'completed', $3, GREATEST(now(), $3::timestamptz)) RETURNING id`,
    [reportId, analysis.ruleset_version, startedAt])
    for (const [position, f] of analysis.findings.entries()) {
      await client.query(`
        INSERT INTO public.credit_findings (analysis_run_id, position, finding_code, category, severity,
          title, description, recommendation, evidence)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [run.rows[0].id, position, f.finding_code, f.category, f.severity, f.title, f.description, f.recommendation, f.evidence])
    }
    await client.query('COMMIT')
    return reportId
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { discard = true }
    throw error
  } finally {
    client.release(discard)
  }
}

const summary = `r.id AS report_id, r.bureau_name AS source, r.report_date::text AS report_date, r.uploaded_at`

export async function listReports(owner) {
  const result = await getPool().query(`
    SELECT ${summary} FROM public.credit_reports r
    WHERE r.user_id = $1 AND r.processing_status = 'processed'
      AND EXISTS (SELECT 1 FROM public.analysis_runs a WHERE a.credit_report_id = r.id AND a.analysis_status = 'completed')
    ORDER BY r.uploaded_at DESC, r.id DESC LIMIT 50`, [owner])
  return result.rows
}

export async function readReport(owner, reportId) {
  const result = await getPool().query(`
    SELECT ${summary}, run.ruleset_version,
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'finding_code', f.finding_code, 'category', f.category, 'severity', f.severity,
        'title', f.title, 'description', f.description, 'recommendation', f.recommendation,
        'evidence', f.evidence) ORDER BY f.position NULLS LAST, f.id)
        FROM public.credit_findings f WHERE f.analysis_run_id = run.id), '[]'::jsonb) AS findings
    FROM public.credit_reports r
    JOIN LATERAL (SELECT a.id, a.ruleset_version FROM public.analysis_runs a
      WHERE a.credit_report_id = r.id AND a.analysis_status = 'completed'
      ORDER BY a.created_at DESC, a.id DESC LIMIT 1) run ON true
    WHERE r.user_id = $1 AND r.id = $2 AND r.processing_status = 'processed'`, [owner, reportId])
  return result.rows[0]
}
