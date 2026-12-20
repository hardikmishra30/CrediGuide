import os
import unittest
from collections import Counter
from pathlib import Path

from fastapi.testclient import TestClient

from app.analysis.engine import analyze
from app.main import app
from app.parsers import synthetic_v2
from app.parsers.common import ParseError
from app.parsers.pdf import extract_pages, parse_document
from fixtures.synthetic_v2_expected import expected_report


class ReviewedModelTests(unittest.TestCase):
    def test_totals_and_payment_semantics(self):
        report = expected_report()
        active = [a for a in report.credit_accounts if a.account_status == "Active"]
        self.assertEqual(sum(a.current_balance for a in active), 510644)
        self.assertEqual(sum(a.overdue_amount for a in active if a.overdue_amount is not None), 22786)
        self.assertEqual(sum(a.emi_amount for a in active if a.account_type == "Personal Loan"), 23331)
        findings = analyze(report).findings
        counts = Counter(f.finding_code for f in findings)
        self.assertEqual(counts["HISTORICAL_DELAY"], 9)
        self.assertEqual(counts["ACCOUNT_SETTLED"], 1)
        self.assertEqual(counts["ACCOUNT_ACTIVE"], 6)
        self.assertEqual(counts["PAYMENT_UNRELIABLE"], 9)  # only XXX, never CLS, SET or ---
        self.assertEqual([f.evidence["path"] for f in findings if f.finding_code == "REPORTED_ARREARS"],
                         ["credit_accounts[2]", "credit_accounts[6]"])


@unittest.skipUnless(os.getenv("CREDIGUIDE_SYNTHETIC_V2_PDF"), "Supply the external synthetic PDF for integration checks")
class SourcePdfTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = Path(os.environ["CREDIGUIDE_SYNTHETIC_V2_PDF"]).read_bytes()

    def test_complete_canonical_model(self):
        document = parse_document(self.data)
        self.assertEqual(document.source, "synthetic_fixture")
        self.assertEqual(document.report, expected_report())

    def test_continuation_and_orphan_rows(self):
        pages = extract_pages(self.data)
        page = pages[2]
        start = next(i for i, s in enumerate(page) if s.startswith("Year "))
        # Move the page break into ACC-01's table; repeat its column header.
        continuation = page[start+3:-2]
        del page[start+3:-2]
        pages[3][1:1] = [page[start], *continuation]
        self.assertEqual(synthetic_v2.parse(pages), expected_report())
        for position in (2, start+2):  # before any account; duplicate account year
            with self.subTest(position=position):
                page.insert(position, continuation[0])
                with self.assertRaises(ParseError):
                    synthetic_v2.parse(pages)
                page.pop(position)

    def test_saved_projection(self):
        with TestClient(app) as client:
            files = {"file": ("fixture.pdf", self.data, "application/pdf")}
            temporary = client.post("/api/v1/analyze-pdf", files=files)
            saved = client.post("/api/v1/analyze-pdf/for-save", files=files)
        self.assertEqual((temporary.status_code, saved.status_code), (200, 200))
        expected = analyze(expected_report()).model_dump(mode="json")
        self.assertEqual(temporary.json(), expected)
        for finding in expected["findings"]:
            finding["evidence"] = {"path": finding["evidence"]["path"]}
        self.assertEqual(saved.json(), dict(expected, source="synthetic_fixture", report_date="2026-12-20"))
