"""Independent transcription of the nine visual tables. No consumer identifiers."""
from datetime import date

ARANYA = "Aranya National Bank"
KAVERI = "Kaveri Mercantile Bank"
DHRUVA = "Dhruva Capital Finance Ltd"
TARANG = "Tarang Small Finance Bank"
NIRMALA = "Nirmala Retail Credit Pvt Ltd"
SAGAR = "Sagar Digital Lending Pvt Ltd"

# lender, type, status, opened, closed, last reported, limit, balance, overdue,
# exact current DPD, sanctioned amount, monthly EMI. Amounts are INR.
ACCOUNTS = [
    (ARANYA, "Credit Card", "Active", "2019-03-12", None, "2026-11-30", 150000, 138500, 0, 0, None, None),
    (KAVERI, "Credit Card", "Active", "2021-07-05", None, "2026-11-30", 80000, 21600, 0, 0, None, None),
    (DHRUVA, "Credit Card", "Active", "2023-01-20", None, "2026-11-30", 50000, 54300, 3200, 24, None, None),
    (TARANG, "Credit Card", "Closed", "2017-10-10", "2025-02-18", "2025-02-28", 60000, 0, 0, 0, None, None),
    (NIRMALA, "Credit Card", "Active", "2022-11-14", None, "2026-04-30", None, 18750, None, None, None, None),
    (ARANYA, "Personal Loan", "Active", "2024-06-15", None, "2026-11-30", None, 230438, 0, 0, 500000, 13538),
    (DHRUVA, "Personal Loan", "Active", "2025-02-10", None, "2026-11-30", None, 47056, 19586, 56, 200000, 9793),
    (NIRMALA, "Personal Loan", "Closed", "2024-03-08", "2025-09-12", "2025-09-30", None, 0, 0, 0, 100000, 6192),
    (TARANG, "Personal Loan", "Settled", "2021-09-15", "2024-03-22", "2024-03-31", None, 0, 0, 0, 150000, 5423),
]

# Chronological runs of (count, printed cell), December 2023 through November 2026.
HISTORIES = [
    [(36, "000")], [(36, "000")],
    [(31, "000"), (1, "030"), (3, "000"), (1, "030")],
    [(6, "000"), (1, "030"), (7, "000"), (22, "CLS")],
    [(15, "000"), (2, "XXX"), (12, "000"), (7, "XXX")],
    [(6, "---"), (21, "000"), (1, "030"), (8, "000")],
    [(14, "---"), (20, "000"), (1, "030"), (1, "060")],
    [(3, "---"), (18, "000"), (15, "CLS")],
    [(1, "120"), (1, "150"), (1, "180"), (33, "SET")],
]

ENQUIRIES = [
    ("2026-12-04", KAVERI, "Credit Card", 100000), ("2026-11-28", NIRMALA, "Personal Loan", 300000),
    ("2026-11-22", SAGAR, "Personal Loan", 250000), ("2026-11-19", TARANG, "Credit Card", 150000),
    ("2026-09-09", ARANYA, "Auto Loan", 700000), ("2026-03-14", NIRMALA, "Consumer Durable Loan", 45000),
    ("2026-01-02", KAVERI, "Credit Card", 50000), ("2025-10-11", SAGAR, "Personal Loan", 200000),
    ("2025-08-18", ARANYA, "Home Loan", 3500000), ("2025-02-03", DHRUVA, "Personal Loan", 200000),
    ("2024-06-02", ARANYA, "Personal Loan", 500000), ("2024-02-28", NIRMALA, "Personal Loan", 100000),
]

def expected_report():
    from app.analysis.models import CreditReport
    accounts = []
    for fields, runs in zip(ACCOUNTS, HISTORIES, strict=True):
        account = dict(zip(("lender_name", "account_type", "account_status", "opened_at", "closed_at",
                            "reported_at", "credit_limit", "current_balance", "overdue_amount", "current_dpd",
                            "sanctioned_amount", "emi_amount"), fields, strict=True))
        history = []
        for count, code in runs:
            for _ in range(count):
                year, month = divmod(2023 * 12 + 11 + len(history), 12)
                status = {"000": "on time", "---": "not opened", "XXX": None, "CLS": "closed",
                          "SET": "settled"}.get(code, "late")
                history.append(dict(payment_period=date(year, month+1, 1), history_code=code,
                                    payment_status=status, days_past_due=0 if code == "000" else None))
        assert len(history) == 36
        account["payment_records"] = history
        account["asset_classification"] = ["Standard", "Standard", "SMA-0", "Standard", None,
                                           "Standard", "SMA-1", "Standard", "Sub-standard"][len(accounts)]
        accounts.append(account)
    accounts[-1].update(principal_at_default=63615, settlement_paid=45000, written_off=18615)
    return CreditReport(bureau_name="CrediGuide synthetic fixture", report_date="2026-12-20",
                        data_as_of="2026-11-30", credit_accounts=accounts,
                        credit_enquiries=[dict(enquiry_date=d, lender_name=l, enquiry_type=t, amount=a)
                                          for d, l, t, a in ENQUIRIES])
