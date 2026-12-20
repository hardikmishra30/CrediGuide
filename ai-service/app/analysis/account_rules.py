from collections import defaultdict
from decimal import localcontext

from .models import Finding


def normalized(value):
    return (value or "").casefold().replace("-", " ").replace("_", " ")


def account_findings(account, path, as_of, config):
    def finding(code, category, severity, title, description, fields, advice):
        return Finding(finding_code=code, category=category, severity=severity, title=title,
                       description=description, evidence={"path": path, **fields},
                       recommendation=advice)

    status = normalized(account.account_status)
    balance, overdue = account.current_balance, account.overdue_amount
    amounts = {"current_balance": balance, "overdue_amount": overdue}
    if balance is not None and overdue is not None and overdue > balance:
        yield finding("BALANCE_CONFLICT", "data_quality", "medium", "Amounts conflict",
                      "The amount marked past due is higher than the total balance shown.", amounts,
                      "Ask the lender to check both amounts and the date each was recorded.")
    else:
        if balance is not None or overdue is not None:
            in_arrears = overdue is not None and overdue > 0
            if in_arrears:
                observation = "The report says some money on this account was still due after the payment deadline."
                advice = "Check your recent payments. Ask the lender how much, if anything, is still past due."
            elif overdue is None:
                observation = "The report shows a balance but does not say whether any of it is past due."
                advice = "Check the amount due and due date on your statement before treating any balance as late."
            else:
                observation = "The report shows zero past due on this account."
                advice = "Check your latest statement to see whether anything is due and, if so, when."
            yield finding("REPORTED_ARREARS" if in_arrears else "REPORTED_BALANCE",
                          "outstanding_balances", "high" if in_arrears else "low",
                          "What the report says you owe", observation, amounts, advice)
        limit = account.credit_limit
        revolving = normalized(account.account_type) in {"credit card", "revolving", "line of credit", "overdraft"}
        if revolving and status not in {"closed", "settled", "written off"} and account.closed_at is None:
            fields = {"account_type": account.account_type, "credit_limit": limit, "current_balance": balance}
            if limit is None or limit == 0 or balance is None:
                gaps = []
                if limit is None:
                    gaps.append("missing credit limit")
                elif limit == 0:
                    gaps.append("reported zero credit limit")
                if balance is None:
                    gaps.append("missing balance")
                yield finding("UTILISATION_UNAVAILABLE", "data_quality", "low", "Credit limit use is unclear",
                              "We can't tell how much of the limit was used: " + " and ".join(gaps) + ".", fields,
                              "Check the limit and the amount you owe on the same statement.")
            else:
                # Keep the ratio on the correct side of a threshold even for
                # decimal inputs finer than the default 28 significant digits.
                with localcontext() as ctx:
                    ctx.prec = max(ctx.prec, len(balance.as_tuple().digits) + len(limit.as_tuple().digits)
                                   + max(len(t.as_tuple().digits) for t in
                                         (config.low_utilisation_pct, config.high_utilisation_pct)) + 2)
                    pct = balance * 100 / limit
                level = ("high" if pct >= config.high_utilisation_pct else
                         "low" if pct <= config.low_utilisation_pct else "intermediate")
                yield finding("UTILISATION_" + level.upper(), "utilisation",
                              "medium" if level == "high" else "low", "How much of your credit limit you used",
                              {"high": "The balance uses a high share of the credit limit.",
                               "intermediate": "The share of the credit limit used falls in our middle range.",
                               "low": "The balance uses a low share of the credit limit."}[level],
                              {**fields, "percent": pct, "low_threshold": config.low_utilisation_pct,
                               "high_threshold": config.high_utilisation_pct},
                              "Compare the balance with the available limit before planning new spending."
                              if level == "high" else "Check that the balance and limit match the same statement.")

    statuses = {"open": "active", "active": "active", "closed": "closed", "overdue": "overdue",
                "delinquent": "overdue", "written off": "written_off", "settled": "settled"}
    fields = {"account_status": account.account_status, "opened_at": account.opened_at,
              "closed_at": account.closed_at, "report_date": as_of}
    if account.closed_at and (status in {"open", "active"} or
                              (as_of and account.closed_at > as_of) or
                              (account.opened_at and account.closed_at < account.opened_at)):
        yield finding("STATUS_DATE_CONFLICT", "data_quality", "medium", "Account dates or status conflict",
                      "The closing date conflicts with another reported field.", fields,
                      "Check when the account was opened and closed on your statements.")
    elif status in {"overdue", "delinquent"} and overdue == 0:
        yield finding("OVERDUE_STATUS_CONFLICT", "data_quality", "medium", "Two details don't match",
                      "The account is marked past due, but the amount past due is zero.",
                      {"account_status": account.account_status, "overdue_amount": overdue},
                      "Ask the lender whether the status and overdue amount refer to the same date.")
    elif status in statuses:
        label = statuses[status]
        yield finding("ACCOUNT_" + label.upper(), "account_status",
                      "high" if label in {"overdue", "written_off"} else "medium" if label == "settled" else "low",
                      "How the lender lists this account", {
                          "active": "The lender lists this account as open.",
                          "closed": "The lender lists this account as closed.",
                          "overdue": "The lender marks this account as past due.",
                          "settled": "The account is marked settled: the lender accepted less than the full amount owed.",
                          "written_off": "The account is marked written off: the lender recorded a loss. This label alone does not tell you what you owe.",
                      }[label],
                      {"account_status": account.account_status},
                      "Compare this entry with your closure letter or final statement."
                      if label == "closed" else "Compare the status with the lender's latest account statement.")
    else:
        yield finding("STATUS_UNAVAILABLE", "data_quality", "low", "Account status needs checking",
                      "The report did not give an account status." if not status else "We couldn't read the account status shown.",
                      {"account_status": account.account_status},
                      "Confirm the status with the lender.")
    if account.recognized_by_user is False:
        yield finding("VERIFY_ACCOUNT", "account_status", "high", "Unrecognized account",
                      "You marked this account as unfamiliar.", {"recognized_by_user": False},
                      "Ask the lender if this account is yours. If it isn't, ask how to correct the report.")


