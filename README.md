# CrediGuide

CrediGuide is a working local MVP that turns a credit report into a plain-English **Credit Improvement Roadmap**. It helps a reader answer three questions: what did the report show, why does it matter, and what can I do next? For example, a balance is money still owed; it is not evidence of a late payment. If the report does not say how much is overdue, CrediGuide leaves that amount unknown.

**Supported input:** the tested CrediGuide synthetic PDF layouts, not genuine TransUnion CIBIL, Experian, Equifax, or CRIF High Mark reports. CrediGuide does not calculate or predict an official credit score or promise that an action will raise one.

## What you can do

- **Sign in with Clerk** to upload a sample PDF and access your report history.
- **Analyse a report without saving it.** The parser reads text from the PDF, validates the supported layout, and extracts the available account, payment, and enquiry records. The nine-page sample contains nine accounts, 324 monthly history entries, and 12 credit enquiries.
- **Follow the roadmap.** Deterministic rules check payment history, balances, use of credit limits, account status, and recent lender checks. The roadmap separates improvement priorities from details that need checking and groups related actions into a checklist.
- **Save and reopen a result.** Select **Save this analysis** on the upload page before continuing. Your history shows only your saved reports. Reopening uses the stored findings and the version of the rules used for that run, rather than analysing the PDF again.
- **Optionally request Gemini-assisted wording** for temporary analysis. The API can return additional reviewed explanations. The current Results page displays the deterministic roadmap, not a separate Gemini explanation panel.

## Architecture and request flow

| Directory | Technology and responsibility |
| --- | --- |
| `frontend/` | React, Vite, Tailwind CSS, React Router, and Clerk. `src/pages/` contains upload, results, and history; `src/components/` renders the roadmap. |
| `backend/` | Node.js and Express. `src/routes/` handles authenticated HTTP requests; `src/services/` forwards PDFs to FastAPI and reads or writes PostgreSQL records. |
| `ai-service/` | Python and FastAPI. `app/parsers/` uses pypdf to extract supported layouts into Pydantic models; `app/analysis/` evaluates deterministic rules; `app/services/` handles optional Gemini wording. |
| `database/migrations/` | Ordered PostgreSQL schema migrations for local users, reports, analysis runs, and findings. |

1. The browser checks the file and sends one PDF with a Clerk session token to Express. Express verifies the session and the active local user, checks the upload, and forwards it to the local FastAPI service.
2. **Temporary:** `POST /api/reports/analyze-pdf` → `POST /api/v1/analyze-pdf`. FastAPI parses the document in memory and returns the findings. React holds the temporary result for the current review; this path does not create a saved report.
3. **Saved:** `POST /api/reports` → `POST /api/v1/analyze-pdf/for-save`. Express writes the report metadata, analysis run, and ordered findings in one transaction. `GET /api/reports` and `GET /api/reports/:reportId` return the signed-in owner's history and detail respectively.

## Local setup

The examples below use **Windows PowerShell**, starting at the repository root. The local MVP has run with Node.js 24, Python 3.13, and PostgreSQL 18; these are reference versions, not a tested minimum-version matrix. Install npm, Python with `venv`, and the PostgreSQL server and command-line tools. You also need a Clerk development application and a supported sample PDF to try the signed-in upload flow. A Gemini key is **not** required.

### 1. Install dependencies

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix backend ci
python -m venv ai-service/.venv
.\ai-service\.venv\Scripts\python.exe -m pip install -r ai-service/requirements.txt
```

### 2. Configure the local services

Create `frontend/.env` and, for optional Gemini configuration, `ai-service/.env`. For Express, copy [`backend/.env.example`](backend/.env.example) to `backend/.env` **if you do not already have one**. Use keys from the same Clerk development application on both sides.

| File | Variables |
| --- | --- |
| `frontend/.env` | `VITE_CLERK_PUBLISHABLE_KEY` (required); `VITE_API_BASE_URL` (defaults to `http://127.0.0.1:3000`). Only public values belong in `VITE_` variables. |
| `backend/.env` | `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`; `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`. Set these database values to the development database created below. |
| `backend/.env` | `PORT` (default `3000`), `FRONTEND_ORIGIN` (default `http://127.0.0.1:5173`), `AI_SERVICE_BASE_URL` (default `http://127.0.0.1:8000`; loopback origins only). |
| `ai-service/.env` | Optional: `GEMINI_API_KEY` and `GEMINI_MODEL` must both be set to enable provider calls. Use a model available to your API account. |

Use the **same browser origin** for Vite, `FRONTEND_ORIGIN`, and your Clerk development setup. `localhost` and `127.0.0.1` are different origins. Keep real `.env` files out of Git.

### 3. Create and migrate PostgreSQL

