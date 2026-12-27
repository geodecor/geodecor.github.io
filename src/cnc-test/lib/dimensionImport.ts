import * as XLSX from 'xlsx';
import { CncPart } from '../types/cnc';
import { calculateDimensionStats, DimensionUnit } from './dimensionStats';

export interface ImportedDimensionRow {
  id: string;
  selected: boolean;
  length: string;
  width: string;
  qty: string;
  unit: DimensionUnit;
  label: string;
}

export interface ParsedWorkbookResult {
  sheetNames: string[];
  activeSheet: string;
  rows: ImportedDimensionRow[];
  detectedUnit: DimensionUnit;
  warnings: string[];
}

function makeRowId(prefix = 'imp'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[\s._\-()[\]:;/]+/g, '')
    .trim();
}

function parseLocalizedNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw ?? '')
    .trim()
    .replace(/[^\d.,\-]/g, '');
  if (!str) return null;
  // Handle European/Georgian decimal comma vs thousands separator
  let normalized = str;
  if (str.includes(',') && str.includes('.')) {
    normalized = str.lastIndexOf(',') > str.lastIndexOf('.')
      ? str.replace(/\./g, '').replace(',', '.')
      : str.replace(/,/g, '');
  } else if (str.includes(',')) {
    const parts = str.split(',');
    normalized = parts.length === 2 && parts[1].length <= 3 ? `${parts[0]}.${parts[1]}` : str.replace(/,/g, '');
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function detectUnitFromString(raw: string): DimensionUnit | null {
  const text = raw.toLowerCase();
  if (/(?:მმ|\bmm\b|мм)/i.test(text)) return 'mm';
  if (/(?:სმ|\bcm\b|см)/i.test(text)) return 'cm';
  if (/(?:\d\s*(?:მ|m|м)(?=$|[\s.,;:/\-—–×*x]))/i.test(text)) return 'm';
  return null;
}

function detectHeaderColumnRoles(headers: unknown[]): {
  isHeader: boolean;
  lengthIdx: number;
  widthIdx: number;
  sizeIdx: number;
  qtyIdx: number;
  labelIdx: number;
  noteIdx: number;
  unitHint: DimensionUnit | null;
} {
  let lengthIdx = -1;
  let widthIdx = -1;
  let sizeIdx = -1;
  let qtyIdx = -1;
  let labelIdx = -1;
  let noteIdx = -1;
  let unitHint: DimensionUnit | null = null;
  let score = 0;

  headers.forEach((cell, idx) => {
    const rawStr = String(cell ?? '').trim();
    const norm = normalizeHeader(cell);
    if (!norm) return;

    const u = detectUnitFromString(rawStr);
    if (u && !unitHint) unitHint = u;

    // Combined dimension column (e.g. "ზომა", "size", "размер")
    if (
      sizeIdx === -1 &&
      (norm.includes('ზომ') || norm === 'size' || norm.includes('dimension') || norm === 'dim' || norm.includes('размер') || norm.includes('габарит'))
    ) {
      sizeIdx = idx;
      score += 2;
      return;
    }

    // Length / Height column
    if (
      lengthIdx === -1 &&
      (norm.includes('სიგრძ') ||
        norm.includes('სიმაღლ') ||
        norm.includes('length') ||
        norm.includes('height') ||
        norm === 'h' ||
        norm === 'l' ||
        norm.includes('длина') ||
        norm.includes('высота'))
    ) {
      lengthIdx = idx;
      score += 2;
      return;
    }

    // Width column
    if (
      widthIdx === -1 &&
      (norm.includes('სიგან') ||
        norm.includes('width') ||
        norm === 'w' ||
        norm.includes('ширина'))
    ) {
      widthIdx = idx;
      score += 2;
      return;
    }

    // Quantity column
    if (
      qtyIdx === -1 &&
      (norm.includes('რაოდ') ||
        norm.includes('ცალ') ||
        norm === 'ც' ||
        norm.includes('qty') ||
        norm.includes('quant') ||
        norm.includes('count') ||
        norm === 'pcs' ||
        norm.includes('кол') ||
        norm === 'шт')
    ) {
      qtyIdx = idx;
      score += 2;
      return;
    }

    // Label / Part Name column
    if (
      labelIdx === -1 &&
      (norm.includes('დასახელ') ||
        norm.includes('სახელ') ||
        norm.includes('დეტალ') ||
        norm.includes('name') ||
        norm.includes('label') ||
        norm.includes('part') ||
        norm.includes('назван') ||
        norm.includes('детал') ||
        norm.includes('наимен'))
    ) {
      labelIdx = idx;
      score += 1;
      return;
    }

    // Note / Description column
    if (
      noteIdx === -1 &&
      (norm.includes('შენიშვ') ||
        norm.includes('აღწერ') ||
        norm.includes('კომენტ') ||
        norm.includes('note') ||
        norm.includes('desc') ||
        norm.includes('примеч') ||
        norm.includes('коммент'))
    ) {
      noteIdx = idx;
      score += 1;
    }
  });

  const hasDimensionRole = sizeIdx !== -1 || (lengthIdx !== -1 && widthIdx !== -1) || lengthIdx !== -1;
  return {
    isHeader: hasDimensionRole && score >= 2,
    lengthIdx,
    widthIdx,
    sizeIdx,
    qtyIdx,
    labelIdx,
    noteIdx,
    unitHint,
  };
}

function unitMetersToRawValue(meters: number, unit: DimensionUnit): string {
  const value = unit === 'mm' ? meters * 1000 : unit === 'cm' ? meters * 100 : meters;
  if (!Number.isFinite(value) || value <= 0) return '';
  if (unit === 'mm') return String(Math.round(value * 10) / 10);
  if (unit === 'cm') return String(Math.round(value * 100) / 100);
  return String(Math.round(value * 1000) / 1000);
}

function extractLabelFromRawLine(rawLine: string): string {
  // Strip leading bullet/index like "1.", "1)", "[1]" and strip the dimension expression itself
  const cleaned = rawLine
    .replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '')
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:მმ|mm|სმ|cm|მ|m)?\s*(?:[xXхХხ×*✕])\s*(\d+(?:[.,]\d+)?)(?:\s*[xXхХხ×*✕]\s*\d+(?:[.,]\d+)?)?(?:\s*(?:მმ|mm|სმ|cm|მ|m))?/gi, ' ')
    .replace(/(?:[—–\-:=,/]|[*xXхХხ×])\s*\d{1,5}\s*(?:ცალი|ც\.?|pcs?|шт\.?)?/gi, ' ')
    .replace(/\b\d{1,5}\s*(?:ცალი|ც\.?|pcs?|шт\.?)/gi, ' ')
    .replace(/^[\s—–\-:=,;/|()]+|[\s—–\-:=,;/|()]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned.slice(0, 60);
}

