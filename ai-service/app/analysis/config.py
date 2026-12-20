from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

RULESET_VERSION = "1.1.1"
Percent = Annotated[Decimal, Field(ge=0, le=100)]


class RuleConfig(BaseModel):
    """Local guidance heuristics; not bureau scoring criteria."""

    model_config = ConfigDict(frozen=True, extra="forbid")
    low_utilisation_pct: Percent = Decimal("30")
    high_utilisation_pct: Percent = Decimal("75")
    enquiry_window_days: int = Field(default=90, gt=0, strict=True)
    enquiry_count_threshold: int = Field(default=3, gt=0, strict=True)

    @model_validator(mode="after")
    def check_thresholds(self):
        if self.low_utilisation_pct >= self.high_utilisation_pct:
            raise ValueError("Low utilisation threshold must be below high threshold")
        return self