For a **fresh local installation**, the following matches the database and role names in the backend example. Substitute your local PostgreSQL administrator for `postgres` if needed. `-P` prompts for the new role's password; put that password in `backend/.env`, not in source control.

```powershell
createuser -h 127.0.0.1 -U postgres -P crediguide_app
createdb -h 127.0.0.1 -U postgres -O crediguide_app crediguide
psql -h 127.0.0.1 -U crediguide_app -d crediguide -v ON_ERROR_STOP=1 -f database/migrations/001_initial_schema.sql
psql -h 127.0.0.1 -U crediguide_app -d crediguide -v ON_ERROR_STOP=1 -f database/migrations/002_saved_reports.sql
```

Apply `001` before `002` and stop if either fails. These are not reset scripts: for an existing installation, check what has already been applied rather than rerunning migrations or recreating the database.

### 4. Start the application

Run each block in a **separate terminal** from the repository root:

```powershell
# FastAPI
cd ai-service
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```powershell
# Express
npm.cmd --prefix backend run dev
```

```powershell
# Vite
npm.cmd --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open **http://127.0.0.1:5173**. To check individual services, use FastAPI's `/health` on port 8000 and Express's `/api/health` and `/api/health/db` on port 3000. The FastAPI command above does not auto-reload: restart it after changing parser or analysis code.

## Tests and frontend build

Run each block from a fresh terminal at the repository root:

```powershell
cd frontend
node --test
npm.cmd run build
```

```powershell
cd backend
npm.cmd test
```

```powershell
cd ai-service
.\.venv\Scripts\python.exe -m unittest discover -s tests
```

### Enabling the integration tests

The default suites include generated synthetic inputs and mocked external services. **Check the skip count:** running the default commands alone does not establish that the external PDF or real PostgreSQL was exercised.

| Integration check | Additional setup before running the suite |
| --- | --- |
| Nine-page PDF extraction and analysis | In the AI-service test shell, set `CREDIGUIDE_SYNTHETIC_V2_PDF` to the absolute path of the reviewed nine-page synthetic PDF. The expected model is in [`synthetic_v2_expected.py`](ai-service/tests/fixtures/synthetic_v2_expected.py); the PDF itself is not bundled. |
| Express → FastAPI | Start the local FastAPI service. In the backend test shell, explicitly set both `CREDIGUIDE_SYNTHETIC_V2_PDF` and `AI_SERVICE_BASE_URL`. This test uses the real parser with test authentication and a simulated persistence layer. |
| Concurrent user provisioning in PostgreSQL | Create a **separate disposable** database named exactly `crediguide_test`. Apply the same two migrations in order, targeting **only that test database**. Supply a test login that can read, insert, and delete its synthetic row in `public.users`. The test uses two actual connections and checks that concurrent first requests resolve to one stored UUID. |

Set integration variables in the shell **before** launching the tests. For example, `$env:AI_SERVICE_BASE_URL = 'http://127.0.0.1:8000'`. For the database check, `CREDIGUIDE_TEST_DATABASE_URL` must have the form `postgresql://USER:PASSWORD@127.0.0.1:PORT/crediguide_test`, with real, URL-encoded credentials, an explicit port, and no query string or fragment. `localhost` is also accepted. Keep `PGDATABASE` distinct from `crediguide_test`; never point a disposable test at the development database. The test reads this opt-in before loading the application's `.env`.

## Privacy and security

- PDFs are validated and processed in memory. The saved path does not retain the original PDF, filename, or raw account and payment tables. It stores report metadata, the ruleset version, and findings whose evidence is reduced to a source path. Temporary findings can contain financial evidence for the signed-in user's review.
- Express ties each report to the authenticated local user. History and detail queries are scoped to that owner; knowing a report ID is not sufficient to retrieve it.
- **Gemini receives only the same fixed catalogue of general credit wording.** It receives no uploaded PDF, balances, payment dates, enquiry records, or report-specific findings. Its choices are validated and matched to findings locally. If Gemini is unconfigured or unavailable, deterministic analysis still works. Saving does not request explanations.

## Current limitations

- Only the synthetic **v1** (at most one account) and **v2** (tested nine-page, multi-account) layouts are verified. A bureau name or logo does not establish parser support. There is no OCR; encrypted PDFs and pages without readable text are rejected. Uploads are limited to **one PDF, 5 MiB, and at most 100 pages**.
- Guidance describes the supplied report, not a live account balance or a bureau's scoring formula. Missing values are not treated as zero, and a historical delay is not a claim that money is still overdue.
- This is a **local development MVP**, not a deployed public service. The Express upload route rejects uploads in production mode. A frontend production build verifies that the UI bundles; it does not enable production uploads.
