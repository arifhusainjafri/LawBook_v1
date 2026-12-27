import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { jsPDF } from 'jspdf';
import type { VerifiedCitation } from '../src/types.ts';

export async function generateDocxExport(params: {
  title: string;
  caseTitle: string;
  content: string;
  citations: VerifiedCitation[];
  gaps?: string[];
}): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      text: params.title,
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Matter: ${params.caseTitle}`, italics: true, color: '555555' }),
        new TextRun({ text: `   |   Exported: ${new Date().toISOString().slice(0, 10)}`, italics: true, color: '555555' }),
      ],
      spacing: { after: 280 },
    }),
  ];

  const lines = params.content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      children.push(new Paragraph({ text: '', spacing: { after: 100 } }));
      continue;
    }
    if (trimmed.startsWith('### ')) {
      children.push(new Paragraph({ text: trimmed.slice(4), heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 100 } }));
    } else if (trimmed.startsWith('## ')) {
      children.push(new Paragraph({ text: trimmed.slice(3), heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 } }));
    } else {
      children.push(
        new Paragraph({
          text: trimmed.replace(/\*\*/g, ''),
          spacing: { after: 90 },
        })
      );
    }
  }

  if (params.gaps && params.gaps.length > 0) {
    children.push(new Paragraph({ text: 'Unresolved Gaps & Review Notes', heading: HeadingLevel.HEADING_2, spacing: { before: 260, after: 100 } }));
    for (const gap of params.gaps) {
      children.push(new Paragraph({ text: `• ${gap}`, spacing: { after: 60 } }));
    }
  }

  if (params.citations.length > 0) {
    children.push(new Paragraph({ text: 'Verified Source References', heading: HeadingLevel.HEADING_2, spacing: { before: 260, after: 100 } }));
    for (const cit of params.citations) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `[${cit.index}] ${cit.documentTitle} (v${cit.version}, Page ${cit.pageNumber}) — `, bold: true }),
            new TextRun({ text: `"${cit.quote}"`, italics: true }),
          ],
          spacing: { after: 90 },
        })
      );
    }
  }

  const doc = new Document({ sections: [{ children }] });
  return Buffer.from(await Packer.toBuffer(doc));
}

export function generatePdfExport(params: {
  title: string;
  caseTitle: string;
  content: string;
  citations: VerifiedCitation[];
  gaps?: string[];
}): Buffer {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  let y = 56;

  const ensureSpace = (needed: number) => {
    if (y + needed > pdf.internal.pageSize.getHeight() - 56) {
      pdf.addPage();
      y = 56;
    }
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  const titleLines = pdf.splitTextToSize(params.title, width);
  pdf.text(titleLines, margin, y);
  y += titleLines.length * 22;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(100);
  pdf.text(`Matter: ${params.caseTitle}   |   LawBook AI Export   |   ${new Date().toISOString().slice(0, 10)}`, margin, y);
  y += 24;
  pdf.setTextColor(34);
  pdf.setDrawColor(230);
  pdf.line(margin, y - 8, margin + width, y - 8);

  pdf.setFontSize(10.5);
  const cleanBody = params.content.replace(/\*\*/g, '').replace(/₹/g, 'INR ');
  for (const para of cleanBody.split(/\r?\n/)) {
    const t = para.trim();
    if (!t) {
      y += 8;
      continue;
    }
    const isHeading = t.startsWith('##');
    pdf.setFont('helvetica', isHeading ? 'bold' : 'normal');
    pdf.setFontSize(isHeading ? 12 : 10);
    const wrapped = pdf.splitTextToSize(t.replace(/^#+\s*/, ''), width);
    ensureSpace(wrapped.length * 14 + 6);
    pdf.text(wrapped, margin, y);
    y += wrapped.length * 14 + 4;
  }

  if (params.gaps && params.gaps.length > 0) {
    ensureSpace(36);
    y += 10;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('Unresolved Gaps & Review Notes', margin, y);
    y += 18;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    for (const gap of params.gaps) {
      const lines = pdf.splitTextToSize(`- ${gap.replace(/₹/g, 'INR ')}`, width);
      ensureSpace(lines.length * 13 + 4);
      pdf.text(lines, margin, y);
      y += lines.length * 13 + 4;
    }
  }

  if (params.citations.length > 0) {
    ensureSpace(40);
    y += 14;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('Verified Source References', margin, y);
    y += 18;
    pdf.setFontSize(9.5);
    for (const cit of params.citations) {
      const entry = `[${cit.index}] ${cit.documentTitle} (v${cit.version}, p.${cit.pageNumber}): "${cit.quote.replace(/₹/g, 'INR ')}"`;
      const lines = pdf.splitTextToSize(entry, width);
      ensureSpace(lines.length * 13 + 8);
      pdf.setFont('helvetica', 'normal');
      pdf.text(lines, margin, y);
      y += lines.length * 13 + 6;
    }
  }

  return Buffer.from(pdf.output('arraybuffer'));
}
