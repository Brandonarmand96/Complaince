import { Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun, type ParagraphChild } from 'docx';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

export type Row = Record<string, unknown>;
type Node = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: Array<{ type: string; attrs?: Record<string, unknown> }>; content?: Node[] };

/** Stops a spreadsheet from running a value as a formula. */
export function safeCell(value: unknown) {
  const text = value == null ? '' : value instanceof Date ? value.toISOString().slice(0, 10) : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /^[=+@\-\t\r]/.test(text) ? `'${text}` : text;
}
/** The built-in PDF fonts cover Western European text only. */
// eslint-disable-next-line no-control-regex -- tabs and line breaks are meant to stay
const printable = (value: string) => value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x09\x0a\x20-\x7e\xa0-\xff–—•…€]/g, '?');
export const readable = (value: unknown) => value == null || value === '' ? '-' : value instanceof Date ? value.toISOString().slice(0, 10) : typeof value === 'string' && /^[A-Z][A-Z_]+$/.test(value) ? value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ') : String(value);

function finish(document: PDFKit.PDFDocument, footer: string) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    document.on('data', chunk => chunks.push(chunk as Buffer));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
    const pages = document.bufferedPageRange();
    for (let index = 0; index < pages.count; index++) {
      document.switchToPage(index);
      const bottom = document.page.margins.bottom;
      document.page.margins.bottom = 0;
      document.font('Helvetica').fontSize(8).fillColor('#4b5a70').text(printable(`${footer}   Page ${index + 1} of ${pages.count}`), 40, document.page.height - 28, { lineBreak: false });
      document.page.margins.bottom = bottom;
    }
    document.end();
  });
}

export function tablePdf(input: { title: string; organization?: string; subtitle?: string; summary?: Array<[string, string]>; rows: Row[]; now?: Date; color?: string | null; logo?: string | null }) {
  const document = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40, bufferPages: true, info: { Title: input.title } });
  const now = input.now ?? new Date();
  const width = document.page.width - 80;
  // pdfkit reads PNG and JPEG only. A picture it cannot read must not stop the report.
  if (input.logo && /^data:image\/(png|jpeg);base64,/.test(input.logo)) try { document.image(Buffer.from(input.logo.split(',')[1], 'base64'), 40 + width - 140, 36, { fit: [140, 44], align: 'right' }); } catch { /* unreadable picture */ }
  document.font('Helvetica-Bold').fontSize(20).fillColor('#14213d').text(printable(input.title), { width: width - 160 });
  if (input.color && /^#[0-9a-f]{6}$/i.test(input.color)) { document.rect(40, document.y + 2, 56, 3).fill(input.color); document.y += 8; }
  document.moveDown(0.2).font('Helvetica').fontSize(10).fillColor('#4b5a70').text(printable([input.organization, input.subtitle, `Made on ${now.toISOString().slice(0, 10)}`].filter(Boolean).join('   ')));
  document.moveDown(0.8);
  for (const [label, value] of input.summary ?? []) document.font('Helvetica-Bold').fontSize(11).fillColor('#14213d').text(printable(`${label}: `), { continued: true }).font('Helvetica').text(printable(value));
  if (input.summary?.length) document.moveDown(0.8);
  const columns = input.rows[0] ? Object.keys(input.rows[0]) : [];
  if (!columns.length) document.font('Helvetica').fontSize(11).fillColor('#14213d').text('There are no records for this report yet.');
  else {
    const weights = columns.map(column => Math.min(40, Math.max(column.length, ...input.rows.slice(0, 100).map(row => readable(row[column]).length), 6)));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const widths = weights.map(weight => weight / total * width);
    const draw = (values: string[], header: boolean) => {
      document.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      const texts = values.map(value => printable(value.slice(0, 600)));
      const height = Math.max(...texts.map((text, index) => document.heightOfString(text, { width: widths[index] - 8 }))) + 8;
      if (document.y + height > document.page.height - 50) { document.addPage(); if (!header) draw(columns, true); document.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9); }
      const top = document.y;
      let left = 40;
      texts.forEach((text, index) => { document.fillColor(header ? '#4b5a70' : '#14213d').text(text, left, top + 4, { width: widths[index] - 8 }); left += widths[index]; });
      document.moveTo(40, top + height).lineTo(40 + width, top + height).lineWidth(header ? 1 : 0.5).strokeColor(header ? '#aab6c6' : '#d9dfe8').stroke();
      document.x = 40;
      document.y = top + height;
    };
    draw(columns, true);
    for (const row of input.rows) draw(columns.map(column => readable(row[column])), false);
  }
  return finish(document, `${input.organization ?? 'ComplyOS'}   Confidential`);
}

