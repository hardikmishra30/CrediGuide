"""Synthetic fixtures only. No actual consumer records or bureau scoring rules."""
import unittest
from datetime import date

from pydantic import ValidationError

from app.analysis.config import RuleConfig
from app.analysis.engine import analyze
from app.analysis.models import CreditReport


def synthetic_report(accounts=None, **fields):
    data = dict(bureau_name="Synthetic bureau", report_date="2026-06-30",
                credit_accounts=accounts)
    return CreditReport.model_validate(data | fields)


def account_results(**fields):
    return analyze(synthetic_report([fields])).findings


class SyntheticAnalysisTests(unittest.TestCase):
    def test_utilisation_thresholds(self):
        for balance, level in [(0, "LOW"), (30, "LOW"), (31, "INTERMEDIATE"), (75, "HIGH"), (110, "HIGH")]:
            with self.subTest(balance=balance):
                findings = account_results(account_type="credit_card", current_balance=balance, credit_limit=100)
                result, = [f for f in findings if f.category == "utilisation"]
                self.assertEqual(result.finding_code, "UTILISATION_" + level)
                self.assertEqual(result.evidence["percent"], balance)

    def test_configurable_heuristics(self):
        report = synthetic_report([dict(account_type="credit card", current_balance=60, credit_limit=100)])
        result = analyze(report, RuleConfig(high_utilisation_pct=55))
        self.assertIn("UTILISATION_HIGH", [f.finding_code for f in result.findings])
        with self.assertRaises(ValidationError):
            RuleConfig(low_utilisation_pct=90)

    def test_reported_delays(self):
        records = [dict(payment_period=f"2026-{m:02}-01", days_past_due=n)
                   for m, n in [(4, 12), (5, 0), (6, 5)]]
        delays = [f for f in account_results(payment_records=records) if f.category == "payment_history"]
        self.assertEqual([f.finding_code for f in delays], ["HISTORICAL_DELAY", "CURRENT_PERIOD_DELAY"])
        self.assertEqual(delays[1].evidence["days_past_due"], 5)

    def test_unknown_zero_and_reported_overdue_are_distinct(self):
        for overdue in (None, 0, 10):
            findings = account_results(current_balance=1000, overdue_amount=overdue)
            amount, = [f for f in findings if f.category == "outstanding_balances"]
            self.assertEqual(amount.evidence["overdue_amount"], overdue)
            self.assertEqual(amount.finding_code == "REPORTED_ARREARS", overdue == 10)

    def test_conflicting_amounts_suppress_derived_claims(self):
        findings = account_results(current_balance=12, overdue_amount=18, credit_limit=20, account_type="credit card")
        self.assertIn("BALANCE_CONFLICT", [f.finding_code for f in findings])
        self.assertFalse(any(f.category in {"utilisation", "outstanding_balances"} for f in findings))

    def test_enquiry_window_boundaries(self):
        days = ["2026-06-30", "2026-06-28", "2026-06-27", "2026-07-01", None]
        report = synthetic_report(credit_enquiries=[dict(enquiry_date=d) for d in days])
        result = analyze(report, RuleConfig(enquiry_window_days=3, enquiry_count_threshold=2))
        counts = [f for f in result.findings if f.category == "credit_enquiries"]
        self.assertEqual(len(counts), 1)
        self.assertEqual(counts[0].finding_code, "MULTIPLE_RECENT_ENQUIRIES")
        self.assertEqual(counts[0].evidence["count"], 2)

    def test_status_and_recognition(self):
        for status in ("written-off", "settled", "closed", "active", "overdue"):
            findings = account_results(account_status=status, recognized_by_user=False)
            codes = {f.finding_code for f in findings}
            self.assertIn("ACCOUNT_" + status.upper().replace("-", "_"), codes)
            self.assertIn("VERIFY_ACCOUNT", codes)
        self.assertNotIn("VERIFY_ACCOUNT", [f.finding_code for f in account_results()])

    def test_absent_accounts_are_not_empty_history(self):
        self.assertNotIn("NO_REPORTED_ACCOUNTS", [f.finding_code for f in analyze(synthetic_report()).findings])
        self.assertIn("NO_REPORTED_ACCOUNTS", [f.finding_code for f in analyze(synthetic_report([])).findings])

    def test_observed_history_length_and_serialization(self):
        report = synthetic_report([dict(opened_at="2026-06-01"), {}, dict(opened_at="2027-01-01")])
        result = analyze(report)
        history, = [f for f in result.findings if f.category == "credit_history"]
        self.assertEqual(history.evidence["days"], 29)
        self.assertEqual(history.evidence["dated_accounts"], 1)
        self.assertEqual(result.model_dump_json(), analyze(report).model_dump_json())

    def test_missing_fields_and_unusable_periods(self):
        report = synthetic_report([dict(account_type="credit card", credit_limit=0,
                                        payment_records=[dict(days_past_due=20)])],
                                  credit_enquiries=[{}])
        self.assertTrue(all(f.category == "data_quality" for f in analyze(report).findings))
        self.assertIsNone(report.report_score)

    def test_duplicate_months_do_not_generate_delays(self):
        row = dict(days_past_due=10, payment_period="2026-06-01")
        findings = account_results(payment_records=[row, row])
        self.assertFalse(any(f.category == "payment_history" for f in findings))
        duplicate, = [f for f in findings if f.finding_code == "DUPLICATE_PAYMENT_PERIOD"]
        self.assertEqual(duplicate.evidence["record_indices"], [0, 1])

    def test_conflicting_monthly_code_does_not_confirm_a_delay(self):
        for code, status, dpd in [("000", "late", 5), ("XXX", "missed", None), ("SET", "late", 6),
                                  ("060", "late", 7), ("030", "on time", 0)]:
            with self.subTest(code=code):
                findings = account_results(payment_records=[dict(payment_period="2026-04-01", history_code=code,
                                                                 payment_status=status, days_past_due=dpd)])
                self.assertFalse(any(f.category == "payment_history" for f in findings))
                uncertain, = [f for f in findings if f.finding_code == "PAYMENT_UNRELIABLE"]
                self.assertEqual(uncertain.evidence["history_code"], code)

        for code, dpd in [("060", 56), ("180", 205)]:
            findings = account_results(payment_records=[dict(payment_period="2026-04-01", history_code=code,
                                                             payment_status="late", days_past_due=dpd)])
            delay, = [f for f in findings if f.category == "payment_history"]
            self.assertEqual(delay.finding_code, "HISTORICAL_DELAY")

    def test_invalid_input_rejected(self):
        for field in [dict(current_balance=-1), dict(credit_limit="NaN"),
                      dict(opened_at="not a date"), dict(payment_records=[dict(days_past_due=-1)])]:
            with self.subTest(field=field), self.assertRaises(ValidationError):
                synthetic_report([field])

    def test_fractional_utilisation_edges(self):
        for balance, code in [("0.90", "LOW"), ("0.90000000000000000000000000001", "INTERMEDIATE"),
                              ("2.24999999999999999999999999999", "INTERMEDIATE"), ("2.25", "HIGH")]:
            with self.subTest(balance=balance):
                finding, = [f for f in account_results(account_type="credit card", credit_limit=3,
                                                        current_balance=balance) if f.category == "utilisation"]
                self.assertEqual(finding.finding_code, "UTILISATION_" + code)

    def test_zero_and_missing_limit_are_distinct(self):
        for limit, reason in [(None, "missing credit limit"), (0, "zero credit limit")]:
            with self.subTest(limit=limit):
                findings = account_results(account_type="credit card", credit_limit=limit, current_balance=40)
                gap, = [f for f in findings if f.finding_code == "UTILISATION_UNAVAILABLE"]
                self.assertIn(reason, gap.description)
                self.assertEqual(gap.evidence["credit_limit"], limit)
                self.assertFalse(any(f.category == "utilisation" for f in findings))

    def test_arrears_can_be_reported_without_a_total_balance(self):
        finding, = [f for f in account_results(overdue_amount=15) if f.category == "outstanding_balances"]
        self.assertEqual(finding.finding_code, "REPORTED_ARREARS")
        self.assertIsNone(finding.evidence["current_balance"])
        self.assertEqual(finding.evidence["overdue_amount"], 15)

    def test_overdue_label_conflicts_with_explicit_zero_only(self):
        for amount, expected in [(0, "OVERDUE_STATUS_CONFLICT"), (None, "ACCOUNT_OVERDUE")]:
            codes = {f.finding_code for f in account_results(account_status="overdue", overdue_amount=amount)}
            self.assertEqual(codes & {"ACCOUNT_OVERDUE", "OVERDUE_STATUS_CONFLICT"}, {expected})

    def test_explicit_missed_status_is_one_observation(self):
        for dpd in (None, 8):
            row = dict(payment_period="2026-05-01", days_past_due=dpd, payment_status="missed")
            finding, = [f for f in account_results(payment_records=[row]) if f.category == "payment_history"]
            self.assertEqual(finding.finding_code, "REPORTED_MISSED_PAYMENT")
            self.assertEqual(finding.evidence["days_past_due"], dpd)
            self.assertIn("earlier month", finding.description)

    def test_unavailable_history_and_zero_paid_do_not_prove_a_missed_payment(self):
        for records in (None, [], [dict(payment_period="2026-06-01", due_amount=100, paid_amount=0)]):
            findings = account_results(payment_records=records)
            self.assertFalse(any(f.category == "payment_history" for f in findings))
            history_gap, = [f for f in findings if "payment_records" in f.evidence["path"]]
            self.assertEqual(history_gap.category, "data_quality")
            if not records:
                self.assertEqual(history_gap.evidence["payment_records"], records)

    def test_conflicting_or_out_of_period_payments(self):
        for month, dpd, status in [("2026-02-01", 0, "missed"), ("2026-02-01", 3, "on-time"),
                                   ("2026-04-01", 7, "missed")]:
            rows = [dict(payment_period=month, days_past_due=dpd, payment_status=status)]
            findings = account_results(account_status="closed", closed_at="2026-03-15", payment_records=rows)
            self.assertIn("PAYMENT_UNRELIABLE", [f.finding_code for f in findings])
            self.assertFalse(any(f.category == "payment_history" for f in findings))

    def test_closed_revolving_account_and_invalid_timelines(self):
        fields = dict(account_type="credit card", current_balance=20, credit_limit=100, opened_at="2026-01-01")
        for status, closed, expected in [("closed", "2026-02-01", "ACCOUNT_CLOSED"),
                                         ("active", "2026-02-01", "STATUS_DATE_CONFLICT"),
                                         ("closed", "2025-12-31", "STATUS_DATE_CONFLICT"),
                                         ("closed", "2026-07-01", "STATUS_DATE_CONFLICT")]:
            findings = account_results(**fields, account_status=status, closed_at=closed)
            self.assertIn(expected, [f.finding_code for f in findings])
            self.assertFalse(any(f.category == "utilisation" for f in findings))
            if expected == "STATUS_DATE_CONFLICT":
                self.assertFalse(any(f.category == "account_status" for f in findings))

    def test_enquiry_window_across_leap_day_and_partial_coverage(self):
        days = ["2024-03-01", "2024-02-29", "2024-02-28", None, "2024-03-02"]
        report = synthetic_report(report_date="2024-03-01", credit_enquiries=[dict(enquiry_date=d) for d in days])
        findings = analyze(report, RuleConfig(enquiry_window_days=2, enquiry_count_threshold=2)).findings
        count, = [f for f in findings if f.category == "credit_enquiries"]
        self.assertEqual(count.finding_code, "MULTIPLE_RECENT_ENQUIRIES")
        self.assertEqual(count.evidence["window_start"], date(2024, 2, 29))
        self.assertEqual(count.evidence["count"], 2)
        self.assertEqual(count.evidence["excluded_invalid_dates"], 2)
        self.assertIn("incomplete", count.description)

    def test_inactive_card_without_closing_date_is_not_available_credit(self):
        for status in ("closed", "settled", "written-off"):
            for limit in (None, 100):
                with self.subTest(status=status, limit=limit):
                    findings = account_results(account_type="credit card", account_status=status,
                                               current_balance=90, overdue_amount=0, credit_limit=limit)
                    self.assertFalse(any(f.finding_code.startswith("UTILISATION_") for f in findings))
                    self.assertIn("ACCOUNT_" + status.upper().replace("-", "_"), {f.finding_code for f in findings})
                    balance, = [f for f in findings if f.finding_code == "REPORTED_BALANCE"]
                    self.assertEqual(balance.evidence["current_balance"], 90)

    def test_outside_enquiry_window_vs_unknown_dates(self):
        for days, expected in [(["2026-06-29"], [0]), ([None], []), ([], [0])]:
            report = synthetic_report(credit_enquiries=[dict(enquiry_date=d) for d in days])
            findings = analyze(report, RuleConfig(enquiry_window_days=1)).findings
            self.assertEqual([f.evidence["count"] for f in findings if f.category == "credit_enquiries"], expected)

    def test_missing_report_fields_and_empty_sections(self):
        gaps = analyze(CreditReport()).findings
        self.assertEqual({f.evidence["path"] for f in gaps},
                         {"credit_accounts", "credit_enquiries", "report_date", "bureau_name"})
        self.assertTrue(all(f.category == "data_quality" for f in gaps))
        findings = analyze(synthetic_report([], credit_enquiries=[])).findings
        self.assertEqual({f.finding_code for f in findings}, {"NO_REPORTED_ACCOUNTS", "RECENT_ENQUIRY_COUNT"})

    def test_duplicate_periods_do_not_merge_distinct_accounts(self):
        row = dict(payment_period="2026-05-01", payment_status="missed")
        accounts = [dict(payment_records=[row, row]), dict(payment_records=[row])]
        findings = analyze(synthetic_report(accounts)).findings
        keys = [(f.finding_code, f.evidence["path"]) for f in findings]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual([f.evidence["path"] for f in findings if f.category == "payment_history"],
                         ["credit_accounts[1].payment_records[0]"])
