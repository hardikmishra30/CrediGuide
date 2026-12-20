from collections.abc import Sequence

from ..analysis.models import CreditReport
from .common import ParseError


def parse(lines: Sequence[str]) -> CreditReport:
    raise ParseError("unsupported_format")
