from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, UploadFile

from ..analysis.engine import analyze
from ..analysis.models import AnalysisResult, CreditReport, Model
from ..parsers.common import ParseError
from ..parsers.pdf import ParsedDocument, parse_document
from ..services.explanations import ExplainedResult, explain
from .pdf_upload import pdf_upload

router = APIRouter(prefix="/api/v1")


class AnalysisReport(CreditReport):
    """Credit report input for analysis; a score must be omitted or null."""

    report_score: None = None


@router.post("/analyze")
def analyze_report(report: AnalysisReport, explain_findings: bool = False) -> ExplainedResult | AnalysisResult:
    result = analyze(report)
    return explain(result) if explain_findings else result


@router.post("/analyze-pdf", openapi_extra={"requestBody": {
    "required": True,
    "content": {"multipart/form-data": {"schema": {
        "type": "object", "required": ["file"],
        "properties": {"file": {"type": "string", "format": "binary"}},
    }}},
}})
def analyze_pdf(file: Annotated[UploadFile, Depends(pdf_upload)],
                explain_findings: bool = False) -> ExplainedResult | AnalysisResult:
    """Analyze one synthetic CrediGuide PDF (up to 5 MiB)."""
    result = analyze(parsed_report(file).report)
    return explain(result) if explain_findings else result


def parsed_report(file: UploadFile) -> ParsedDocument:
    try:
        return parse_document(file.file.read())
    except ParseError as error:
        status = 413 if error.code == "pdf_too_large" else 422
        raise HTTPException(status, detail={"code": error.code}) from None


class SaveAnalysis(AnalysisResult):
    source: Literal["synthetic_fixture"]
    report_date: date | None


@router.post("/analyze-pdf/for-save")
def analyze_for_save(file: Annotated[UploadFile, Depends(pdf_upload)]) -> SaveAnalysis:
    document = parsed_report(file)
    if document.source != "synthetic_fixture":
        raise HTTPException(status_code=422, detail={"code": "unsupported_format"})
    report = document.report
    result = analyze(report)
    # Saved results retain the rule's source path, not balances or raw field values.
    findings = [finding.model_copy(update={"evidence": {"path": finding.evidence["path"]}})
                for finding in result.findings]
    return SaveAnalysis(source="synthetic_fixture", report_date=report.report_date,
                        ruleset_version=result.ruleset_version, findings=findings)
