import * as XLSX from 'xlsx';
import { clampNum, clampStr, type OrderDoc, type ToolType } from '../types';
import { getTodayIso } from './format';

export interface ParsedInventoryRow {
  type: ToolType;
  name: string;
  qty: number;
  code: string;
  toolId: string;
  specs: string;
  minQty: number;
  sortOrder: number;
}

function normalizeHeader(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function parseQtyCell(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? clampNum(Math.round(val), 0, 100000) : null;
  }
  const raw = String(val ?? '')
    .trim()
    .replace(',', '.');
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return clampNum(Math.round(n), 0, 100000);
}

function parseTwoDimensionalRows(rows: unknown[][]): ParsedInventoryRow[] {
  const bits: ParsedInventoryRow[] = [];
  const collets: ParsedInventoryRow[] = [];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    const headers = row.map(normalizeHeader);

    // Detect GEODECOR side-by-side or single-table headers
    const bitNameCol = headers.findIndex(
      (h) =>
        h === 'ფრეზები' ||
        h === 'ფრეზი' ||
        h === 'დასახელება' ||
        h === 'name' ||
        h === 'ინსტრუმენტი'
    );
    const colletNameCol = headers.findIndex(
      (h) => h === 'ცანგები' || h === 'ცანგა' || h === 'collet' || h === 'collets'
    );

    if (bitNameCol === -1 && colletNameCol === -1) {
      continue;
    }

    // Map Bit section columns (bounded left of colletNameCol if side-by-side)
    let bitQtyCol = -1;
    let bitCodeCol = -1;
    let bitIdCol = -1;
    let bitTypeCol = -1;
    let bitSpecsCol = -1;
    let bitMinCol = -1;

    if (bitNameCol !== -1) {
      const bitSearchEnd =
        colletNameCol > bitNameCol ? colletNameCol : headers.length;
      for (let c = 0; c < bitSearchEnd; c++) {
        const h = headers[c];
        if (bitQtyCol === -1 && (h.includes('რაოდენ') || h === 'qty' || h === 'ნაშთი' || h === 'ცალი')) {
          bitQtyCol = c;
        } else if (bitCodeCol === -1 && (h === 'cod' || h === 'code' || h.includes('კოდ'))) {
          bitCodeCol = c;
        } else if (bitIdCol === -1 && (h === 'id' || h === 'toolid' || h === 'tool id')) {
          bitIdCol = c;
        } else if (bitTypeCol === -1 && (h.includes('ტიპ') || h.includes('კატეგ') || h === 'type')) {
          bitTypeCol = c;
        } else if (bitSpecsCol === -1 && (h.includes('მახას') || h === 'specs')) {
          bitSpecsCol = c;
        } else if (bitMinCol === -1 && (h.includes('მინ') || h === 'minqty')) {
          bitMinCol = c;
        }
      }
    }

    // Map Collet section columns (starting at colletNameCol)
    let colletQtyCol = -1;
    if (colletNameCol !== -1) {
      for (let c = colletNameCol + 1; c < headers.length; c++) {
        const h = headers[c];
        if (
          h.includes('ცანგის ზომ') ||
          h.includes('რაოდენ') ||
          h === 'qty' ||
          h === 'ნაშთი' ||
          h === 'ცალი'
        ) {
          colletQtyCol = c;
          break;
        }
      }
      if (colletQtyCol === -1 && colletNameCol + 1 < headers.length) {
        colletQtyCol = colletNameCol + 1;
      }
    }

    // Read rows below this header until another header row or end of sheet
    for (let dataR = r + 1; dataR < rows.length; dataR++) {
      const dataRow = rows[dataR] || [];
      const dataHeaders = dataRow.map(normalizeHeader);
      const hasPrimaryCol = dataHeaders.some(
        (h) => h === 'ფრეზები' || h === 'ცანგები' || h === 'დასახელება'
      );
      const hasSecondaryCol = dataHeaders.some(
        (h) =>
          h.includes('რაოდენ') ||
          h.includes('ცანგის ზომ') ||
          h === 'cod' ||
          h === 'qty'
      );
      const isNextHeader = hasPrimaryCol && hasSecondaryCol;
      if (isNextHeader) {
        r = dataR - 1;
        break;
      }

      if (bitNameCol !== -1) {
        const rawName = clampStr(String(dataRow[bitNameCol] ?? ''), 200);
        if (rawName) {
          const rawType = bitTypeCol !== -1 ? normalizeHeader(dataRow[bitTypeCol]) : '';
          const inferredType: ToolType =
            rawType.includes('ცანგ') || rawType === 'collet' ? 'collet' : 'bit';
          const parsedQty = bitQtyCol !== -1 ? parseQtyCell(dataRow[bitQtyCol]) : 0;
          const parsedMin = bitMinCol !== -1 ? parseQtyCell(dataRow[bitMinCol]) : null;
          const rawCode = bitCodeCol !== -1 ? clampStr(String(dataRow[bitCodeCol] ?? ''), 60) : '';
          const rawId = bitIdCol !== -1 ? clampStr(String(dataRow[bitIdCol] ?? ''), 40) : '';
          const rawSpecs =
            bitSpecsCol !== -1 ? clampStr(String(dataRow[bitSpecsCol] ?? ''), 300) : '';

          const item: ParsedInventoryRow = {
            type: inferredType,
            name: rawName,
            qty: parsedQty ?? 0,
            code: rawCode,
            toolId: rawId,
            specs: rawSpecs,
            minQty: parsedMin ?? (inferredType === 'bit' ? 3 : 0),
            sortOrder: 0,
          };
          if (inferredType === 'collet') collets.push(item);
          else bits.push(item);
        }
      }

      if (colletNameCol !== -1) {
        const rawColletName = clampStr(String(dataRow[colletNameCol] ?? ''), 200);
        if (rawColletName) {
          const parsedColletQty =
            colletQtyCol !== -1 ? parseQtyCell(dataRow[colletQtyCol]) : 0;
          collets.push({
            type: 'collet',
            name: rawColletName,
            qty: parsedColletQty ?? 0,
            code: '',
            toolId: '',
            specs: `ცანგის ზომა: ${rawColletName}`.slice(0, 300),
            minQty: 0,
            sortOrder: 0,
          });
        }
      }

      if (dataR === rows.length - 1) {
        r = dataR;
      }
    }
  }

  const combined = [...bits, ...collets];
  return combined.map((item, idx) => ({
    ...item,
    sortOrder: idx + 1,
  }));
}

