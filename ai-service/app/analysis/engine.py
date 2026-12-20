from datetime import date

from .account_rules import account_findings, payment_findings
from .config import RULESET_VERSION, RuleConfig
from .models import AnalysisResult, CreditReport, Finding


def quality(path, values, description):
    return Finding(finding_code="INCOMPLETE_OR_INVALID_DATA", category="data_quality", severity="low",
                   title="A report detail needs checking", description=description,
                   evidence={"path": path, **values}, recommendation="Check this detail in your original report.")


def report_findings(report, config):
    as_of = report.report_date
    for field, label in (("report_date", "the report date"), ("bureau_name", "who issued the report"),
                         ("credit_accounts", "the list of accounts"), ("credit_enquiries", "the list of lender credit checks")):
        if getattr(report, field) is None:
            yield quality(field, {field: None}, f"The report did not include {label}.")

    accounts = report.credit_accounts
    if accounts == []:
        yield Finding(finding_code="NO_REPORTED_ACCOUNTS", category="credit_history", severity="low",
                      title="No accounts reported", description="This report explicitly lists no accounts.",
                      evidence={"path": "credit_accounts", "count": 0},
                      recommendation="If you expected to see an account, ask the lender if it was included.")

    dated_accounts = []
    for i, account in enumerate(accounts or []):
        path = f"credit_accounts[{i}]"
        opened = account.opened_at
        if opened and as_of and opened > as_of:
            yield quality(path, {"opened_at": opened, "report_date": as_of}, "Opening date follows the report date.")
            continue
        if opened is None:
            yield quality(path + ".opened_at", {"opened_at": None}, "Opening date is unknown.")
        elif as_of and (account.closed_at is None or account.closed_at >= opened):
            dated_accounts.append((opened, path))
        if not account.payment_records:
            description = ("Monthly payment history was not supplied." if account.payment_records is None
                           else "The payment history section lists no monthly records.")
            yield quality(path + ".payment_records", {"payment_records": account.payment_records}, description)
        yield from account_findings(account, path, as_of, config)
        yield from payment_findings(account, path, as_of)

    if dated_accounts:
        oldest, path = min(dated_accounts)
        yield Finding(finding_code="OBSERVED_HISTORY_LENGTH", category="credit_history", severity="low",
                      title="How far back your accounts go", description="We counted back to the earliest account opening date we could use.",
                      evidence={"path": path, "opened_at": oldest, "report_date": as_of,
                                "days": (as_of - oldest).days, "dated_accounts": len(dated_accounts)},
                      recommendation="Check older accounts if the reported history appears incomplete.")

    if as_of is None or report.credit_enquiries is None:
        return
    # N calendar dates, including the report date. Clamp to the earliest
    # representable date for long configured windows.
    window_start = date.fromordinal(max(1, as_of.toordinal() - config.enquiry_window_days + 1))
    recent = []
    invalid_dates = 0
    for i, enquiry in enumerate(report.credit_enquiries):
        day = enquiry.enquiry_date
        path = f"credit_enquiries[{i}]"
        if day is None or day > as_of:
            invalid_dates += 1
            yield quality(path, {"enquiry_date": day, "report_date": as_of}, "Enquiry date is missing or after the report date.")
        elif window_start <= day:
            recent.append({"path": path, "enquiry_date": day, "enquiry_type": enquiry.enquiry_type})
    if invalid_dates and invalid_dates == len(report.credit_enquiries):
        return
    multiple = len(recent) >= config.enquiry_count_threshold
    description = f"Lender credit checks listed from {window_start} to {as_of}: {len(recent)}."
    if invalid_dates:
        description += " Entries with missing or future dates were excluded; the count may be incomplete."
    yield Finding(finding_code="MULTIPLE_RECENT_ENQUIRIES" if multiple else "RECENT_ENQUIRY_COUNT",
                  category="credit_enquiries", severity="medium" if multiple else "low",
                  title="Recent checks of your credit report", description=description,
                  evidence={"path": "credit_enquiries", "report_date": as_of, "count": len(recent),
                            "window_days": config.enquiry_window_days, "threshold": config.enquiry_count_threshold,
                            "window_start": window_start, "excluded_invalid_dates": invalid_dates, "entries": recent},
                  recommendation="Match the checks with your applications. Ask the lender about any you don't recognise."
                  if recent else "If you expected a credit check, see if its date falls in this period.")


def analyze(report: CreditReport, config: RuleConfig = RuleConfig()) -> AnalysisResult:
    """Use report dates only; never infer a score, missing amount, or today's status."""
    findings = {}
    for finding in report_findings(report, config):
        key = (finding.finding_code, finding.evidence["path"])
        findings.setdefault(key, finding)
    return AnalysisResult(ruleset_version=RULESET_VERSION, findings=list(findings.values()))
