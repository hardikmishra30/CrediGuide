BEGIN;

ALTER TABLE public.credit_reports
    ALTER COLUMN storage_key DROP NOT NULL,
    ALTER COLUMN original_file_name DROP NOT NULL,
    DROP CONSTRAINT credit_reports_bureau_name_check,
    ADD CHECK (bureau_name IN ('CIBIL', 'Experian', 'Equifax', 'CRIF', 'synthetic_fixture'));

-- Older findings have no recorded position. Reads use their UUID as a stable fallback.
ALTER TABLE public.credit_findings
    ADD COLUMN position integer CHECK (position >= 0),
    ADD UNIQUE (analysis_run_id, position);

COMMIT;
