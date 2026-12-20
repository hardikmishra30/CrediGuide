"""Multipart endpoint tests using in-memory synthetic PDFs only."""
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.analysis.engine import analyze
from app.analysis.models import AnalysisResult
from app.main import app
from app.parsers.pdf import parse_document, parse_pdf
from app.routes.pdf_upload import MAX_BODY_BYTES, MAX_FILE_BYTES
from test_pdf_parsers import HEADER, synthetic_pdf


class PdfApiTests(unittest.TestCase):
    def setUp(self):
        self.client = self.enterContext(TestClient(app))
        self.url = "/api/v1/analyze-pdf"
        self.enterContext(patch("tempfile.TemporaryFile", side_effect=AssertionError("Disk rollover")))

    def upload(self, data, mime="application/pdf"):
        return self.client.post(self.url, files={"file": ("synthetic.pdf", data, mime)})

    def test_synthetic_pdf_matches_engine_at_size_limit(self):
        data = synthetic_pdf([*HEADER, "Account type: credit card", "Current balance: 90", "Credit limit: 100"])
        padding = b"%" + b" " * (MAX_FILE_BYTES - len(data) - 2) + b"\n"
        data = data.replace(b"startxref", padding + b"startxref")
        response = self.upload(data)
        self.assertEqual(response.status_code, 200)
        result = AnalysisResult.model_validate_json(response.content)
        self.assertEqual(result.model_dump(mode="json"), analyze(parse_pdf(data)).model_dump(mode="json"))

    def test_wrong_type_and_disguised_content(self):
        for mime, status, code in [("text/plain", 415, "expected_pdf"), ("application/pdf", 422, "unreadable_pdf")]:
            response = self.upload(b"synthetic non-PDF", mime)
            self.assertEqual(response.status_code, status)
            self.assertEqual(response.json(), {"detail": {"code": code}})

    def test_save_projection_parses_once_and_never_requests_explanations(self):
        data = synthetic_pdf([*HEADER, "Lender: private lender", "Credit limit: 100"])
        with patch("app.routes.analysis.parse_document", wraps=parse_document) as parser, \
             patch("app.routes.analysis.explain", side_effect=AssertionError("Unexpected explanation")):
            response = self.client.post(self.url + "/for-save", files={"file": ("private.pdf", data, "application/pdf")})
        self.assertEqual(response.status_code, 200)
        parser.assert_called_once_with(data)
        body = response.json()
        self.assertEqual(set(body), {"source", "report_date", "ruleset_version", "findings"})
        self.assertEqual(body["source"], "synthetic_fixture")
        self.assertNotIn("private lender", response.text)
        expected = analyze(parse_pdf(data)).model_dump(mode="json")
        for finding in expected["findings"]:
            finding["evidence"] = {"path": finding["evidence"]["path"]}
        self.assertEqual(body["findings"], expected["findings"])

    def test_parser_failures_are_content_free(self):
        for data, code in [
            (b"", "empty_pdf"),
            (synthetic_pdf(["Bureau: Experian"]), "unsupported_format"),
            (synthetic_pdf(HEADER, encrypted=True), "encrypted_pdf"),
            (synthetic_pdf([*HEADER, "Credit limit: synthetic-invalid-value"]), "invalid_report_data"),
        ]:
            with self.subTest(code=code):
                response = self.upload(data)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json(), {"detail": {"code": code}})

    def test_oversized_file(self):
        response = self.upload(b"x" * (MAX_FILE_BYTES + 1))
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.json()["detail"]["code"], "pdf_too_large")

    def test_body_limit_without_content_length(self):
        response = self.client.post(self.url, headers={"Content-Type": "multipart/form-data; boundary=test"},
                                    content=iter([b"--test\r\n", b"x" * MAX_BODY_BYTES]))
        self.assertEqual(response.status_code, 413)

    def test_exactly_one_file(self):
        part = ("synthetic.pdf", b"synthetic", "application/pdf")
        for fields in [[("wrong", part)], [("file", part), ("file", part)]]:
            self.assertEqual(self.client.post(self.url, files=fields).status_code, 422)
