from collections.abc import Callable, Sequence
from typing import Literal

from ..analysis.models import CreditReport

# A parser either returns a validated report or raises a content-free ParseError.
BureauParser = Callable[[Sequence[str]], CreditReport]
ErrorCode = Literal["empty_pdf", "encrypted_pdf", "unreadable_pdf", "text_free_pdf",
                    "pdf_too_large", "unknown_bureau", "ambiguous_bureau",
                    "unsupported_format", "invalid_report_data"]


class ParseError(ValueError):
    def __init__(self, code: ErrorCode):
        self.code = code
        super().__init__(code)
