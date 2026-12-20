"""Synthetic CrediGuide test layout only. No actual CIBIL layout is verified."""
from collections.abc import Sequence
from datetime import date

from pydantic import ValidationError

from ..analysis.models import CreditReport
from .common import ParseError

FIXTURE_TITLE = "CrediGuide synthetic fixture v1 - NOT A BUREAU REPORT"
FIXTURE_SOURCE = "Synthetic CrediGuide fixture (TransUnion CIBIL label)"


def parse(lines: Sequence[str]) -> CreditReport:
    if list(lines[:2]) != [FIXTURE_TITLE, "Bureau: TransUnion CIBIL"]:
        raise ParseError("unsupported_format")

    # This fixture describes at most one account. Unexpected or duplicate
    # labels invalidate the layout rather than overwriting extracted values.
    fields = {}
    labels = {"Report date", "Lender", "Account type", "Credit limit", "Current balance"}
    for line in lines[2:]:
        label, separator, value = line.partition(":")
        if not separator or label not in labels or label in fields or not value.strip():
            raise ParseError("invalid_report_data")
        fields[label] = value.strip()
    if not fields:
        raise ParseError("invalid_report_data")

    account = {key: fields[label] for label, key in (
        ("Lender", "lender_name"), ("Account type", "account_type"),
        ("Credit limit", "credit_limit"), ("Current balance", "current_balance"),
    ) if label in fields}
    try:
        return CreditReport(
            bureau_name=FIXTURE_SOURCE,
            report_date=date.fromisoformat(fields["Report date"]) if "Report date" in fields else None,
            credit_accounts=[account] if account else None,
        )
    except (ValidationError, ValueError):
        raise ParseError("invalid_report_data") from None
