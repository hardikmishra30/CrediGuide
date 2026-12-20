from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Amount = Annotated[Decimal, Field(ge=0, allow_inf_nan=False)]
Count = Annotated[int, Field(strict=True, ge=0)]
Severity = Literal["low", "medium", "high", "critical"]
Category = Literal["utilisation", "payment_history", "outstanding_balances",
                   "credit_enquiries", "account_status", "credit_history", "data_quality"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PaymentRecord(Model):
    history_code: Literal["000", "030", "060", "090", "120", "150", "180", "XXX", "---", "CLS", "SET"] | None = None
    payment_period: date | None = None
    due_amount: Amount | None = None
    paid_amount: Amount | None = None
    days_past_due: Count | None = None
    payment_status: Text | None = None


class CreditAccount(Model):
    asset_classification: Text | None = None
    reported_at: date | None = None
    current_dpd: Count | None = None
    sanctioned_amount: Amount | None = None
    emi_amount: Amount | None = None
    principal_at_default: Amount | None = None
    settlement_paid: Amount | None = None
    written_off: Amount | None = None
    lender_name: Text | None = None
    account_type: Text | None = None
    account_status: Text | None = None
    opened_at: date | None = None
    closed_at: date | None = None
    credit_limit: Amount | None = None
    current_balance: Amount | None = None
    overdue_amount: Amount | None = None
    payment_records: list[PaymentRecord] | None = None
    # Only set from explicit user feedback, never inferred from lender or type.
    recognized_by_user: Annotated[bool, Field(strict=True)] | None = None


class CreditEnquiry(Model):
    amount: Amount | None = None
    enquiry_date: date | None = None
    enquiry_type: Text | None = None
    lender_name: Text | None = None


class CreditReport(Model):
    data_as_of: date | None = None
    bureau_name: Text | None = None
    report_score: Count | None = None
    report_date: date | None = None
    credit_accounts: list[CreditAccount] | None = None
    credit_enquiries: list[CreditEnquiry] | None = None


class Finding(Model):
    finding_code: str
    category: Category
    severity: Severity
    title: str
    description: str
    evidence: dict
    recommendation: str


class AnalysisResult(Model):
    ruleset_version: str
    findings: list[Finding]