def payment_findings(account, path, as_of):
    records = account.payment_records
    if records is None:
        return
    months = defaultdict(list)
    for index, record in enumerate(records):
        if record.payment_period:
            months[(record.payment_period.year, record.payment_period.month)].append(index)
    for index, record in enumerate(records):
        period, dpd = record.payment_period, record.days_past_due
        month = (period.year, period.month) if period else None
        evidence = {"path": f"{path}.payment_records[{index}]", "payment_period": period,
                    "days_past_due": dpd, "report_date": as_of, "payment_status": record.payment_status}
        if month and len(months[month]) > 1:
            if index == months[month][0]:
                yield Finding(finding_code="DUPLICATE_PAYMENT_PERIOD", category="data_quality", severity="low",
                              title="Multiple records for one account month",
                              description="The report has more than one payment entry for the same account and month.",
                              evidence={**evidence, "record_indices": months[month]},
                              recommendation="Ask the lender which entry to use for that month.")
            continue
        status = normalized(record.payment_status)
        code = record.history_code
        if code:
            evidence["history_code"] = code
        lifecycle_status = {"---": "not opened", "CLS": "closed", "SET": "settled"}.get(code)
        if lifecycle_status and dpd is None and status in {"", lifecycle_status}:
            # A lifecycle marker alone is not a payment.
            continue
        bucket = code in {"030", "060", "090", "120", "150", "180"}
        delay_bucket = status == "late" and bucket
        # The synthetic legend gives ranges, not exact day counts. The top range is open-ended.
        outside_bucket = bucket and dpd is not None and (
            dpd <= int(code) - 30 or (code != "180" and dpd > int(code)))
        missed = status == "missed"
        if (lifecycle_status or code == "XXX" or outside_bucket
                or (bucket and status == "on time")
                or (code == "000" and (status in {"missed", "late"} or dpd not in (0, None)))
                or not period or not as_of or period > as_of
                or (account.opened_at and month < (account.opened_at.year, account.opened_at.month))
                or (account.closed_at and month > (account.closed_at.year, account.closed_at.month))
                or (dpd is None and not missed and not delay_bucket)
                or (dpd == 0 and status in {"late", "missed"})
                or (dpd is not None and dpd > 0 and status == "on time")):
            evidence.update(opened_at=account.opened_at, closed_at=account.closed_at)
            yield Finding(finding_code="PAYMENT_UNRELIABLE", category="data_quality", severity="low",
                          title="Payment timing needs checking",
                          description="The lender did not provide a payment update for this month." if code == "XXX" and dpd is None and not status
                          else "The payment details are missing or don't match. We can't tell if the payment was late.",
                          evidence=evidence, recommendation="Compare that month's payment details with your statement.")
        elif missed:
            when = "the report month" if month == (as_of.year, as_of.month) else "an earlier month"
            yield Finding(finding_code="REPORTED_MISSED_PAYMENT", category="payment_history", severity="medium",
                          title="Payment marked as missed", description=f"The report marks a payment in {when} as missed.",
                          evidence=evidence, recommendation="Check the due date against your receipt. Ask the lender if the dates don't match.")
        elif delay_bucket or dpd > 0:
            current = month == (as_of.year, as_of.month)
            yield Finding(finding_code="CURRENT_PERIOD_DELAY" if current else "HISTORICAL_DELAY",
                          category="payment_history", severity="medium", title="Reported payment delay",
                          description=f"The report shows a late payment in {'the report month' if current else 'an earlier month'}.",
                          evidence=evidence, recommendation="Check the payment date on your statement. Check separately whether anything is still past due.")
