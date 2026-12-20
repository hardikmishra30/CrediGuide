"""Optional Gemini-assisted wording for completed deterministic findings."""
import asyncio
import json
import os
from typing import Literal

import httpx2
from google import genai
from google.genai import errors, types
from pydantic import BaseModel, ConfigDict

from ..analysis.models import AnalysisResult, Category

ATTEMPT_SECONDS = 10
RETRY_DELAY_SECONDS = 0.25
GENERATION_BUDGET_SECONDS = 20.25


async def generate(client, model):
    # Provider boundary: only the complete, application-owned catalogue travels
    # outside CrediGuide. Even the topics present in a report stay local.
    request = dict(
        model=model, contents=json.dumps(WORDING),
        config=types.GenerateContentConfig(
            system_instruction=(
                "For each topic in this general credit education catalogue, choose the clearest "
                "wording for a reader new to credit. Each topic has two lists: explanations, then "
                "actions. Return one choice per category, using zero-based option numbers."
            ),
            response_mime_type="application/json", response_json_schema=Choices.model_json_schema(),
        ),
    )
    # Cancel even a stalled transport; HTTP read timeouts alone aren't a wall-clock limit.
    async with client.aio as provider:
        async with asyncio.timeout(GENERATION_BUDGET_SECONDS):
            try:
                return await asyncio.wait_for(provider.models.generate_content(**request), ATTEMPT_SECONDS)
            except errors.APIError as error:
                if error.code not in (503, 504):
                    raise
            except (TimeoutError, httpx2.TimeoutException, httpx2.ReadError, httpx2.WriteError,
                    httpx2.RemoteProtocolError, ConnectionResetError):
                pass
            await asyncio.sleep(RETRY_DELAY_SECONDS)
            return await asyncio.wait_for(provider.models.generate_content(**request), ATTEMPT_SECONDS)


# Each option explains a concept, not a new fact about this consumer. The
# engine's description is always retained as the actual report observation.
WORDING = {
    "utilisation": (
        ("Your credit limit is the most the lender lets you borrow. Your balance shows how much you owe.",
         "Use the balance and the limit from the same statement when you compare them."),
        ("Compare the reported limit with your card statement.",
         "Check the statement balance for the same reporting period."),
    ),
    "payment_history": (
        ("Days past due means how many days late a payment was.",
         "A delay in an earlier month does not tell you what is due today."),
        ("Compare the payment month with your payment receipt.",
         "Ask the lender to confirm the payment date in its records."),
    ),
    "outstanding_balances": (
        ("Your balance is the total you owe. Only the part still due after its deadline is overdue.",
         "The balance alone does not tell you whether you missed a payment."),
        ("Check the overdue line on your latest lender statement.",
         "Ask your lender what amount is due and when."),
    ),
    "credit_enquiries": (
        ("A credit check means a lender looked at your report. It does not mean you took out a loan.",
         "This count includes only credit checks with dates in the period shown."),
        ("Match the checks with applications you remember making.",
         "Ask the lender about any check you don't recognise."),
    ),
    "account_status": (
        ("An account label describes how the lender reported the account.",
         "Your lender's records can help you check whether the entry is correct."),
        ("Compare the entry with your lender's statement or closure letter, if applicable.",
         "Contact the lender if the account or its status looks unfamiliar."),
    ),
    "credit_history": (
        ("This observation covers only the accounts shown in this report.",
         "An account missing from a report is not proof that it never existed."),
        ("Check whether the accounts you expected appear in this report.",
         "Compare the report with the account-opening records you have."),
    ),
    "data_quality": (
        ("An unclear entry does not mean you missed a payment.",
         "A missing amount is unknown. It is not the same as zero."),
        ("Look up this detail in the original report.",
         "Ask the lender what this entry means."),
    ),
}


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    category: Category
    explanation_option: Literal[0, 1]
    action_option: Literal[0, 1]


class Choices(BaseModel):
    model_config = ConfigDict(extra="forbid")
    choices: list[Choice]


class Explanation(BaseModel):
    finding_index: int
    finding_code: str
    observation: str
    explanation: str
    next_action: str


class ExplainedResult(AnalysisResult):
    explanation_status: Literal["available", "not_configured", "unavailable"]
    explanations: list[Explanation]


def explain(result: AnalysisResult) -> ExplainedResult:
    output = ExplainedResult(ruleset_version=result.ruleset_version, findings=result.findings,
                             explanation_status="not_configured", explanations=[])
    key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("GEMINI_MODEL")
    if not key or not model:
        return output
    output.explanation_status = "available"
    if not result.findings:
        return output

    try:
        with genai.Client(api_key=key, http_options=types.HttpOptions(
            timeout=ATTEMPT_SECONDS * 1000, retry_options=types.HttpRetryOptions(attempts=1),
        )) as client:
            response = asyncio.run(generate(client, model))
            choices = Choices.model_validate_json(response.text).choices
        by_category = {choice.category: choice for choice in choices}
        if len(choices) != len(WORDING) or by_category.keys() != WORDING.keys():
            raise ValueError("Incomplete catalogue coverage")
        output.explanations = [
            Explanation(finding_index=index, finding_code=f.finding_code, observation=f.description,
                        explanation=WORDING[f.category][0][by_category[f.category].explanation_option],
                        next_action=WORDING[f.category][1][by_category[f.category].action_option])
            for index, f in enumerate(result.findings)
        ]
    except Exception:
        # Neither SDK diagnostics nor raw model output are safe client messages.
        output.explanation_status = "unavailable"
    return output
