"""Whole-report acceptance tests. All fixtures and expected values are synthetic."""
import unittest
from pathlib import Path

from app.analysis.engine import analyze
from app.analysis.models import CreditReport


FIXTURES = Path(__file__).parent / "fixtures" / "synthetic_profiles"
REPORT_DATE = "2026-06-30"
FIRST = "credit_accounts[0]"
SECOND = "credit_accounts[1]"


# Build expected wire-format records independently of the production rules.
def finding(code, category, severity, title, description, evidence, recommendation):
    return dict(finding_code=code, category=category, severity=severity, title=title,
                description=description, evidence=evidence, recommendation=recommendation)


def balance(path, amount, overdue):
    if overdue is None:
        description = "The report shows a balance but does not say whether any of it is past due."
        action = "Check the amount due and due date on your statement before treating any balance as late."
    else:
        assert overdue == "0"
        description = "The report shows zero past due on this account."
        action = "Check your latest statement to see whether anything is due and, if so, when."
    return finding("REPORTED_BALANCE", "outstanding_balances", "low", "What the report says you owe",
                   description, dict(path=path, current_balance=amount, overdue_amount=overdue), action)


def utilisation(path, level, severity, amount, limit, percent, action):
    return finding("UTILISATION_" + level.upper(), "utilisation", severity, "How much of your credit limit you used",
                   f"The balance uses a {level} share of the credit limit.",
                   dict(path=path, account_type="credit card", current_balance=amount, credit_limit=limit,
                        percent=percent, low_threshold="30", high_threshold="75"), action)


def status(path, reported, label, severity="low"):
    descriptions = {"closed": "The lender lists this account as closed.", "active": "The lender lists this account as open.",
                    "overdue": "The lender marks this account as past due."}
    return finding("ACCOUNT_" + label.upper(), "account_status", severity, "How the lender lists this account",
                   descriptions[label], dict(path=path, account_status=reported),
                   "Compare this entry with your closure letter or final statement." if label == "closed" else
                   "Compare the status with the lender's latest account statement.")


def history(opened, days, accounts=1):
    return finding("OBSERVED_HISTORY_LENGTH", "credit_history", "low", "How far back your accounts go",
                   "We counted back to the earliest account opening date we could use.",
                   dict(path=FIRST, opened_at=opened, report_date=REPORT_DATE, days=days, dated_accounts=accounts),
                   "Check older accounts if the reported history appears incomplete.")


def enquiries(entries=()):
    return finding("MULTIPLE_RECENT_ENQUIRIES" if entries else "RECENT_ENQUIRY_COUNT", "credit_enquiries",
                   "medium" if entries else "low", "Recent checks of your credit report",
                   f"Lender credit checks listed from 2026-04-02 to 2026-06-30: {len(entries)}.",
                   dict(path="credit_enquiries", report_date=REPORT_DATE, count=len(entries), window_days=90,
                        threshold=3, window_start="2026-04-02", excluded_invalid_dates=0, entries=list(entries)),
                   "Match the checks with your applications. Ask the lender about any you don't recognise."
                   if entries else "If you expected a credit check, see if its date falls in this period.")


def gap(path, description, **fields):
    return finding("INCOMPLETE_OR_INVALID_DATA", "data_quality", "low", "A report detail needs checking",
                   description, dict(path=path, **fields), "Check this detail in your original report.")


