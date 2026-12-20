BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE TABLE public.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    clerk_user_id text NOT NULL UNIQUE,
    full_name text,
    email text,
    account_status text NOT NULL DEFAULT 'active'
        CHECK (account_status IN ('active', 'suspended', 'deactivated')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.credit_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users (id),
    bureau_name text NOT NULL CHECK (bureau_name IN ('CIBIL', 'Experian', 'Equifax', 'CRIF')),
    original_file_name text NOT NULL,
    storage_key text NOT NULL UNIQUE,
    file_size bigint NOT NULL CHECK (file_size >= 0),
    mime_type text NOT NULL,
    report_score smallint CHECK (report_score >= 0),
    report_date date,
    processing_status text NOT NULL DEFAULT 'uploaded'
        CHECK (processing_status IN ('uploaded', 'processing', 'processed', 'failed')),
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.credit_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_report_id uuid NOT NULL REFERENCES public.credit_reports (id),
    lender_name text NOT NULL,
    account_type text NOT NULL,
    masked_account_number text,
    account_status text NOT NULL
        CHECK (account_status IN ('open', 'closed', 'delinquent', 'settled', 'written_off', 'unknown')),
    opened_at date,
    closed_at date CHECK (closed_at >= opened_at),
    credit_limit numeric(18,2) CHECK (credit_limit >= 0 AND credit_limit <> 'NaN'),
    current_balance numeric(18,2) CHECK (current_balance >= 0 AND current_balance <> 'NaN'),
    overdue_amount numeric(18,2) CHECK (overdue_amount >= 0 AND overdue_amount <> 'NaN'),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payment_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_account_id uuid NOT NULL REFERENCES public.credit_accounts (id),
    payment_period date NOT NULL CHECK (extract(day FROM payment_period) = 1),
    due_amount numeric(18,2) CHECK (due_amount >= 0 AND due_amount <> 'NaN'),
    paid_amount numeric(18,2) CHECK (paid_amount >= 0 AND paid_amount <> 'NaN'),
    days_past_due integer CHECK (days_past_due >= 0),
    payment_status text NOT NULL
        CHECK (payment_status IN ('on_time', 'late', 'partial', 'missed', 'unknown')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (credit_account_id, payment_period)
);

CREATE TABLE public.analysis_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_report_id uuid NOT NULL REFERENCES public.credit_reports (id),
    ruleset_version text NOT NULL,
    analysis_status text NOT NULL DEFAULT 'queued'
        CHECK (analysis_status IN ('queued', 'running', 'completed', 'failed')),
    started_at timestamptz,
    completed_at timestamptz CHECK (completed_at IS NULL OR
        (started_at IS NOT NULL AND completed_at >= started_at)),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.credit_findings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id uuid NOT NULL REFERENCES public.analysis_runs (id),
    finding_code text NOT NULL,
    category text NOT NULL,
    severity text NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
    title text NOT NULL,
    description text NOT NULL,
    evidence jsonb,
    recommendation text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (analysis_run_id, id)
);

CREATE TABLE public.improvement_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id uuid NOT NULL UNIQUE REFERENCES public.analysis_runs (id),
    plan_status text NOT NULL DEFAULT 'active'
        CHECK (plan_status IN ('draft', 'active', 'completed', 'archived')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, analysis_run_id)
);

CREATE TABLE public.improvement_tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    improvement_plan_id uuid NOT NULL,
    -- Shared by both references so a task cannot link another report's finding.
    analysis_run_id uuid NOT NULL,
    finding_id uuid,
    title text NOT NULL,
    description text,
    priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high')),
    task_status text NOT NULL DEFAULT 'pending'
        CHECK (task_status IN ('pending', 'in_progress', 'completed', 'cancelled')),
    due_date date,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((task_status = 'completed') = (completed_at IS NOT NULL)),
    FOREIGN KEY (improvement_plan_id, analysis_run_id)
        REFERENCES public.improvement_plans (id, analysis_run_id),
    FOREIGN KEY (analysis_run_id, finding_id) REFERENCES public.credit_findings (analysis_run_id, id)
);

CREATE TABLE public.user_consents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users (id),
    consent_type text NOT NULL,
    consent_version text NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    withdrawn_at timestamptz CHECK (withdrawn_at >= granted_at)
);

CREATE INDEX credit_reports_user_uploaded_idx ON public.credit_reports (user_id, uploaded_at DESC);
CREATE INDEX credit_accounts_report_idx ON public.credit_accounts (credit_report_id);
CREATE INDEX analysis_runs_report_created_idx ON public.analysis_runs (credit_report_id, created_at DESC);
CREATE INDEX improvement_tasks_plan_status_idx ON public.improvement_tasks (improvement_plan_id, task_status);
CREATE INDEX improvement_tasks_finding_idx ON public.improvement_tasks (finding_id) WHERE finding_id IS NOT NULL;
CREATE INDEX user_consents_history_idx ON public.user_consents (user_id, consent_type, granted_at DESC);
CREATE UNIQUE INDEX user_consents_active_version_idx ON public.user_consents (user_id, consent_type, consent_version)
    WHERE withdrawn_at IS NULL;

CREATE FUNCTION public.crediguide_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := statement_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.crediguide_set_updated_at();
CREATE TRIGGER improvement_plans_updated_at BEFORE UPDATE ON public.improvement_plans
    FOR EACH ROW EXECUTE FUNCTION public.crediguide_set_updated_at();
CREATE TRIGGER improvement_tasks_updated_at BEFORE UPDATE ON public.improvement_tasks
    FOR EACH ROW EXECUTE FUNCTION public.crediguide_set_updated_at();

COMMIT;
