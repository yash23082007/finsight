"""Create a small synthetic encrypted statement for browser regression tests."""
import sys
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

writer = PdfWriter()
page = writer.add_blank_page(width=612, height=792)
content = DecodedStreamObject()
content.set_data(
    b"BT /F1 12 Tf 50 750 Td (Kotak) Tj "
    b"0 -22 Td (Opening Balance 1000.00) Tj "
    b"0 -22 Td (01/01/2025 UPI/CAFE 100.00 Dr 900.00) Tj "
    b"0 -22 Td (02/01/2025 SALARY 400.00 Cr 1300.00) Tj "
    b"0 -22 Td (Closing Balance 1300.00) Tj ET"
)
font = DictionaryObject({
    NameObject("/Type"): NameObject("/Font"),
    NameObject("/Subtype"): NameObject("/Type1"),
    NameObject("/BaseFont"): NameObject("/Helvetica"),
})
page[NameObject("/Resources")] = DictionaryObject({
    NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})
})
page[NameObject("/Contents")] = content
writer.encrypt("example")
with open(sys.argv[1], "xb") as output:
    writer.write(output)
