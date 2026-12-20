"""In-memory parsing; only an explicit, unambiguous bureau label is routed."""
import logging
from dataclasses import dataclass
from io import BytesIO

from pypdf import PdfReader

from ..analysis.models import CreditReport
from . import cibil, crif_high_mark, equifax, experian, synthetic_v2
from .common import BureauParser, ParseError

# Malformed objects can appear verbatim in library diagnostics.
pdf_logger = logging.getLogger("pypdf")
pdf_logger.addHandler(logging.NullHandler())
pdf_logger.propagate = False

PARSERS: dict[str, BureauParser] = {
    "transunion cibil": cibil.parse,
    "experian": experian.parse,
    "equifax": equifax.parse,
    "crif high mark": crif_high_mark.parse,
}


@dataclass
class ParsedDocument:
    source: str
    report: CreditReport


def extract_pages(data: bytes) -> list[list[str]]:
    if not data:
        raise ParseError("empty_pdf")
    if len(data) > 10 * 1024 * 1024:
        raise ParseError("pdf_too_large")
    pages = []
    try:
        with PdfReader(BytesIO(data), strict=True) as reader:
            if reader.is_encrypted:
                raise ParseError("encrypted_pdf")
            if not reader.pages:
                raise ParseError("empty_pdf")
            if len(reader.pages) > 100:
                raise ParseError("pdf_too_large")
            layout = False
            for page in reader.pages:
                text = page.extract_text(extraction_mode="layout" if layout else "plain")
                if not pages and synthetic_v2.BANNER in text and synthetic_v2.TITLE in text:
                    layout = True
                    text = page.extract_text(extraction_mode="layout")
                if not text.strip():
                    raise ParseError("text_free_pdf")
                pages.append([line.strip() for line in text.splitlines() if line.strip()])
    except ParseError:
        raise
    except Exception:
        # Reader and codec errors can contain input bytes; don't propagate them.
        raise ParseError("unreadable_pdf") from None

    return pages


def parse_document(data: bytes) -> ParsedDocument:
    pages = extract_pages(data)
    if synthetic_v2.BANNER in pages[0] and synthetic_v2.TITLE in pages[0]:
        return ParsedDocument("synthetic_fixture", synthetic_v2.parse(pages))
    lines = [line for page in pages for line in page]
    labels = {line.partition(":")[2].strip().casefold() for line in lines
              if line.casefold().startswith("bureau:")}
    if len(labels) > 1:
        raise ParseError("ambiguous_bureau")
    if not labels or (parser := PARSERS.get(labels.pop())) is None:
        raise ParseError("unknown_bureau")
    report = parser(lines)
    # Only the strict v1 fixture adapter currently succeeds on this dispatch path.
    return ParsedDocument("synthetic_fixture" if parser is cibil.parse else "bureau_report", report)


def parse_pdf(data: bytes) -> CreditReport:
    return parse_document(data).report
