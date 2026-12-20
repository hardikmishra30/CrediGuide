"""Generate synthetic PDFs in memory; none are actual bureau reports."""
import unittest
from datetime import date
from decimal import Decimal
from io import BytesIO

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.analysis.models import CreditReport
from app.parsers.common import ParseError
from app.parsers.pdf import parse_pdf

HEADER = ("CrediGuide synthetic fixture v1 - NOT A BUREAU REPORT", "Bureau: TransUnion CIBIL")


def synthetic_pdf(*pages, encrypted=False):
    writer = PdfWriter()
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    for lines in pages:
        page = writer.add_blank_page(width=612, height=792)
        page[NameObject("/Resources")] = DictionaryObject({
            NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})
        })
        commands = ["BT /F1 12 Tf 14 TL 40 740 Td"]
        for line in lines:
            commands.append(f"<{line.encode('ascii').hex()}> Tj T*")
        stream = DecodedStreamObject()
        stream.set_data(("\n".join(commands) + "\nET").encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    if encrypted:
        writer.encrypt("synthetic-test-only")
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


class PdfParserTests(unittest.TestCase):
    def assert_parse_error(self, code, data):
        with self.assertRaises(ParseError) as caught:
            parse_pdf(data)
        self.assertEqual(caught.exception.code, code)
        self.assertEqual(str(caught.exception), code)

    def test_extract_and_normalize_synthetic_fixture(self):
        report = parse_pdf(synthetic_pdf(
            [*HEADER, "Report date: 2026-06-30"], ["Lender:   Synthetic Lender  ",
             "Account type: credit card", "Credit limit: 1000.50", "Current balance: 0"],
        ))
        self.assertIsInstance(report, CreditReport)
        self.assertIn("Synthetic", report.bureau_name)
        self.assertEqual(report.report_date, date(2026, 6, 30))
        account, = report.credit_accounts
        self.assertEqual(account.lender_name, "Synthetic Lender")
        self.assertEqual(account.credit_limit, Decimal("1000.50"))
        self.assertEqual(account.current_balance, 0)
        self.assertIsNone(account.overdue_amount)
        self.assertIsNone(account.payment_records)
        self.assertIsNone(report.report_score)
        self.assertIsNone(report.credit_enquiries)

    def test_missing_account_section(self):
        report = parse_pdf(synthetic_pdf([*HEADER, "Report date: 2026-06-30"]))
        self.assertIsNone(report.credit_accounts)

    def test_empty(self):
        for data in (b"", synthetic_pdf()):
            self.assert_parse_error("empty_pdf", data)

    def test_text_free(self):
        self.assert_parse_error("text_free_pdf", synthetic_pdf([]))

    def test_encrypted(self):
        self.assert_parse_error("encrypted_pdf", synthetic_pdf(HEADER, encrypted=True))

    def test_invalid_pdf(self):
        self.assert_parse_error("unreadable_pdf", b"not a PDF")

    def test_unknown_bureau_and_incidental_mentions(self):
        for label in ("Bureau: Unknown", "Please contact TransUnion CIBIL"):
            self.assert_parse_error("unknown_bureau", synthetic_pdf([label]))

    def test_conflicting_bureau_labels(self):
        self.assert_parse_error("ambiguous_bureau", synthetic_pdf(HEADER, ["Bureau: Experian"]))

    def test_unverified_formats(self):
        for bureau in ("TransUnion CIBIL", "Experian", "Equifax", "CRIF High Mark"):
            with self.subTest(bureau=bureau):
                self.assert_parse_error("unsupported_format", synthetic_pdf([f"Bureau: {bureau}"]))

    def test_invalid_extracted_fields(self):
        for lines in (["Current balance: -1"], ["Credit limit: NaN"], ["Report date: invalid"],
                      ["Lender: One", "Lender: Two"], ["Lender:"], ["Unknown: value"]):
            with self.subTest(lines=lines):
                self.assert_parse_error("invalid_report_data", synthetic_pdf([*HEADER, *lines]))