export function parseFreeTextDimensions(
  text: string,
  defaultUnit: DimensionUnit,
): ImportedDimensionRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return [];

  const stats = calculateDimensionStats(lines, [], defaultUnit);
  return stats.items.map((item) => {
    const u = item.unitUsed || defaultUnit;
    return {
      id: makeRowId('txt'),
      selected: true,
      length: unitMetersToRawValue(item.lengthM, u),
      width: item.isLinearOnly ? '' : unitMetersToRawValue(item.widthM, u),
      qty: String(Math.max(1, Math.round(item.qty || 1))),
      unit: u,
      label: extractLabelFromRawLine(item.rawLabel),
    };
  });
}

function parseMatrixRows(
  matrix: unknown[][],
  defaultUnit: DimensionUnit,
): { rows: ImportedDimensionRow[]; detectedUnit: DimensionUnit; warnings: string[] } {
  const warnings: string[] = [];
  const rows: ImportedDimensionRow[] = [];

  // Look for a header row in the first 12 non-empty rows
  let headerRowIdx = -1;
  let headerInfo = detectHeaderColumnRoles([]);
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const candidate = matrix[i] || [];
    const info = detectHeaderColumnRoles(candidate);
    if (info.isHeader) {
      headerRowIdx = i;
      headerInfo = info;
      break;
    }
  }

  const activeUnit: DimensionUnit = headerInfo.unitHint || defaultUnit;

  if (headerRowIdx !== -1) {
    for (let i = headerRowIdx + 1; i < matrix.length; i++) {
      const cells = matrix[i] || [];
      if (cells.every((c) => String(c ?? '').trim() === '')) continue;

      const labelParts: string[] = [];
      if (headerInfo.labelIdx !== -1) {
        const v = String(cells[headerInfo.labelIdx] ?? '').trim();
        if (v) labelParts.push(v);
      }
      if (headerInfo.noteIdx !== -1 && headerInfo.noteIdx !== headerInfo.labelIdx) {
        const v = String(cells[headerInfo.noteIdx] ?? '').trim();
        if (v) labelParts.push(v);
      }
      const label = labelParts.join(' · ').slice(0, 80);

      // Ignore obvious totals/summary rows
      const joinedLower = cells.map((c) => String(c ?? '').toLowerCase()).join(' ');
      if (/^(?:ჯამი|სულ|total|sum|итого)\b/.test(label.toLowerCase())) continue;

      if (headerInfo.sizeIdx !== -1) {
        const sizeText = String(cells[headerInfo.sizeIdx] ?? '').trim();
        if (!sizeText) continue;
        const parsed = parseFreeTextDimensions(sizeText, activeUnit);
        if (parsed.length > 0) {
          const explicitQty =
            headerInfo.qtyIdx !== -1 ? parseLocalizedNumber(cells[headerInfo.qtyIdx]) : null;
          parsed.forEach((p) => {
            rows.push({
              ...p,
              qty:
                explicitQty && explicitQty > 0
                  ? String(Math.max(1, Math.round(explicitQty)))
                  : p.qty,
              label: label || p.label,
            });
          });
        }
        continue;
      }

      const rawLen = headerInfo.lengthIdx !== -1 ? cells[headerInfo.lengthIdx] : null;
      const rawWid = headerInfo.widthIdx !== -1 ? cells[headerInfo.widthIdx] : null;
      const rawQty = headerInfo.qtyIdx !== -1 ? cells[headerInfo.qtyIdx] : null;

      const lenNum = parseLocalizedNumber(rawLen);
      const widNum = rawWid !== null ? parseLocalizedNumber(rawWid) : null;
      const qtyNum = rawQty !== null ? parseLocalizedNumber(rawQty) : null;

      if (lenNum && lenNum > 0) {
        const rowUnit = detectUnitFromString(`${rawLen ?? ''} ${rawWid ?? ''} ${joinedLower}`) || activeUnit;
        rows.push({
          id: makeRowId('xls'),
          selected: true,
          length: String(lenNum),
          width: widNum && widNum > 0 ? String(widNum) : '',
          qty: qtyNum && qtyNum > 0 ? String(Math.min(10000, Math.round(qtyNum))) : '1',
          unit: rowUnit,
          label,
        });
      }
    }
  } else {
    // Headerless fallback: handle both free-text lines and plain numeric columns ([L, W, qty] or [label, L, W, qty])
    for (let i = 0; i < matrix.length; i++) {
      const cells = (matrix[i] || []).map((c) => String(c ?? '').trim());
      const nonEmpty = cells.filter((c) => c.length > 0);
      if (nonEmpty.length === 0) continue;

      const joined = nonEmpty.join(' ');
      if (/[xXхХხ×*✕]/.test(joined)) {
        const parsed = parseFreeTextDimensions(joined, activeUnit);
        if (parsed.length > 0) {
          rows.push(...parsed);
          continue;
        }
      }

      // Check numeric columns like [1200, 600, 4] or [კარი, 2000, 800, 2]
      const numericCols: Array<{ idx: number; val: number }> = [];
      const textCols: string[] = [];
      nonEmpty.forEach((cell, idx) => {
        const n = parseLocalizedNumber(cell);
        if (n !== null && n > 0 && /^[\d.,\s]+(?:მმ|mm|სმ|cm|მ|m|ც\.?|ცალი|pcs?)?$/i.test(cell)) {
          numericCols.push({ idx, val: n });
        } else {
          textCols.push(cell);
        }
      });

      if (numericCols.length >= 2) {
        const lenVal = numericCols[0].val;
        const widVal = numericCols[1].val;
        const qtyVal = numericCols.length >= 3 && numericCols[2].val <= 5000 ? Math.max(1, Math.round(numericCols[2].val)) : 1;
        const rowUnit = detectUnitFromString(joined) || activeUnit;
        rows.push({
          id: makeRowId('xls'),
          selected: true,
          length: String(lenVal),
          width: String(widVal),
          qty: String(qtyVal),
          unit: rowUnit,
          label: textCols.join(' ').slice(0, 60),
        });
      }
    }
  }

  if (rows.length === 0) {
    warnings.push('ამ ფურცელზე ზომები ვერ მოიძებნა. შეამოწმეთ სვეტები ან ჩასვით ტექსტი ხელით.');
  }

  return { rows, detectedUnit: activeUnit, warnings };
}

