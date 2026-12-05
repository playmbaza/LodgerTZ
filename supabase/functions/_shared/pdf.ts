// Minimal, dependency-free PDF builder for INTERNAL-ONLY LodgeLedger receipts.
// Produces a single-page PDF with Helvetica text lines. This is explicitly NOT
// a fiscal receipt: official receipts can only be issued by certified TRA
// EFD/VFD devices which are not integrated.

export type ReceiptLine = { text: string; size?: number; bold?: boolean };

const escapePdfText = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const fontReference = (bold: boolean): string => (bold ? "/F2" : "/F1");

const buildContentStream = (lines: ReceiptLine[]): string => {
  const commands: string[] = ["BT"];
  let y = 800;
  for (const line of lines) {
    const size = line.size ?? 11;
    commands.push(`${fontReference(line.bold ?? false)} ${size} Tf`);
    commands.push(`1 0 0 1 56 ${y} Tm`);
    commands.push(`(${escapePdfText(line.text)}) Tj`);
    y -= Math.max(size + 8, 18);
  }
  commands.push("ET");
  return commands.join(" ");
};

export const buildReceiptPdf = (lines: ReceiptLine[]): Uint8Array => {
  const content = buildContentStream(lines);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${offset.toString().padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
};
