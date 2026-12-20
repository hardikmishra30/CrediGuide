"""Synthetic findings only. All Gemini calls are mocked."""
import asyncio
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx2
from fastapi.testclient import TestClient
from google.genai import errors

from app.analysis.engine import analyze
from app.analysis.models import CreditReport
from app.main import app
from app.services import explanations
from app.services.explanations import explain
from test_pdf_parsers import HEADER, synthetic_pdf


class ExplanationTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {"GEMINI_API_KEY": "synthetic-key", "GEMINI_MODEL": "mock-model"}))
        self.sdk = self.enterContext(patch("app.services.explanations.genai.Client"))
        provider = self.sdk.return_value.__enter__.return_value.aio.__aenter__.return_value
        self.generate = provider.models.generate_content = AsyncMock()
        self.report = CreditReport(bureau_name="Unsent synthetic bureau", report_date="2026-06-30",
                                   credit_accounts=[], credit_enquiries=[])
        self.result = analyze(self.report)
        self.choices = [{"category": category, "explanation_option": 1, "action_option": 0}
                        for category in reversed(explanations.WORDING)]
        self.generate.return_value = SimpleNamespace(text=json.dumps({"choices": self.choices}))

    def assert_fallback(self, output, status="unavailable"):
        self.assertEqual(output.explanation_status, status)
        self.assertEqual(output.explanations, [])
        self.assertEqual(output.findings, self.result.findings)
        self.assertEqual(output.ruleset_version, self.result.ruleset_version)

    def test_generation_preserves_findings_and_reorders_choices(self):
        output = explain(self.result)
        self.assertEqual(output.explanation_status, "available")
        self.assertEqual(output.findings, self.result.findings)
        for i, (entry, finding) in enumerate(zip(output.explanations, output.findings, strict=True)):
            self.assertEqual((entry.finding_index, entry.finding_code, entry.observation),
                             (i, finding.finding_code, finding.description))
            self.assertTrue(entry.explanation and entry.next_action)
        payload = self.generate.call_args.kwargs["contents"]
        self.assertNotIn("Unsent synthetic bureau", payload)
        self.assertNotIn("synthetic-key", payload)
        self.assertEqual(json.loads(payload), json.loads(json.dumps(explanations.WORDING)))

    def test_pdf_and_json_send_identical_catalogue_without_financial_details(self):
        report = dict(bureau_name="PRIVATE-ISSUER", report_date="2026-06-29",
                      credit_accounts=[dict(lender_name="PRIVATE-LENDER", account_type="credit card",
                                            current_balance=74321, overdue_amount=4321, credit_limit=85000,
                                            payment_records=[dict(payment_period="2026-05-01", days_past_due=8)])],
                      credit_enquiries=[dict(enquiry_date="2026-06-03", enquiry_type="PRIVATE-PURPOSE")])
        pdf = synthetic_pdf([*HEADER, "Lender: PRIVATE-PDF-LENDER", "Credit limit: 65432"])
        with TestClient(app) as client:
            pdf_response = client.post("/api/v1/analyze-pdf?explain_findings=true",
                                       files={"file": ("PRIVATE-FILENAME.pdf", pdf, "application/pdf")})
            json_response = client.post("/api/v1/analyze?explain_findings=true", json=report)
        results = [response.json() for response in (pdf_response, json_response)]
        self.assertTrue(all(r["explanation_status"] == "available" for r in results))
        self.assertNotEqual(len(results[0]["findings"]), len(results[1]["findings"]))
        self.assertIn("74321", json.dumps(results[1]["findings"]))  # evidence still available locally
        pdf_call, json_call = self.generate.await_args_list
        self.assertEqual(pdf_call, json_call)  # includes model, prompt, config and response schema
        request = json_call.kwargs
        self.assertEqual(set(request), {"model", "contents", "config"})
        self.assertEqual(json.loads(request["contents"]), json.loads(json.dumps(explanations.WORDING)))
        wire = json.dumps([request["model"], request["contents"], request["config"].model_dump(mode="json")])
        for private in ("PRIVATE-", "74321", "4321", "85000", "65432", "2026-", "credit_accounts[", "REPORTED_ARREARS"):
            self.assertNotIn(private, wire)

    def test_invalid_model_output(self):
        for text in ("not json", '{"choices":[]}', json.dumps({"choices": [self.choices[0]] * 2})):
            with self.subTest(text=text):
                self.generate.reset_mock()
                self.generate.return_value.text = text
                self.assert_fallback(explain(self.result))
                self.generate.assert_awaited_once()

    def test_transient_failure_retries_once_and_recovers(self):
        with patch.object(asyncio, "sleep", new_callable=AsyncMock) as delay:
            for error in (errors.ServerError(503, {}), errors.ServerError(504, {"status": "DEADLINE_EXCEEDED"}),
                          httpx2.ReadError("connection reset")):
                with self.subTest(error=type(error).__name__):
                    self.generate.reset_mock()
                    delay.reset_mock()
                    self.generate.side_effect = [error, self.generate.return_value]
                    output = explain(self.result)
                    self.assertEqual(output.explanation_status, "available")
                    self.assertEqual(output.findings, self.result.findings)
                    self.assertEqual(self.generate.await_count, 2)
                    self.assertEqual(*self.generate.await_args_list)
                    delay.assert_awaited_once_with(explanations.RETRY_DELAY_SECONDS)

    def test_repeated_transient_failure_returns_deterministic_result(self):
        self.generate.side_effect = errors.ServerError(503, {})
        self.assert_fallback(explain(self.result))
        self.assertEqual(self.generate.await_count, 2)
        self.assertEqual(self.sdk.call_args.kwargs["http_options"].retry_options.attempts, 1)

    def test_permanent_failures_do_not_retry(self):
        for error in (errors.ClientError(400, {}), errors.ClientError(401, {}),
                      errors.ClientError(403, {}), ValueError("invalid configuration")):
            with self.subTest(error=type(error).__name__):
                self.generate.reset_mock()
                self.generate.side_effect = error
                self.assert_fallback(explain(self.result))
                self.generate.assert_awaited_once()

    def test_shared_deadline_cancels_stalled_retry(self):
        self.assertLessEqual(2 * explanations.ATTEMPT_SECONDS + explanations.RETRY_DELAY_SECONDS, 21)
        self.assertLessEqual(explanations.GENERATION_BUDGET_SECONDS, 21)
        cancelled = []

        async def stall_on_retry(**_):
            if self.generate.await_count == 1:
                raise errors.ServerError(504, {})
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                cancelled.append(True)
                raise

        self.generate.side_effect = stall_on_retry
        with patch.object(explanations, "GENERATION_BUDGET_SECONDS", 0.05), \
             patch.object(explanations, "RETRY_DELAY_SECONDS", 0):
            self.assert_fallback(explain(self.result))
        self.assertEqual(cancelled, [True])

    def test_unsolicited_score_prediction_rejected(self):
        self.choices[0]["explanation"] = "Your score will rise by fifty points."
        self.generate.return_value.text = json.dumps({"choices": self.choices})
        output = explain(self.result)
        self.assert_fallback(output)
        self.assertNotIn("fifty points", output.model_dump_json())

    def test_provider_error_and_timeout(self):
        for error in (RuntimeError("private provider diagnostics"), TimeoutError()):
            with self.subTest(error=type(error).__name__):
                self.generate.side_effect = error
                self.assert_fallback(explain(self.result))

    def test_missing_configuration_skips_provider(self):
        for name in ("GEMINI_API_KEY", "GEMINI_MODEL"):
            with patch.dict(os.environ, {name: ""}):
                self.assert_fallback(explain(self.result), "not_configured")
        self.sdk.assert_not_called()

    def test_json_api_opt_in(self):
        with TestClient(app) as client:
            data = self.report.model_dump(mode="json")
            default = client.post("/api/v1/analyze", json=data)
            self.assertEqual(default.json(), self.result.model_dump(mode="json"))
            self.sdk.assert_not_called()
            response = client.post("/api/v1/analyze?explain_findings=true", json=data)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["explanation_status"], "available")
        self.assertEqual(response.json()["findings"], default.json()["findings"])

    def test_pdf_api_timeout_still_returns_analysis(self):
        self.generate.side_effect = TimeoutError()
        data = synthetic_pdf([*HEADER, "Report date: 2026-06-30"])
        with TestClient(app) as client:
            response = client.post("/api/v1/analyze-pdf?explain_findings=true",
                                   files={"file": ("synthetic.pdf", data, "application/pdf")})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["findings"])
        self.assertEqual(response.json()["explanation_status"], "unavailable")