class SyntheticProfileTests(unittest.TestCase):
    maxDiff = None

    def check_profile(self, profile, expected):
        report = CreditReport.model_validate_json((FIXTURES / f"{profile}.json").read_bytes())
        actual = analyze(report).model_dump(mode="json")
        self.assertEqual(actual, {"ruleset_version": "1.1.1", "findings": expected})

    def test_healthy(self):
        self.check_profile("healthy", [
            balance(FIRST, "6000", "0"),
            utilisation(FIRST, "low", "low", "6000", "50000", "12", "Check that the balance and limit match the same statement."),
            status(FIRST, "active", "active"),
            history("2024-06-30", 730), enquiries(),
        ])

    def test_high_utilisation(self):
        action = "Compare the balance with the available limit before planning new spending."
        self.check_profile("high_utilisation", [
            balance(FIRST, "68000", "0"),
            utilisation(FIRST, "high", "medium", "68000", "80000", "85", action),
            status(FIRST, "open", "active"),
            balance(SECOND, "15000", None),
            utilisation(SECOND, "high", "medium", "15000", "20000", "75", action),
            status(SECOND, "active", "active"),
            history("2024-06-30", 730, accounts=2), enquiries(),
        ])

    def test_payment_problems(self):
        self.check_profile("payment_problems", [
            finding("REPORTED_ARREARS", "outstanding_balances", "high", "What the report says you owe",
                    "The report says some money on this account was still due after the payment deadline.",
                    dict(path=FIRST, current_balance="42000", overdue_amount="3500"),
                    "Check your recent payments. Ask the lender how much, if anything, is still past due."),
            status(FIRST, "delinquent", "overdue", "high"),
            finding("HISTORICAL_DELAY", "payment_history", "medium", "Reported payment delay",
                    "The report shows a late payment in an earlier month.",
                    dict(path=FIRST + ".payment_records[0]", payment_period="2026-04-01", days_past_due=6,
                         report_date=REPORT_DATE, payment_status="late"),
                    "Check the payment date on your statement. Check separately whether anything is still past due."),
            finding("REPORTED_MISSED_PAYMENT", "payment_history", "medium", "Payment marked as missed",
                    "The report marks a payment in the report month as missed.",
                    dict(path=FIRST + ".payment_records[2]", payment_period="2026-06-01", days_past_due=None,
                         report_date=REPORT_DATE, payment_status="missed"),
                    "Check the due date against your receipt. Ask the lender if the dates don't match."),
            history("2025-06-30", 365), enquiries(),
        ])

    def test_frequent_enquiries(self):
        self.check_profile("frequent_enquiries", [
            balance(FIRST, "0", "0"), status(FIRST, "closed", "closed"), history("2024-06-30", 730),
            enquiries([
                dict(path="credit_enquiries[2]", enquiry_date="2026-04-02", enquiry_type="loan application"),
                dict(path="credit_enquiries[3]", enquiry_date="2026-05-18", enquiry_type="card application"),
                dict(path="credit_enquiries[4]", enquiry_date="2026-06-30", enquiry_type="loan application"),
            ]),
        ])

    def test_inconsistent(self):
        self.check_profile("inconsistent", [
            gap("bureau_name", "The report did not include who issued the report.", bureau_name=None),
            gap(FIRST + ".opened_at", "Opening date is unknown.", opened_at=None),
            gap(FIRST + ".payment_records", "Monthly payment history was not supplied.", payment_records=None),
            finding("UTILISATION_UNAVAILABLE", "data_quality", "low", "Credit limit use is unclear",
                    "We can't tell how much of the limit was used: missing credit limit and missing balance.",
                    dict(path=FIRST, account_type="credit card", credit_limit=None, current_balance=None),
                    "Check the limit and the amount you owe on the same statement."),
            finding("STATUS_UNAVAILABLE", "data_quality", "low", "Account status needs checking",
                    "The report did not give an account status.", dict(path=FIRST, account_status=None),
                    "Confirm the status with the lender."),
            finding("BALANCE_CONFLICT", "data_quality", "medium", "Amounts conflict",
                    "The amount marked past due is higher than the total balance shown.",
                    dict(path=SECOND, current_balance="120", overdue_amount="450"),
                    "Ask the lender to check both amounts and the date each was recorded."),
            finding("STATUS_DATE_CONFLICT", "data_quality", "medium", "Account dates or status conflict",
                    "The closing date conflicts with another reported field.",
                    dict(path=SECOND, account_status="closed", opened_at="2026-05-01", closed_at="2026-04-01",
                         report_date=REPORT_DATE), "Check when the account was opened and closed on your statements."),
            finding("PAYMENT_UNRELIABLE", "data_quality", "low", "Payment timing needs checking",
                    "The payment details are missing or don't match. We can't tell if the payment was late.",
                    dict(path=SECOND + ".payment_records[0]", payment_period="2026-07-01", days_past_due=15,
                         report_date=REPORT_DATE, payment_status="missed", opened_at="2026-05-01", closed_at="2026-04-01"),
                    "Compare that month's payment details with your statement."),
            gap("credit_enquiries[0]", "Enquiry date is missing or after the report date.",
                enquiry_date=None, report_date=REPORT_DATE),
            gap("credit_enquiries[1]", "Enquiry date is missing or after the report date.",
                enquiry_date="2026-07-05", report_date=REPORT_DATE),
        ])
