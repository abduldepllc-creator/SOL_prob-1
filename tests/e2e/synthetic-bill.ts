/**
 * SYNTHETIC test documents, generated at test time. They are not real bills
 * and do not copy any provider's layout: just "label: value" lines that the
 * generic parser understands. Never replace these with a real bill.
 */

export function syntheticBillLines(month: { label: string }): string[] {
  return [
    "SYNTHETIC TEST BILL - NOT A REAL BILL",
    "Reference No: 07 11234 1234567 U",
    `Bill Month: ${month.label}`,
    "Previous Reading: 10,250",
    "Present Reading: 10,560",
    "Units Consumed: 310",
    "Cost of Electricity: 12,400.00",
    "Fixed Charges: 1,000",
    "Fuel Price Adjustment: 850.50",
    "Qtr Tariff Adj: -320",
    "GST: 2,456.00",
    "TV Fee: 35",
    "Payable Within Due Date: Rs. 16,421.50",
    "Payable After Due Date: Rs. 17,662.00",
  ];
}

/** A one-page PDF with a real text layer (Helvetica), built byte by byte. */
export function buildTextPdf(lines: string[]): Buffer {
  const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const content = ["BT", "/F1 14 Tf", "16 TL", "50 790 Td", ...lines.map((l) => `(${escape(l)}) Tj T*`), "ET"].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** Starts like a PDF (passes the signature check) but cannot be opened: reading fails. */
export function brokenPdf(): Buffer {
  return Buffer.from("%PDF-1.7\nthis is not a valid pdf body\n", "latin1");
}