export async function parseInventoryExcelFile(file: File): Promise<ParsedInventoryRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const allItems: ParsedInventoryRow[] = [];
  const seen = new Set<string>();

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    const parsed = parseTwoDimensionalRows(matrix);
    for (const row of parsed) {
      const key = `${row.type}:${row.name.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        allItems.push({ ...row, sortOrder: allItems.length + 1 });
      }
    }
  }

  return allItems;
}

export interface ParsedOrderRow {
  orderNumber?: number;
  year: string;
  clientName: string;
  phone: string;
  email: string;
  items: Array<{
    name: string;
    qty: number;
    rowTotal: number;
    unitPrice?: number;
    isCustom?: boolean;
  }>;
  cncCost: number;
  totalCost: number;
  manualTotal?: boolean;
  createdDate: string;
  confirmed: boolean;
  confirmedDate: string;
  completed: boolean;
  completedDate: string;
  needsInvoice?: boolean;
  taxId?: string;
  note: string;
}

function normOrderText(val: string): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normPhoneDigits(val: string): string {
  return String(val ?? '').replace(/\D/g, '');
}

function buildOrderItemsSignature(items: Array<{ name: string; qty: number }>): string {
  return (items || [])
    .map((it) => `${normOrderText(it.name)}:${Math.round((Number(it.qty) || 0) * 100)}`)
    .filter(Boolean)
    .sort()
    .join('|');
}

function getOrderDedupKeys(
  order: {
    year: string;
    clientName: string;
    phone?: string;
    items: Array<{ name: string; qty: number }>;
    cncCost: number;
    totalCost: number;
    createdDate: string;
  },
  fallbackYear: string
): { strictKey: string; contentKey: string } {
  const safeYear = /^\d{4}$/.test(order.year) ? order.year : fallbackYear;
  const normName = normOrderText(order.clientName) || 'დამკვეთი';
  const totalCents = Math.round((Number(order.totalCost) || 0) * 100);
  const cncCents = Math.round((Number(order.cncCost) || 0) * 100);
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(order.createdDate)
    ? order.createdDate
    : '';
  const phoneDigits = normPhoneDigits(order.phone || '');
  const itemsSig = buildOrderItemsSignature(order.items);

  return {
    strictKey: `${safeYear}|${normName}|${safeDate}|${totalCents}`,
    contentKey: `${safeYear}|${normName}|${phoneDigits}|${cncCents}|${totalCents}|${itemsSig}`,
  };
}

export function partitionExcelOrderRows(
  rows: ParsedOrderRow[],
  existingOrders: OrderDoc[],
  fallbackYear: string
): {
  newRows: ParsedOrderRow[];
  duplicateIndexes: Set<number>;
  duplicateCount: number;
} {
  const seenStrictKeys = new Set<string>();
  const seenContentKeys = new Set<string>();

  for (const ord of existingOrders) {
    if (ord.deletedAt) continue;
    const { strictKey, contentKey } = getOrderDedupKeys(ord, fallbackYear);
    seenStrictKeys.add(strictKey);
    seenContentKeys.add(contentKey);
  }

  const newRows: ParsedOrderRow[] = [];
  const duplicateIndexes = new Set<number>();

  rows.forEach((row, idx) => {
    const { strictKey, contentKey } = getOrderDedupKeys(row, fallbackYear);
    if (seenStrictKeys.has(strictKey) || seenContentKeys.has(contentKey)) {
      duplicateIndexes.add(idx);
      return;
    }
    seenStrictKeys.add(strictKey);
    seenContentKeys.add(contentKey);
    newRows.push(row);
  });

  return {
    newRows,
    duplicateIndexes,
    duplicateCount: duplicateIndexes.size,
  };
}

function parseMoneyCell(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? Math.max(0, Number(val.toFixed(2))) : 0;
  }
  let cleaned = String(val ?? '')
    .replace(/[₾\u00a0\s]/g, '')
    .trim();
  if (!cleaned) return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    // Whichever separator appears last is the decimal separator
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const parts = cleaned.split(',');
    const decPart = parts[parts.length - 1];
    if (parts.length === 2 && decPart.length >= 1 && decPart.length <= 2) {
      cleaned = `${parts[0]}.${decPart}`;
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const parts = cleaned.split('.');
    if (parts.length > 2) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, Number(n.toFixed(2))) : 0;
}

function parseDecimalQty(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? clampNum(Number(val.toFixed(2)), 0, 10000) : 0;
  }
  const cleaned = String(val ?? '')
    .trim()
    .replace(',', '.')
    .replace(/\.+$/, '');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? clampNum(Number(n.toFixed(2)), 0, 10000) : 0;
}

function cleanPlaceholder(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s || s === '—' || s === '–' || s === '-') return '';
  return s;
}

function parseBoolCheck(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  const s = cleanPlaceholder(val).toLowerCase();
  if (!s) return false;
  return (
    s === 'true' ||
    s === '1' ||
    s === 'yes' ||
    s === 'ok' ||
    s === 'კი' ||
    s === 'დიახ' ||
    s === 'ხო' ||
    s.includes('✅') ||
    s.includes('☑') ||
    s.includes('✓') ||
    s.includes('✔') ||
    s === 'v'
  );
}

const GEORGIAN_MONTH_STEMS: Array<[string, number]> = [
  ['იანვ', 1],
  ['თებერვ', 2],
  ['მარტ', 3],
  ['აპრილ', 4],
  ['მაის', 5],
  ['ივნის', 6],
  ['ივლის', 7],
  ['აგვისტ', 8],
  ['სექტემბ', 9],
  ['ოქტომბ', 10],
  ['ნოემბ', 11],
  ['დეკემბ', 12],
];

const ENGLISH_MONTH_STEMS: Array<[string, number]> = [
  ['jan', 1],
  ['feb', 2],
  ['mar', 3],
  ['apr', 4],
  ['may', 5],
  ['jun', 6],
  ['jul', 7],
  ['aug', 8],
  ['sep', 9],
  ['oct', 10],
  ['nov', 11],
  ['dec', 12],
];

function parseMonthNameToNum(val: unknown): number {
  const s = normalizeHeader(val);
  if (!s) return 0;
  for (const [stem, num] of GEORGIAN_MONTH_STEMS) {
    if (s.includes(stem)) return num;
  }
  for (const [stem, num] of ENGLISH_MONTH_STEMS) {
    if (s.startsWith(stem)) return num;
  }
  return 0;
}

function getMonthFallbackDate(
  monthVal: unknown,
  fallbackYear: string,
  prevDateInStream?: string
): string {
  const monthNum = parseMonthNameToNum(monthVal);
  if (!monthNum) return '';
  const safeYear = /^\d{4}$/.test(fallbackYear) ? fallbackYear : String(new Date().getFullYear());
  const prefix = `${safeYear}-${String(monthNum).padStart(2, '0')}`;
  if (prevDateInStream && prevDateInStream.startsWith(`${prefix}-`)) {
    return prevDateInStream;
  }
  return `${prefix}-01`;
}

function toValidIsoDate(year: number, month: number, day: number): string {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return '';
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return '';
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function expandTwoDigitYear(yy: number): number {
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

function parseIsoDateCell(val: unknown): string {
  const raw = String(val ?? '').trim();
  if (!raw) return '';
  // Strip optional trailing time part (e.g. "2026-09-26 17:41:22" or "2026-09-26T17:41:22Z")
  const datePart = raw.split(/[T\s]+/)[0] || raw;
  const iso = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return toValidIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const ymd = datePart.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (ymd) {
    return toValidIsoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }
  const dmy4 = datePart.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy4) {
    const first = Number(dmy4[1]);
    const second = Number(dmy4[2]);
    const year = Number(dmy4[3]);
    // Prefer DD.MM.YYYY (Georgian/European); fallback to MM/DD/YYYY if second part > 12
    return toValidIsoDate(year, second, first) || toValidIsoDate(year, first, second);
  }
  const dmy2 = datePart.match(/^(\d{1,2})([./-])(\d{1,2})\2(\d{2})$/);
  if (dmy2) {
    const first = Number(dmy2[1]);
    const second = Number(dmy2[3]);
    const year = expandTwoDigitYear(Number(dmy2[4]));
    // Prefer DD.MM.YY (Georgian/European); fallback to MM/DD/YY if second part > 12
    return toValidIsoDate(year, second, first) || toValidIsoDate(year, first, second);
  }
  return '';
}

function extractInvoiceAndTaxId(noteText: string): { needsInvoice: boolean; taxId: string } {
  const needsInvoice = /ინვოის|invoice/i.test(noteText);
  if (!noteText) return { needsInvoice: false, taxId: '' };

  const explicit = noteText.match(/(?:ს\s*[./]\s*კ|საიდენტიფიკ\S*|tax\s*id|id)\s*[:№#-]?\s*(\d{11}|\d{9})(?!\d)/i);
  if (explicit) {
    return { needsInvoice: needsInvoice || true, taxId: explicit[1] };
  }
  const id11 = noteText.match(/(?<!\d)(\d{11})(?!\d)/);
  if (id11) {
    return { needsInvoice, taxId: id11[1] };
  }
  // 9-digit Georgian legal entity codes (avoid 5xx mobile phone numbers)
  const id9 = noteText.match(/(?<!\d)([0-46-9]\d{8})(?!\d)/);
  if (id9) {
    return { needsInvoice, taxId: id9[1] };
  }
  return { needsInvoice, taxId: '' };
}

function pickEarliestIsoDate(a: string, b: string): string {
  if (a && b) return a <= b ? a : b;
  return a || b || '';
}

function parseOrderMatrixRows(rows: unknown[][], fallbackYear: string): ParsedOrderRow[] {
  const results: ParsedOrderRow[] = [];
  let headerIdx = -1;
  let orderNumCol = -1;
  let yearCol = -1;
  let clientCol = -1;
  let phoneCol = -1;
  let emailCol = -1;
  let boardCol = -1;
  let qtyCol = -1;
  let unitPriceCol = -1;
  let isCustomCol = -1;
  let cncCol = -1;
  let totalCol = -1;
  let manualTotalCol = -1;
  let createdDateCol = -1;
  let invoiceCol = -1;
  let taxIdCol = -1;
  let confCol = -1;
  let confDateCol = -1;
  let compCol = -1;
  let compDateCol = -1;
  let noteCol = -1;
  let monthCol = -1;

  for (let r = 0; r < rows.length; r++) {
    const headers = (rows[r] || []).map(normalizeHeader);
    const isCleanHeaderText = (h: string, maxLen = 32) =>
      h.length > 0 && h.length <= maxLen && !/\d/.test(h);

    const foundClient = headers.findIndex(
      (h) =>
        isCleanHeaderText(h, 28) &&
        (h === 'სახელი' ||
          h === 'სახელი გვარი' ||
          h === 'სახელი და გვარი' ||
          h === 'დამკვეთი' ||
          h === 'კლიენტი' ||
          h === 'client' ||
          h === 'client name' ||
          h === 'customer' ||
          h === 'name' ||
          h.includes('სახელი გვარი') ||
          h.includes('სახელი და გვარი'))
    );
    if (foundClient === -1) continue;

    let secondaryHeaderHits = 0;
    for (let c = 0; c < headers.length; c++) {
      if (c === foundClient) continue;
      const h = headers[c];
      if (!isCleanHeaderText(h, 30)) continue;
      if (
        h === 'ფილა' ||
        h.includes('მასალ') ||
        h.includes('რაოდ') ||
        h === 'cnc' ||
        h.startsWith('cnc ') ||
        h.includes('სულ') ||
        h.includes('ჯამ') ||
        h === 'ტელ' ||
        h === 'ტელ.' ||
        h.includes('ტელეფონ') ||
        h.includes('მობილ') ||
        h.includes('მეილ') ||
        h.includes('ფოსტ') ||
        h.includes('თარიღ') ||
        h === 'თარ.' ||
        h.includes('დადასტურ') ||
        h.includes('შესრულებ') ||
        h.includes('შენიშვ') ||
        h === 'board' ||
        h === 'qty' ||
        h === 'total' ||
        h === 'phone' ||
        h === 'email' ||
        h === 'date' ||
        h === 'note'
      ) {
        secondaryHeaderHits += 1;
      }
    }

    if (secondaryHeaderHits >= 2) {
      headerIdx = r;
      orderNumCol = headers.findIndex(
        (h) => h === '№' || h === '#' || h === 'ordernumber' || h.includes('შეკვეთის №')
      );
      yearCol = headers.findIndex((h) => h === 'წელი' || h === 'year');
      clientCol = foundClient;
      phoneCol = headers.findIndex((h) => h.includes('ტელ') || h.includes('phone'));
      emailCol = headers.findIndex(
        (h) => h.includes('მეილ') || h.includes('ფოსტ') || h.includes('email')
      );
      boardCol = headers.findIndex(
        (h) => h.includes('ფილა') || h.includes('მასალ') || h.includes('board')
      );
      qtyCol = headers.findIndex(
        (h) => h.includes('რაოდენ') || h.startsWith('რაოდ') || h === 'qty' || h === 'quantity'
      );
      unitPriceCol = headers.findIndex(
        (h) =>
          h.includes('ერთეულის ფას') ||
          h.includes('ერთ. ფას') ||
          h === 'unitprice' ||
          h === 'ფასი'
      );
      isCustomCol = headers.findIndex(
        (h) => h.includes('ინდივიდ') || h === 'iscustom' || h === 'custom'
      );
      cncCol = headers.findIndex((h) => h === 'cnc' || h.startsWith('cnc '));
      totalCol = headers.findIndex(
        (h) =>
          (h.includes('სულ') || h.includes('ჯამ') || h.includes('total')) &&
          !h.includes('ხელით') &&
          !h.includes('manual')
      );
      manualTotalCol = headers.findIndex(
        (h) => h.includes('ხელით ჯამ') || h === 'manualtotal' || h === 'manual'
      );
      createdDateCol = headers.findIndex(
        (h) =>
          h.includes('მიღების თარ') ||
          h.includes('შეკვეთის თარ') ||
          h === 'თარიღი' ||
          h === 'თარ.' ||
          h === 'date' ||
          h === 'createddate'
      );
      invoiceCol = headers.findIndex((h) => h.includes('ინვოის') || h === 'invoice');
      taxIdCol = headers.findIndex(
        (h) =>
          h === 'ს/კ' ||
          h.includes('საიდენტიფიკ') ||
          h === 'taxid' ||
          h === 'tax id'
      );
      confCol = headers.findIndex(
        (h) =>
          h === 'დადასტურებული' ||
          h.includes('დადასტურ') ||
          h.includes('დამტკიც') ||
          h === 'confirmed'
      );
      confDateCol = headers.findIndex(
        (h) => h.includes('დადასტურების თარ') || h.includes('დამტკიცების თარ') || h === 'confirmeddate'
      );
      compCol = headers.findIndex(
        (h) =>
          h === 'შესრულებული' ||
          h.includes('შესრულებ') ||
          h.includes('დასრულებ') ||
          h.includes('გამზადებ') ||
          h === 'completed'
      );
      compDateCol = headers.findIndex(
        (h) =>
          h.includes('შესრულების თარ') ||
          h.includes('დასრულების თარ') ||
          h === 'completeddate'
      );
      noteCol = headers.findIndex((h) => h.includes('შენიშვ') || h === 'note');
      monthCol = headers.findIndex((h) => h === 'თვე' || h === 'month');
      break;
    }
  }

  if (headerIdx === -1 || clientCol === -1) return results;

  let current: ParsedOrderRow | null = null;
  let lastValidDate = '';

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rowJoined = row.map((v) => String(v ?? '').trim()).join(' ');
    const clientRaw = clampStr(cleanPlaceholder(row[clientCol]), 150);
    const boardRaw = boardCol !== -1 ? clampStr(cleanPlaceholder(row[boardCol]), 200) : '';
    const qtyVal = qtyCol !== -1 ? parseDecimalQty(row[qtyCol]) : 0;
    const hasExplicitUnitPrice =
      unitPriceCol !== -1 && cleanPlaceholder(row[unitPriceCol]) !== '';
    const unitPriceVal = hasExplicitUnitPrice ? parseMoneyCell(row[unitPriceCol]) : undefined;
    const hasExplicitIsCustom =
      isCustomCol !== -1 && String(row[isCustomCol] ?? '') !== undefined;
    const isCustomVal =
      isCustomCol !== -1 ? parseBoolCheck(row[isCustomCol]) : undefined;
    const cncVal = cncCol !== -1 ? parseMoneyCell(row[cncCol]) : 0;
    const totalVal = totalCol !== -1 ? parseMoneyCell(row[totalCol]) : cncVal;

    const isFooterRow =
      !boardRaw &&
      (/^სულ\s+\d{4}\s+წელი/i.test(rowJoined.replace(/^\d[\d,.\s]*\s+/, '')) ||
        /^სულ\s+\d{4}\s+წელი/i.test(clientRaw));
    if (isFooterRow) continue;

    const hasAnyData =
      clientRaw || boardRaw || qtyVal > 0 || cncVal > 0 || totalVal > 0;
    if (!hasAnyData) continue;

    if (clientRaw) {
      if (current) results.push(current);

      const rawOrderNum =
        orderNumCol !== -1 ? Number(cleanPlaceholder(row[orderNumCol]).replace(/[,\s]/g, '')) : NaN;
      const orderNumber =
        Number.isFinite(rawOrderNum) && rawOrderNum >= 1 ? Math.round(rawOrderNum) : undefined;
      const rawYear = yearCol !== -1 ? cleanPlaceholder(row[yearCol]) : '';
      const explicitCreatedDate =
        createdDateCol !== -1 ? parseIsoDateCell(cleanPlaceholder(row[createdDateCol])) : '';
      const confDate =
        confDateCol !== -1 ? parseIsoDateCell(cleanPlaceholder(row[confDateCol])) : '';
      const compDate =
        compDateCol !== -1 ? parseIsoDateCell(cleanPlaceholder(row[compDateCol])) : '';
      const monthRaw = monthCol !== -1 ? cleanPlaceholder(row[monthCol]) : '';
      const confFlag =
        confCol !== -1 ? parseBoolCheck(row[confCol]) || Boolean(confDate) : Boolean(confDate);
      const compFlag =
        compCol !== -1 ? parseBoolCheck(row[compCol]) || Boolean(compDate) : Boolean(compDate);
      const phoneRaw = phoneCol !== -1 ? clampStr(cleanPlaceholder(row[phoneCol]), 60) : '';
      const emailCell = emailCol !== -1 ? clampStr(cleanPlaceholder(row[emailCol]), 150) : '';
      const looksLikeEmail = emailCell.includes('@');
      const noteCell = noteCol !== -1 ? clampStr(String(row[noteCol] ?? ''), 1000) : '';
      const mergedNote = [noteCell, !looksLikeEmail && emailCell ? emailCell : '']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 1000);
      const extracted = extractInvoiceAndTaxId(mergedNote);
      const taxIdRaw =
        taxIdCol !== -1 && cleanPlaceholder(row[taxIdCol])
          ? clampStr(cleanPlaceholder(row[taxIdCol]), 40)
          : extracted.taxId;
      const invoiceFlag =
        invoiceCol !== -1
          ? parseBoolCheck(row[invoiceCol]) || extracted.needsInvoice
          : Boolean(taxIdRaw) || extracted.needsInvoice;
      const manualTotalVal =
        manualTotalCol !== -1 ? parseBoolCheck(row[manualTotalCol]) : undefined;

      const resolvedYearHint = /^\d{4}$/.test(rawYear) ? rawYear : fallbackYear;
      const monthFallbackDate = getMonthFallbackDate(monthRaw, resolvedYearHint, lastValidDate);
      const earliestDate = pickEarliestIsoDate(confDate, compDate);
      const createdDate =
        explicitCreatedDate || earliestDate || monthFallbackDate || getTodayIso();
      if (explicitCreatedDate || earliestDate) {
        lastValidDate = explicitCreatedDate || earliestDate;
      }
      const yearMatch = createdDate.match(/^(\d{4})-/);
      const resolvedYear = /^\d{4}$/.test(rawYear)
        ? rawYear
        : yearMatch
          ? yearMatch[1]
          : fallbackYear;

      current = {
        orderNumber,
        year: resolvedYear,
        clientName: clientRaw,
        phone: phoneRaw,
        email: looksLikeEmail ? emailCell : '',
        items: [
          {
            name: boardRaw || 'CNC სამუშაო',
            qty: qtyVal,
            rowTotal:
              unitPriceVal !== undefined
                ? Number((qtyVal * unitPriceVal).toFixed(2))
                : totalVal,
            ...(unitPriceVal !== undefined ? { unitPrice: unitPriceVal } : {}),
            ...(hasExplicitIsCustom ? { isCustom: isCustomVal } : {}),
          },
        ],
        cncCost: cncVal,
        totalCost: totalVal,
        ...(manualTotalVal !== undefined ? { manualTotal: manualTotalVal } : {}),
        createdDate,
        confirmed: confFlag,
        confirmedDate: confFlag ? confDate || createdDate : '',
        completed: compFlag,
        completedDate: compFlag ? compDate || createdDate : '',
        needsInvoice: invoiceFlag,
        taxId: taxIdRaw,
        note: mergedNote,
      };
    } else if (
      current &&
      (boardRaw || qtyVal > 0 || totalVal > 0 || unitPriceVal !== undefined) &&
      current.items.length < 30
    ) {
      const itemRowTotal =
        unitPriceVal !== undefined
          ? Number((qtyVal * unitPriceVal).toFixed(2))
          : totalVal;
      current.items.push({
        name: boardRaw || 'CNC სამუშაო',
        qty: qtyVal,
        rowTotal: itemRowTotal,
        ...(unitPriceVal !== undefined ? { unitPrice: unitPriceVal } : {}),
        ...(hasExplicitIsCustom ? { isCustom: isCustomVal } : {}),
      });
      current.cncCost = Number((current.cncCost + cncVal).toFixed(2));
      current.totalCost = Number((current.totalCost + totalVal).toFixed(2));
    }
  }

  if (current) results.push(current);
  return results;
}

export async function parseOrdersExcelFile(
  file: File,
  fallbackYear: string
): Promise<ParsedOrderRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const results: ParsedOrderRow[] = [];

  for (const sheetName of workbook.SheetNames) {
    // Skip executive summary sheet so KPI/monthly rows are never parsed as orders
    if (normalizeHeader(sheetName).startsWith('შეჯამება')) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    results.push(...parseOrderMatrixRows(rows, fallbackYear));
  }

  return results;
}

function isLegacyCheckboxOrDate(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  return parseBoolCheck(s) || Boolean(parseIsoDateCell(s));
}

function parseLegacyTsvRows(rawRows: string[][], fallbackYear: string): ParsedOrderRow[] {
  const results: ParsedOrderRow[] = [];
  let current: ParsedOrderRow | null = null;
  let lastValidDate = '';

  for (const cols of rawRows) {
    if (!cols.some((c) => c.trim())) continue;

    // Detect if the row is missing its leading № column (12 cols starting with clientName)
    const first = (cols[0] ?? '').trim();
    const firstIsNum = /^\d+$/.test(first);
    const missingOrderNum =
      !firstIsNum &&
      first !== '' &&
      (isLegacyCheckboxOrDate(cols[6] ?? '') ||
        isLegacyCheckboxOrDate(cols[7] ?? '') ||
        (cols.length === 12 &&
          !isLegacyCheckboxOrDate(cols[7] ?? '') &&
          !isLegacyCheckboxOrDate(cols[8] ?? '')));

    const offset = missingOrderNum ? -1 : 0;
    const cell = (idx: number): string => {
      const target = idx + offset;
      return target >= 0 && target < cols.length ? String(cols[target] ?? '').trim() : '';
    };

    const rawOrderNum = !missingOrderNum ? Number(first.replace(/[,\s]/g, '')) : NaN;
    const orderNumber =
      Number.isFinite(rawOrderNum) && rawOrderNum >= 1 ? Math.round(rawOrderNum) : undefined;

    const clientRaw = clampStr(cleanPlaceholder(cell(1)), 150);
    const phoneRaw = clampStr(cleanPlaceholder(cell(2)), 60);
    const emailCell = clampStr(cleanPlaceholder(cell(3)), 150);
    const boardRaw = clampStr(cleanPlaceholder(cell(4)), 200);
    const qtyVal = parseDecimalQty(cell(5));
    // Column 6 in the legacy GEODECOR sheet is strictly CNC cost
    const cncVal = parseMoneyCell(cell(6));
    const confRaw = cell(7);
    const confDate = parseIsoDateCell(cleanPlaceholder(cell(8)));
    const compRaw = cell(9);
    const compDate = parseIsoDateCell(cleanPlaceholder(cell(10)));
    const noteCell = clampStr(cleanPlaceholder(cell(11)), 1000);
    const monthRaw = cleanPlaceholder(cell(12));

    const hasAnyData = clientRaw || boardRaw || qtyVal > 0 || cncVal > 0;
    if (!hasAnyData) continue;

    if (clientRaw) {
      if (current) results.push(current);

      const looksLikeEmail = emailCell.includes('@');
      const mergedNote = [noteCell, !looksLikeEmail && emailCell ? emailCell : '']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 1000);
      const { needsInvoice, taxId } = extractInvoiceAndTaxId(mergedNote);

      const confFlag = parseBoolCheck(confRaw) || Boolean(confDate);
      const compFlag = parseBoolCheck(compRaw) || Boolean(compDate);
      const earliestDate = pickEarliestIsoDate(confDate, compDate);
      const monthFallbackDate = getMonthFallbackDate(monthRaw, fallbackYear, lastValidDate);
      const createdDate = earliestDate || monthFallbackDate || getTodayIso();
      if (earliestDate) {
        lastValidDate = earliestDate;
      }
      const yearMatch = createdDate.match(/^(\d{4})-/);
      const resolvedYear = yearMatch ? yearMatch[1] : fallbackYear;

      current = {
        orderNumber,
        year: resolvedYear,
        clientName: clientRaw,
        phone: phoneRaw,
        email: looksLikeEmail ? emailCell : '',
        items: [
          {
            name: boardRaw || 'CNC სამუშაო',
            qty: qtyVal,
            rowTotal: 0,
            unitPrice: 0,
            isCustom: true,
          },
        ],
        cncCost: cncVal,
        totalCost: cncVal,
        manualTotal: true,
        createdDate,
        confirmed: confFlag,
        confirmedDate: confFlag ? confDate || createdDate : '',
        completed: compFlag,
        completedDate: compFlag ? compDate || createdDate : '',
        needsInvoice,
        taxId,
        note: mergedNote,
      };
    } else if (
      current &&
      (boardRaw || qtyVal > 0 || cncVal > 0) &&
      current.items.length < 30
    ) {
      current.items.push({
        name: boardRaw || 'CNC სამუშაო',
        qty: qtyVal,
        rowTotal: 0,
        unitPrice: 0,
        isCustom: true,
      });
      current.cncCost = Number((current.cncCost + cncVal).toFixed(2));
      current.totalCost = Number((current.totalCost + cncVal).toFixed(2));
    }
  }

  if (current) results.push(current);
  return results;
}

export function parseOrdersTsvText(rawText: string, fallbackYear: string): ParsedOrderRow[] {
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) return [];

  const matrix = lines.map((line) => line.split('\t'));
  const withHeaders = parseOrderMatrixRows(matrix, fallbackYear);
  if (withHeaders.length > 0) {
    return withHeaders;
  }
  return parseLegacyTsvRows(matrix, fallbackYear);
}