export async function parseSpreadsheetFile(
  file: File,
  defaultUnit: DimensionUnit,
  sheetNameOverride?: string,
): Promise<ParsedWorkbookResult> {
  const lowerName = file.name.toLowerCase();

  // Plain text / TSV / CSV with UTF-8 Georgian text support
  if (lowerName.endsWith('.txt')) {
    const text = await file.text();
    const rows = parseFreeTextDimensions(text, defaultUnit);
    return {
      sheetNames: ['TXT'],
      activeSheet: 'TXT',
      rows,
      detectedUnit: defaultUnit,
      warnings: rows.length === 0 ? ['ტექსტურ ფაილში ზომები ვერ მოიძებნა.'] : [],
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    return {
      sheetNames: [],
      activeSheet: '',
      rows: [],
      detectedUnit: defaultUnit,
      warnings: ['ფაილი ცარიელია.'],
    };
  }

  const activeSheet =
    sheetNameOverride && sheetNames.includes(sheetNameOverride)
      ? sheetNameOverride
      : sheetNames[0];
  const sheet = workbook.Sheets[activeSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  const { rows, detectedUnit, warnings } = parseMatrixRows(matrix, defaultUnit);
  return {
    sheetNames,
    activeSheet,
    rows,
    detectedUnit,
    warnings,
  };
}

export function formatRowAsDimensionNote(row: ImportedDimensionRow, refNum: number | null): string {
  const len = row.length.trim().replace(',', '.');
  const wid = row.width.trim().replace(',', '.');
  const qtyNum = Math.max(1, Math.round(Number(row.qty) || 1));
  const unitSuffix = row.unit === 'mm' ? '' : ` ${row.unit === 'cm' ? 'სმ' : 'მ'}`;
  const labelPrefix = row.label.trim() ? `${row.label.trim()} ` : '';
  const body = wid
    ? `${labelPrefix}${len}×${wid}${unitSuffix} = ${qtyNum} ც.`
    : `${labelPrefix}${len}${unitSuffix} = ${qtyNum} ც.`;
  const trimmed = body.slice(0, 132);
  return refNum && refNum >= 1 && refNum <= 16 ? `[${refNum}] ${trimmed}` : trimmed;
}

export function convertRowToMm(valueStr: string, unit: DimensionUnit): number {
  const num = parseLocalizedNumber(valueStr);
  if (!num || num <= 0) return 0;
  if (unit === 'cm') return Math.round(num * 10);
  if (unit === 'm') return Math.round(num * 1000);
  return Math.round(num);
}

export function importedRowToPart(row: ImportedDimensionRow, index: number): CncPart | null {
  const wMm = convertRowToMm(row.length, row.unit);
  const hMm = convertRowToMm(row.width, row.unit);
  if (wMm <= 0 || hMm <= 0) return null;
  const qty = Math.min(1000, Math.max(1, Math.round(Number(row.qty) || 1)));
  return {
    id: makeRowId('pt'),
    label: (row.label.trim() || `დეტალი ${index + 1}`).slice(0, 120),
    widthMm: Math.min(6000, Math.max(1, Math.max(wMm, hMm))),
    heightMm: Math.min(6000, Math.max(1, Math.min(wMm, hMm))),
    qty,
    note: '',
  };
}

/**
 * Compresses large smartphone photos client-side before sending to /api/extract-dimensions.
 * PDFs and GIFs are forwarded as-is.
 */
export async function prepareFileForOcr(
  file: File,
): Promise<{ mimeType: string; base64Data: string }> {
  const maxBytes = 6.8 * 1024 * 1024;

  const isCompressibleImage =
    file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp';

  if (isCompressibleImage) {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1800;
      let targetW = bitmap.width;
      let targetH = bitmap.height;
      if (Math.max(targetW, targetH) > maxDim) {
        const ratio = maxDim / Math.max(targetW, targetH);
        targetW = Math.max(1, Math.round(targetW * ratio));
        targetH = Math.max(1, Math.round(targetH * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        bitmap.close();
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        const base64Data = dataUrl.split(',')[1] || '';
        return { mimeType: 'image/jpeg', base64Data };
      }
      bitmap.close();
    } catch {
      // Fall back to direct file read below
    }
  }

  if (file.size > maxBytes) {
    throw new Error('ფაილი ძალიან დიდია (მაქს. 7 MB).');
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('ფაილის წაკითხვა ვერ მოხერხდა.'));
    reader.readAsDataURL(file);
  });

  const mimeType =
    file.type ||
    (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
  return { mimeType, base64Data };
}