export interface PolicyDocument { number: string; title: string; version: number; classification?: string; publishedAt?: string | Date | null; content: unknown }
const plain = (node: Node): string => (node.type === 'hardBreak' ? '\n' : node.text ?? '') + (node.content ?? []).map(plain).join('');
const caption = (policy: PolicyDocument) => [`Version ${policy.version}`, policy.classification && readable(policy.classification), policy.publishedAt ? `Published ${new Date(policy.publishedAt).toISOString().slice(0, 10)}` : 'Not published'].filter(Boolean).join('   ');

export function policyPdf(policy: PolicyDocument) {
  const document = new PDFDocument({ size: 'A4', margin: 56, bufferPages: true, info: { Title: `${policy.number} ${policy.title}` } });
  document.font('Helvetica-Bold').fontSize(22).fillColor('#14213d').text(printable(`${policy.number} ${policy.title}`));
  document.moveDown(0.3).font('Helvetica').fontSize(10).fillColor('#4b5a70').text(printable(caption(policy)));
  document.moveDown(1);
  const inline = (node: Node, options: PDFKit.Mixins.TextOptions = {}) => {
    const parts = (node.content ?? []).filter(part => part.text || part.type === 'hardBreak');
    if (!parts.length) { document.moveDown(0.5); return; }
    parts.forEach((part, index) => {
      const marks = new Set((part.marks ?? []).map(mark => mark.type));
      const href = part.marks?.find(mark => mark.type === 'link')?.attrs?.href;
      const face = marks.has('code') ? 'Courier' : marks.has('bold') ? marks.has('italic') ? 'Helvetica-BoldOblique' : 'Helvetica-Bold' : marks.has('italic') ? 'Helvetica-Oblique' : 'Helvetica';
      document.font(face).fillColor(href ? '#0a5fd0' : '#14213d').text(part.type === 'hardBreak' ? '\n' : printable(part.text ?? ''), { ...options, continued: index < parts.length - 1, link: typeof href === 'string' ? href : null, strike: marks.has('strike') });
    });
  };
  const block = (node: Node, depth = 0) => {
    const left = 56 + depth * 18;
    const width = document.page.width - 56 - left;
    if (node.type === 'heading') { const size = [18, 15, 13, 12, 11, 11][Math.min(6, Number(node.attrs?.level) || 2) - 1]; document.moveDown(0.6).font('Helvetica-Bold').fontSize(size).fillColor('#14213d').text(printable(plain(node)), left, document.y, { width }).moveDown(0.3); }
    else if (node.type === 'paragraph') { document.fontSize(11); document.x = left; inline(node, { width, lineGap: 2 }); document.moveDown(0.5); }
    else if (node.type === 'bulletList' || node.type === 'orderedList') (node.content ?? []).forEach((item, index) => {
      if (document.y > document.page.height - 80) document.addPage();
      const marker = node.type === 'bulletList' ? '•' : `${(Number(node.attrs?.start) || 1) + index}.`;
      const top = document.y;
      document.font('Helvetica').fontSize(11).fillColor('#14213d').text(marker, left, top, { lineBreak: false });
      document.x = left; document.y = top;
      (item.content ?? []).forEach(child => block(child, depth + 1));
    });
    else if (node.type === 'codeBlock') document.font('Courier').fontSize(10).fillColor('#14213d').text(printable(plain(node)), left, document.y, { width }).moveDown(0.5);
    else if (node.type === 'horizontalRule') { document.moveDown(0.4).moveTo(56, document.y).lineTo(document.page.width - 56, document.y).strokeColor('#d9dfe8').stroke().moveDown(0.6); }
    else (node.content ?? []).forEach(child => block(child, node.type === 'blockquote' ? depth + 1 : depth));
  };
  block((policy.content ?? { type: 'doc', content: [] }) as Node);
  return finish(document, `${policy.number}   ${caption(policy)}`);
}

