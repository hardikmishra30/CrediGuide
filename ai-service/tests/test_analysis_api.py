"""HTTP contract tests using synthetic report data only."""
import unittest

from fastapi.testclient import TestClient

from app.analysis.engine import analyze
from app.analysis.models import AnalysisResult, CreditReport
from app.main import app


class AnalysisApiTests(unittest.TestCase):
    def setUp(self):
        self.client = self.enterContext(TestClient(app))

    def test_report_round_trip(self):
        report = {
            "bureau_name": "Synthetic bureau",
            "report_date": "2026-06-30",
            "credit_accounts": [{"account_type": "credit card", "credit_limit": 100,
                                 "current_balance": "85.50", "opened_at": "2025-06-30"}],
            "credit_enquiries": [],
        }
        response = self.client.post("/api/v1/analyze", json=report)
        self.assertEqual(response.status_code, 200)
        result = AnalysisResult.model_validate_json(response.content)
        expected = analyze(CreditReport.model_validate(report))
        self.assertEqual(result.model_dump(mode="json"), expected.model_dump(mode="json"))

    def test_empty_accounts(self):
        response = self.client.post("/api/v1/analyze", json={"credit_accounts": []})
        self.assertEqual(response.status_code, 200)
        self.assertIn("NO_REPORTED_ACCOUNTS", [f["finding_code"] for f in response.json()["findings"]])

    def test_missing_optional_fields(self):
        response = self.client.post("/api/v1/analyze", json={})
        self.assertEqual(response.status_code, 200)
        findings = response.json()["findings"]
        self.assertTrue(findings)
        self.assertTrue(all(f["category"] == "data_quality" for f in findings))

    def test_invalid_reports(self):
        for report, location in [
            ({"credit_accounts": [{"current_balance": -1}]}, ["credit_accounts", 0, "current_balance"]),
            ({"unexpected": True}, ["unexpected"]),
            ({"credit_accounts": [{"unexpected": True}]}, ["credit_accounts", 0, "unexpected"]),
            ({"report_score": 750}, ["report_score"]),
        ]:
            with self.subTest(report=report):
                response = self.client.post("/api/v1/analyze", json=report)
                self.assertEqual(response.status_code, 422)
                self.assertIn(["body", *location], [e["loc"] for e in response.json()["detail"]])

    def test_health(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok", "service": "crediguide-ai-service"})
