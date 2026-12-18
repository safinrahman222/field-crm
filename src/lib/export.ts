/**
 * Client-side export helpers (REP-08, ADM-10).
 *
 * Excel/CSV via SheetJS community edition; PDF via jsPDF + autoTable. All work
 * on data already loaded and filtered, so the exported file reflects exactly
 * the applied filters. A role check (`canExport`) happens in the UI before
 * these functions are called; the audit entry is written by the caller.
 */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ReportTable } from '../types/domain';
import { AppError } from './errors';
import { buildXlsx } from './xlsxWriter';

/** Build a safe filename from a base name and the current date. */
function fileName(base: string, extension: string): string {
  const stamp = new Date().toISOString().slice(0, 10);
  const safe = base.replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/-+/g, '-');
  return `${safe}-${stamp}.${extension}`;
}

/** Trigger a browser download from a Blob. */
function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Convert a report table into an array-of-arrays including a header row. */
function toMatrix(table: ReportTable): (string | number | boolean | null)[][] {
  return [
    table.columns,
    ...table.rows.map((row) => table.columns.map((column) => row[column] ?? null)),
  ];
}

/** Export to an .xlsx workbook (one sheet named "Report"). */
export function toExcel(table: ReportTable, baseName = 'report'): void {
  try {
    if (table.rows.length > 10000) throw new Error('Too many rows');
    // Dependency-free XLSX writer — see lib/xlsxWriter.ts for rationale.
    const matrix = toMatrix(table);
    const workbook = buildXlsx(table.columns, matrix.slice(1));
    downloadBlob(workbook, fileName(baseName, 'xlsx'));
  } catch (error) {
    throw new AppError('EXP_001', {
      message: error instanceof Error && error.message === 'Too many rows'
        ? 'Too many rows to export. Apply filters to reduce the result set below 10,000 rows.'
        : undefined,
    });
  }
}

/** Export to CSV — zero-dependency fallback that opens in Excel. */
export function toCsv(table: ReportTable, baseName = 'report'): void {
  try {
    const escape = (value: string | number | boolean | null): string => {
      if (value == null) return '';
      let text = String(value);
      // CSV formula-injection guard (BUG-009): spreadsheet apps execute cells that
      // begin with = + - @ (and tab/CR can hide a leading trigger). Prefix string
      // cells with an apostrophe so they render as literal text. Numbers/booleans
      // are emitted by our own code and are never user-typed, so leave them alone.
      if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
      }
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = toMatrix(table).map((row) => row.map(escape).join(','));
    // BOM helps Excel detect UTF-8 for international names.
    downloadBlob(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      fileName(baseName, 'csv'));
  } catch {
    throw new AppError('EXP_001');
  }
}

/** Export to a formatted PDF with the applied filters printed in the header. */
export function toPdf(table: ReportTable, baseName = 'report'): void {
  try {
    if (table.rows.length > 5000) {
      throw new Error('Too many rows');
    }
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(14);
    doc.text('Field Employee CRM — Report', 40, 40);
    doc.setFontSize(9);
    const filterText = Object.entries(table.filters)
      .map(([key, value]) => `${key}: ${value}`)
      .join('   |   ');
    doc.text(filterText || 'No filters applied', 40, 58);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 72);

    autoTable(doc, {
      head: [table.columns],
      body: table.rows.map((row) => table.columns.map((column) => {
        const value = row[column];
        return value == null ? '' : String(value);
      })),
      startY: 88,
      styles: { fontSize: 8, cellPadding: 4, overflow: 'linebreak' },
      headStyles: { fillColor: [29, 78, 216], textColor: 255 },
      alternateRowStyles: { fillColor: [244, 247, 255] },
      margin: { left: 40, right: 40 },
    });
    doc.save(fileName(baseName, 'pdf'));
  } catch (error) {
    throw new AppError('EXP_001', {
      message: error instanceof Error && error.message === 'Too many rows'
        ? 'Too many rows to export as PDF. Apply filters to reduce the result set below 5,000 rows.'
        : undefined,
    });
  }
}