export function policyDocx(policy: PolicyDocument) {
  const runs = (node: Node): ParagraphChild[] => (node.content ?? []).map(part => {
    if (part.type === 'hardBreak') return new TextRun({ break: 1 });
    const marks = new Set((part.marks ?? []).map(mark => mark.type));
    const href = part.marks?.find(mark => mark.type === 'link')?.attrs?.href;
    const run = new TextRun({ text: part.text ?? '', bold: marks.has('bold'), italics: marks.has('italic'), strike: marks.has('strike'), font: marks.has('code') ? 'Consolas' : undefined, style: href ? 'Hyperlink' : undefined });
    return typeof href === 'string' ? new ExternalHyperlink({ link: href, children: [run] }) : run;
  });
  const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
  let lists = 0;
  const blocks = (node: Node, depth = 0): Paragraph[] => {
    if (node.type === 'heading') return [new Paragraph({ heading: levels[Math.min(6, Number(node.attrs?.level) || 2) - 1], children: runs(node) })];
    if (node.type === 'paragraph') return [new Paragraph({ children: runs(node), spacing: { after: 120 }, indent: depth ? { left: depth * 360 } : undefined })];
    if (node.type === 'codeBlock') return plain(node).split('\n').map(line => new Paragraph({ children: [new TextRun({ text: line, font: 'Consolas' })] }));
    if (node.type === 'horizontalRule') return [new Paragraph({ thematicBreak: true })];
    if (node.type === 'bulletList' || node.type === 'orderedList') {
      const instance = lists++;
      return (node.content ?? []).flatMap(item => (item.content ?? []).flatMap((child, index) => index === 0 && child.type === 'paragraph'
        ? [new Paragraph({ children: runs(child), ...(node.type === 'bulletList' ? { bullet: { level: Math.min(depth, 8) } } : { numbering: { reference: 'ordered', level: Math.min(depth, 8), instance } }) })]
        : blocks(child, depth + 1)));
    }
    return (node.content ?? []).flatMap(child => blocks(child, node.type === 'blockquote' ? depth + 1 : depth));
  };
  const document = new Document({
    title: `${policy.number} ${policy.title}`, creator: 'ComplyOS',
    numbering: { config: [{ reference: 'ordered', levels: Array.from({ length: 9 }, (_, level) => ({ level, format: 'decimal' as const, text: `%${level + 1}.`, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{ children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`${policy.number} ${policy.title}`)] }), new Paragraph({ children: [new TextRun({ text: caption(policy), color: '4b5a70' })], spacing: { after: 240 } }), ...blocks((policy.content ?? { type: 'doc' }) as Node)] }],
  });
  return Packer.toBuffer(document);
}

export async function writeWorkbook(rows: Row[], sheetName = 'Export') {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
  const keys = rows[0] ? Object.keys(rows[0]) : [];
  sheet.columns = keys.map(key => ({ header: key, key, width: Math.min(50, Math.max(12, key.length + 2, ...rows.slice(0, 200).map(row => String(row[key] ?? '').length + 2))) }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const row of rows) sheet.addRow(Object.fromEntries(keys.map(key => [key, typeof row[key] === 'number' ? row[key] : safeCell(row[key])])));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
export async function readWorkbook(data: Buffer, sheetName?: string, maxRows = 5000) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data as unknown as ArrayBuffer);
  const sheet = sheetName ? workbook.getWorksheet(sheetName) : workbook.worksheets[0];
  if (!sheet) throw new Error(sheetName ? `Sheet "${sheetName}" was not found.` : 'The workbook has no sheets.');
  if (sheet.rowCount - 1 > maxRows) throw new Error(`The sheet has more than ${maxRows} rows.`);
  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, column) => { headers[column] = cell.text.trim(); });
  const rows: Row[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const value: Row = {};
    headers.forEach((header, column) => { const cell = row.getCell(column); if (header) value[header] = cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text.trim(); });
    if (Object.values(value).some(Boolean)) rows.push(value);
  });
  return rows;
}
