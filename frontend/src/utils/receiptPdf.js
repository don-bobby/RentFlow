// Builds a one-page payment receipt as a PDF Blob, mirroring the on-screen receipt.
// Used by the Android app, where window.print() does nothing: the PDF goes through
// downloadBlob() -> share sheet (Save to Files, WhatsApp, Gmail...).
import jsPDF from 'jspdf';

// jsPDF's built-in fonts only cover Latin-1, so emoji / odd symbols are dropped.
const clean = (v) => String(v ?? '—')
  .replace(/[^\x20-\x7E\u00A0-\u00FF–—‘’“”•…]/g, '')
  .replace(/\s+/g, ' ')
  .trim() || '—';

const GREEN = [27, 107, 69];
const MUTED = [107, 114, 128];
const INK   = [26, 26, 26];

// args: { receiptNo, dateStr, grandTotal, details: [[label, value]], lines: [{ label, amount }],
//         subtotals: [{ label, amount }] | [], balanceText, balanceOwing }
export function buildReceiptPdf({ receiptNo, dateStr, grandTotal, details, lines, subtotals = [], balanceText, balanceOwing }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a5' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 32;
  let y = 0;

  const ensure = (h) => { if (y + h > H - 50) { doc.addPage(); y = M; } };
  const pair = (label, value, opts = {}) => {
    ensure(18);
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.setFontSize(opts.size || 10);
    doc.setTextColor(...(opts.mutedLabel ? MUTED : INK));
    doc.text(clean(label), M, y);
    doc.setTextColor(...(opts.valueColor || INK));
    doc.setFont('helvetica', 'bold');
    doc.text(clean(value), W - M, y, { align: 'right' });
    y += opts.gap || 17;
  };

  // Header band
  doc.setFillColor(...GREEN);
  doc.rect(0, 0, W, 92, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('RentFlow', M, 34);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text('OFFICIAL PAYMENT RECEIPT', M, 48);
  doc.setFontSize(8); doc.text('Receipt No.', M, 70);
  doc.text('Date', W - M, 70, { align: 'right' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
  doc.text(clean(receiptNo), M, 83);
  doc.text(clean(dateStr), W - M, 83, { align: 'right' });
  y = 124;

  // Amount
  doc.setTextColor(21, 128, 61); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
  doc.text('PAID', W / 2, y, { align: 'center' });
  doc.setFontSize(26);
  doc.text(clean(grandTotal), W / 2, y + 30, { align: 'center' });
  y += 56;

  // Parties box
  const boxH = details.length * 17 + 14;
  doc.setFillColor(249, 250, 251); doc.setDrawColor(229, 231, 235);
  doc.roundedRect(M - 8, y - 14, W - 2 * M + 16, boxH, 6, 6, 'FD');
  details.forEach(([k, v]) => pair(k, v, { mutedLabel: true }));
  y += 10;

  // Line items
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
  doc.text('DETAILS', M, y); y += 8;
  doc.setDrawColor(229, 231, 235); doc.line(M, y, W - M, y); y += 16;
  lines.forEach(l => pair(l.label, l.amount));
  subtotals.forEach(s => pair(s.label, s.amount, { mutedLabel: true, size: 9, gap: 15 }));
  y += 2;
  pair('Total paid', grandTotal, { bold: true, size: 12, valueColor: [22, 163, 74], gap: 22 });

  if (balanceText) {
    ensure(30);
    doc.setFillColor(...(balanceOwing ? [254, 242, 242] : [240, 253, 244]));
    doc.roundedRect(M - 8, y - 12, W - 2 * M + 16, 24, 5, 5, 'F');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.setTextColor(...(balanceOwing ? [185, 28, 28] : [21, 128, 61]));
    doc.text('Rent balance after this payment', M, y + 3);
    doc.setFont('helvetica', 'bold');
    doc.text(clean(balanceText), W - M, y + 3, { align: 'right' });
    y += 30;
  }

  // Footer
  ensure(60);
  y += 8;
  doc.setDrawColor(209, 213, 219); doc.setLineDashPattern([3, 3], 0); doc.line(M, y, W - M, y); doc.setLineDashPattern([], 0);
  y += 18;
  doc.setTextColor(55, 65, 81); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text('Thank you for your payment!', W / 2, y, { align: 'center' });
  doc.setTextColor(...MUTED); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
  doc.text('This is a computer-generated receipt and is valid without a signature.', W / 2, y + 14, { align: 'center' });
  doc.text(`${clean(receiptNo)} - Generated ${new Date().toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}`, W / 2, y + 25, { align: 'center' });

  return doc.output('blob');
}
