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
  year: string;
  clientName: string;
  phone: string;
  email: string;
  items: Array<{
    name: string;
    qty: number;
    rowTotal: number;
  }>;
  cncCost: number;
  totalCost: number;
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
  const cleaned = String(val ?? '')
    .replace(/[₾,\s]/g, '')
    .trim();
  if (!cleaned) return 0;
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

function parseBoolCheck(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  const s = String(val ?? '')
    .trim()
    .toLowerCase();
  if (!s) return false;
  return (
    s === 'true' ||
    s === '1' ||
    s === 'yes' ||
    s === 'კი' ||
    s === '☑' ||
    s === '✓' ||
    s === '✔' ||
    s === 'v'
  );
}

function parseIsoDateCell(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const ymd = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return '';
}

export async function parseOrdersExcelFile(
  file: File,
  fallbackYear: string
): Promise<ParsedOrderRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const results: ParsedOrderRow[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });

    let headerIdx = -1;
    let clientCol = -1;
    let phoneCol = -1;
    let emailCol = -1;
    let boardCol = -1;
    let qtyCol = -1;
    let cncCol = -1;
    let totalCol = -1;
    let createdDateCol = -1;
    let invoiceCol = -1;
    let taxIdCol = -1;
    let confCol = -1;
    let confDateCol = -1;
    let compCol = -1;
    let compDateCol = -1;
    let noteCol = -1;

    for (let r = 0; r < rows.length; r++) {
      const headers = (rows[r] || []).map(normalizeHeader);
      const foundClient = headers.findIndex(
        (h) =>
          h.includes('სახელი') ||
          h.includes('დამკვეთ') ||
          h === 'client' ||
          h === 'name'
      );
      if (foundClient !== -1) {
        headerIdx = r;
        clientCol = foundClient;
        phoneCol = headers.findIndex((h) => h.includes('ტელ') || h.includes('phone'));
        emailCol = headers.findIndex((h) => h.includes('მეილ') || h.includes('ფოსტ') || h.includes('email'));
        boardCol = headers.findIndex((h) => h.includes('ფილა') || h.includes('მასალ') || h.includes('board'));
        qtyCol = headers.findIndex((h) => h.includes('რაოდენ') || h === 'qty');
        cncCol = headers.findIndex((h) => h === 'cnc' || h.startsWith('cnc '));
        totalCol = headers.findIndex((h) => h.includes('სულ') || h.includes('ჯამ') || h.includes('total'));
        createdDateCol = headers.findIndex(
          (h) =>
            h.includes('მიღების თარ') ||
            h === 'თარიღი' ||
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
        confCol = headers.findIndex((h) => h === 'დადასტურებული' || h === 'confirmed');
        confDateCol = headers.findIndex((h) => h.includes('დადასტურების თარ'));
        compCol = headers.findIndex((h) => h === 'შესრულებული' || h === 'completed');
        compDateCol = headers.findIndex((h) => h.includes('შესრულების თარ'));
        noteCol = headers.findIndex((h) => h.includes('შენიშვ') || h === 'note');
        break;
      }
    }

    if (headerIdx === -1 || clientCol === -1) continue;

    let current: ParsedOrderRow | null = null;

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const clientRaw = clampStr(String(row[clientCol] ?? ''), 150);
      const boardRaw = boardCol !== -1 ? clampStr(String(row[boardCol] ?? ''), 200) : '';
      const qtyVal = qtyCol !== -1 ? parseDecimalQty(row[qtyCol]) : 0;
      const cncVal = cncCol !== -1 ? parseMoneyCell(row[cncCol]) : 0;
      const totalVal = totalCol !== -1 ? parseMoneyCell(row[totalCol]) : 0;

      const hasAnyData =
        clientRaw || boardRaw || qtyVal > 0 || cncVal > 0 || totalVal > 0;
      if (!hasAnyData) continue;

      if (clientRaw) {
        if (current) results.push(current);
        const explicitCreatedDate =
          createdDateCol !== -1 ? parseIsoDateCell(row[createdDateCol]) : '';
        const confDate = confDateCol !== -1 ? parseIsoDateCell(row[confDateCol]) : '';
        const compDate = compDateCol !== -1 ? parseIsoDateCell(row[compDateCol]) : '';
        const confFlag =
          confCol !== -1 ? parseBoolCheck(row[confCol]) || Boolean(confDate) : Boolean(confDate);
        const compFlag =
          compCol !== -1 ? parseBoolCheck(row[compCol]) || Boolean(compDate) : Boolean(compDate);
        const phoneRaw = phoneCol !== -1 ? clampStr(String(row[phoneCol] ?? ''), 60) : '';
        const emailCell = emailCol !== -1 ? clampStr(String(row[emailCol] ?? ''), 150) : '';
        const looksLikeEmail = emailCell.includes('@');
        const taxIdRaw = taxIdCol !== -1 ? clampStr(String(row[taxIdCol] ?? ''), 40) : '';
        const invoiceFlag =
          (invoiceCol !== -1 ? parseBoolCheck(row[invoiceCol]) : false) || Boolean(taxIdRaw);
        const noteCell = noteCol !== -1 ? clampStr(String(row[noteCol] ?? ''), 1000) : '';
        const mergedNote = [noteCell, !looksLikeEmail && emailCell ? emailCell : '']
          .filter(Boolean)
          .join(' · ')
          .slice(0, 1000);

        const createdDate =
          explicitCreatedDate || confDate || compDate || getTodayIso();
        const yearMatch = createdDate.match(/^(\d{4})-/);

        current = {
          year: yearMatch ? yearMatch[1] : fallbackYear,
          clientName: clientRaw,
          phone: phoneRaw,
          email: looksLikeEmail ? emailCell : '',
          items: [
            {
              name: boardRaw || 'CNC სამუშაო',
              qty: qtyVal,
              rowTotal: totalVal,
            },
          ],
          cncCost: cncVal,
          totalCost: totalVal,
          createdDate,
          confirmed: confFlag,
          confirmedDate: confFlag ? confDate || createdDate : '',
          completed: compFlag,
          completedDate: compFlag ? compDate || createdDate : '',
          needsInvoice: invoiceFlag,
          taxId: invoiceFlag ? taxIdRaw : '',
          note: mergedNote,
        };
      } else if (current && (boardRaw || qtyVal > 0 || totalVal > 0) && current.items.length < 30) {
        // Continuation row for multi-board order (like შპს კავე or ბექაური არტ)
        current.items.push({
          name: boardRaw || 'CNC სამუშაო',
          qty: qtyVal,
          rowTotal: totalVal,
        });
        current.cncCost = Number((current.cncCost + cncVal).toFixed(2));
        current.totalCost = Number((current.totalCost + totalVal).toFixed(2));
      }
    }

    if (current) results.push(current);
  }

  return results;
}
