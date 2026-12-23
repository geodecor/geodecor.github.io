import type { OrderDoc, YearArchiveDoc } from '../types';
import { GEORGIAN_MONTHS } from '../types';

export interface MonthlyArchiveTotals {
  monthCounts: number[];
  monthCncTotals: number[];
  orderCount: number;
}

function getEffectiveCompletedInfo(
  order: OrderDoc,
  fallbackYear: string
): { targetYear: string; monthIdx: number } {
  const hasValidCompletedDate =
    typeof order.completedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(order.completedDate);
  const targetYear = hasValidCompletedDate
    ? order.completedDate.slice(0, 4)
    : /^\d{4}$/.test(order.year)
      ? order.year
      : fallbackYear;
  const dateStr = hasValidCompletedDate ? order.completedDate : order.createdDate || '';
  const parts = dateStr.split('-');
  const parsedMonth = parts.length >= 2 ? Number(parts[1]) : NaN;
  const monthIdx = Number.isFinite(parsedMonth) ? Math.max(0, Math.min(11, parsedMonth - 1)) : 0;
  return { targetYear, monthIdx };
}

export function computeMonthlyCompletedTotals(
  orders: OrderDoc[],
  year: string
): { monthCounts: number[]; monthCncTotals: number[] } {
  const byYear = computeMonthlyCompletedTotalsByYear(orders, year);
  const bucket = byYear[year];
  return {
    monthCounts: bucket ? bucket.monthCounts : new Array<number>(12).fill(0),
    monthCncTotals: bucket ? bucket.monthCncTotals : new Array<number>(12).fill(0),
  };
}

/**
 * Groups completed non-deleted orders by their ACTUAL completion year/month.
 * Prevents cross-year completed orders (e.g. created in 2025, completed in 2026)
 * from disappearing from the completion year's Summary when the creation year is archived.
 */
export function computeMonthlyCompletedTotalsByYear(
  orders: OrderDoc[],
  fallbackYear: string
): Record<string, MonthlyArchiveTotals> {
  const result: Record<string, MonthlyArchiveTotals> = {};

  for (const o of orders) {
    if (o.completed !== true || o.deletedAt) continue;
    const { targetYear, monthIdx } = getEffectiveCompletedInfo(o, fallbackYear);
    if (!/^\d{4}$/.test(targetYear)) continue;
    if (!result[targetYear]) {
      result[targetYear] = {
        monthCounts: new Array<number>(12).fill(0),
        monthCncTotals: new Array<number>(12).fill(0),
        orderCount: 0,
      };
    }
    result[targetYear].monthCounts[monthIdx] += 1;
    result[targetYear].monthCncTotals[monthIdx] =
      Math.round((result[targetYear].monthCncTotals[monthIdx] + (Number(o.cncCost) || 0)) * 100) /
      100;
    result[targetYear].orderCount += 1;
  }

  return result;
}

export function mergeArchiveArrays(
  existing: YearArchiveDoc | null | undefined,
  addCounts: number[],
  addTotals: number[]
): { monthCounts: number[]; monthCncTotals: number[] } {
  const monthCounts = new Array<number>(12).fill(0);
  const monthCncTotals = new Array<number>(12).fill(0);

  for (let i = 0; i < 12; i += 1) {
    const prevC = Number(existing?.monthCounts?.[i]) || 0;
    const prevT = Number(existing?.monthCncTotals?.[i]) || 0;
    monthCounts[i] = Math.max(0, Math.min(1000000, prevC + (Number(addCounts[i]) || 0)));
    monthCncTotals[i] = Math.max(
      0,
      Math.min(1000000000, Math.round((prevT + (Number(addTotals[i]) || 0)) * 100) / 100)
    );
  }

  return { monthCounts, monthCncTotals };
}

function formatDateDisplay(iso?: string): string {
  if (!iso || typeof iso !== 'string') return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso.trim() || '—';
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function formatTimestampNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatCurrencyInline(n: number): string {
  const val = Math.round((Number(n) || 0) * 100) / 100;
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const COLORS = {
  brandDark: 'FF1E293B',
  brandAccent: 'FF2563EB',
  headerBg: 'FF334155',
  subHeaderBg: 'FFE2E8F0',
  zebraBg: 'FFF8FAFC',
  white: 'FFFFFFFF',
  totalsBg: 'FFEFF6FF',
  border: 'FFCBD5E1',
  borderDark: 'FF64748B',
  textMain: 'FF0F172A',
  textMuted: 'FF475569',
  textLight: 'FF64748B',
  successBg: 'FFDCFCE7',
  successText: 'FF166534',
  warnBg: 'FFFEF3C7',
  warnText: 'FF92400E',
  pendingBg: 'FFF1F5F9',
  pendingText: 'FF475569',
  infoBg: 'FFDBEAFE',
  infoText: 'FF1E40AF',
  orangeText: 'FFC2410C',
};

const THIN_BORDER = {
  top: { style: 'thin' as const, color: { argb: COLORS.border } },
  left: { style: 'thin' as const, color: { argb: COLORS.border } },
  bottom: { style: 'thin' as const, color: { argb: COLORS.border } },
  right: { style: 'thin' as const, color: { argb: COLORS.border } },
};

const TOTALS_BORDER = {
  top: { style: 'medium' as const, color: { argb: COLORS.brandDark } },
  left: { style: 'thin' as const, color: { argb: COLORS.border } },
  bottom: { style: 'double' as const, color: { argb: COLORS.brandDark } },
  right: { style: 'thin' as const, color: { argb: COLORS.border } },
};

const FONT_NAME = 'Calibri';
const GEL_FMT = '#,##0.00 "₾"';

export async function exportYearOrdersToExcel(
  year: string,
  orders: OrderDoc[],
  rate1: number,
  rate2: number,
  archiveTotals?: { monthCounts: number[]; monthCncTotals: number[]; archivedOrdersCount?: number } | null
): Promise<void> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;

  const activeOrders = [...orders]
    .filter((o) => !o.deletedAt)
    .sort((a, b) => a.orderNumber - b.orderNumber);

  const liveTotals = computeMonthlyCompletedTotals(activeOrders, year);
  const crossYearCompletedOrders = activeOrders.filter((o) => {
    if (o.completed !== true) return false;
    const hasValidCompletedDate =
      typeof o.completedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.completedDate);
    return hasValidCompletedDate && !o.completedDate.startsWith(`${year}-`);
  });

  const mergedCounts = liveTotals.monthCounts.map(
    (c, i) => c + (Number(archiveTotals?.monthCounts?.[i]) || 0)
  );
  const mergedCncTotals = liveTotals.monthCncTotals.map(
    (t, i) => Math.round((t + (Number(archiveTotals?.monthCncTotals?.[i]) || 0)) * 100) / 100
  );

  const completedCountLive = activeOrders.filter((o) => o.completed === true).length;
  const confirmedOnlyCount = activeOrders.filter((o) => o.confirmed === true && !o.completed).length;
  const pendingCount = activeOrders.filter((o) => !o.confirmed && !o.completed).length;
  const totalOrdersSum = Math.round(
    activeOrders.reduce((acc, o) => acc + (Number(o.totalCost) || 0), 0) * 100
  ) / 100;
  const archivedPriorCount = Number(archiveTotals?.archivedOrdersCount) || 0;
  const exportTimestamp = formatTimestampNow();

  const wb = new ExcelJS.Workbook();
  wb.creator = 'GEODECOR CNC';
  wb.created = new Date();
  wb.modified = new Date();

  // =========================================================================
  // SHEET 1: წლიური შეჯამება (Executive Summary — opens first!)
  // =========================================================================
  const wsSummary = wb.addWorksheet(`შეჯამება ${year}`.slice(0, 31), {
    properties: { tabColor: { argb: COLORS.brandAccent } },
    views: [{ showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      paperSize: 9, // A4
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
  });

  wsSummary.columns = [
    { width: 22 }, // A: Month
    { width: 17 }, // B: Completed count
    { width: 21 }, // C: CNC total
    { width: 21 }, // D: Rate 1
    { width: 21 }, // E: Rate 2
    { width: 15 }, // F: Share %
  ];

  // Title banner
  wsSummary.mergeCells('A1:F1');
  const sumTitle = wsSummary.getCell('A1');
  sumTitle.value = `GEODECOR CNC  —  ${year} წლის შეჯამება`;
  sumTitle.font = { name: FONT_NAME, size: 17, bold: true, color: { argb: COLORS.white } };
  sumTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.brandDark } };
  sumTitle.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsSummary.getRow(1).height = 38;

  wsSummary.mergeCells('A2:F2');
  const sumSub = wsSummary.getCell('A2');
  sumSub.value =
    `ექსპორტის თარიღი: ${exportTimestamp}` +
    `   ·   განაკვეთი 1: ${rate1}%   ·   განაკვეთი 2: ${rate2}%` +
    (archivedPriorCount > 0 ? `   ·   წინასწარ არქივირებული: ${archivedPriorCount}` : '');
  sumSub.font = { name: FONT_NAME, size: 10, color: { argb: COLORS.textMuted } };
  sumSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.subHeaderBg } };
  sumSub.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsSummary.getRow(2).height = 22;

  wsSummary.getRow(3).height = 12;

  // KPI strip (rows 4–5)
  const kpis: Array<{
    rangeTitle: string;
    rangeVal: string;
    label: string;
    value: string | number | { formula: string };
    numFmt?: string;
    accent: string;
    bg: string;
    valColor: string;
  }> = [
    {
      rangeTitle: 'A4:A4',
      rangeVal: 'A5:A5',
      label: 'სულ შეკვეთა (ფაილში)',
      value: activeOrders.length,
      numFmt: '#,##0',
      accent: COLORS.brandAccent,
      bg: COLORS.infoBg,
      valColor: COLORS.infoText,
    },
    {
      rangeTitle: 'B4:B4',
      rangeVal: 'B5:B5',
      label: `შესრულებული (${year})`,
      value: { formula: 'SUM(B8:B19)' },
      numFmt: '#,##0',
      accent: COLORS.successText,
      bg: COLORS.successBg,
      valColor: COLORS.successText,
    },
    {
      rangeTitle: 'C4:D4',
      rangeVal: 'C5:D5',
      label: `შესრულებული CNC ჯამი (${year})`,
      value: { formula: 'SUM(C8:C19)' },
      numFmt: GEL_FMT,
      accent: COLORS.successText,
      bg: COLORS.successBg,
      valColor: COLORS.successText,
    },
    {
      rangeTitle: 'E4:F4',
      rangeVal: 'E5:F5',
      label: 'ყველა შეკვეთის სრული ჯამი',
      value: totalOrdersSum,
      numFmt: GEL_FMT,
      accent: COLORS.brandDark,
      bg: COLORS.zebraBg,
      valColor: COLORS.textMain,
    },
  ];

  wsSummary.getRow(4).height = 20;
  wsSummary.getRow(5).height = 30;
  for (const kpi of kpis) {
    const [tStart, tEnd] = kpi.rangeTitle.split(':');
    const [vStart, vEnd] = kpi.rangeVal.split(':');
    if (tStart !== tEnd) wsSummary.mergeCells(kpi.rangeTitle);
    if (vStart !== vEnd) wsSummary.mergeCells(kpi.rangeVal);

    const tCell = wsSummary.getCell(tStart);
    tCell.value = kpi.label;
    tCell.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: COLORS.textMuted } };
    tCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.bg } };
    tCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const vCell = wsSummary.getCell(vStart);
    vCell.value = kpi.value;
    if (kpi.numFmt) vCell.numFmt = kpi.numFmt;
    vCell.font = { name: FONT_NAME, size: 15, bold: true, color: { argb: kpi.valColor } };
    vCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.bg } };
    vCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const startCol = tStart.charCodeAt(0) - 64;
    const endCol = tEnd.charCodeAt(0) - 64;
    for (let col = startCol; col <= endCol; col += 1) {
      wsSummary.getRow(4).getCell(col).border = {
        top: { style: 'medium', color: { argb: kpi.accent } },
        left: col === startCol ? { style: 'thin', color: { argb: COLORS.border } } : undefined,
        right: col === endCol ? { style: 'thin', color: { argb: COLORS.border } } : undefined,
      };
      wsSummary.getRow(5).getCell(col).border = {
        bottom: { style: 'thin', color: { argb: COLORS.border } },
        left: col === startCol ? { style: 'thin', color: { argb: COLORS.border } } : undefined,
        right: col === endCol ? { style: 'thin', color: { argb: COLORS.border } } : undefined,
      };
    }
  }

  wsSummary.getRow(6).height = 14;

  // Monthly Table Header (row 7)
  const summaryHeaders = [
    'თვე',
    'შესრულებული',
    'CNC ჯამი (₾)',
    `პროცენტი 1 (${rate1}%)`,
    `პროცენტი 2 (${rate2}%)`,
    'წილი (%)',
  ];
  const headerRow = wsSummary.getRow(7);
  headerRow.height = 28;
  summaryHeaders.forEach((h, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = h;
    c.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: COLORS.white } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerBg } };
    c.alignment = {
      horizontal: idx === 0 ? 'left' : idx === 1 || idx === 5 ? 'center' : 'right',
      vertical: 'middle',
      indent: idx === 0 ? 1 : 0,
    };
    c.border = THIN_BORDER;
  });

  // Monthly rows (8–19)
  for (let i = 0; i < 12; i += 1) {
    const rowIdx = 8 + i;
    const row = wsSummary.getRow(rowIdx);
    row.height = 23;
    const isZebra = i % 2 === 1;
    const bg = isZebra ? COLORS.zebraBg : COLORS.white;
    const countVal = mergedCounts[i] || 0;
    const cncVal = mergedCncTotals[i] || 0;
    const isMuted = countVal === 0 && cncVal === 0;

    const cMonth = row.getCell(1);
    cMonth.value = GEORGIAN_MONTHS[i];
    cMonth.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    cMonth.font = {
      name: FONT_NAME,
      size: 11,
      bold: !isMuted,
      color: { argb: isMuted ? COLORS.textLight : COLORS.textMain },
    };

    const cCount = row.getCell(2);
    cCount.value = countVal;
    cCount.numFmt = '#,##0';
    cCount.alignment = { horizontal: 'center', vertical: 'middle' };
    cCount.font = {
      name: FONT_NAME,
      size: 11,
      color: { argb: isMuted ? COLORS.textLight : COLORS.textMain },
    };

    const cCnc = row.getCell(3);
    cCnc.value = cncVal;
    cCnc.numFmt = GEL_FMT;
    cCnc.alignment = { horizontal: 'right', vertical: 'middle' };
    cCnc.font = {
      name: FONT_NAME,
      size: 11,
      bold: !isMuted,
      color: { argb: isMuted ? COLORS.textLight : COLORS.successText },
    };

    const cR1 = row.getCell(4);
    cR1.value = { formula: `ROUND(C${rowIdx}*${rate1}/100,2)` };
    cR1.numFmt = GEL_FMT;
    cR1.alignment = { horizontal: 'right', vertical: 'middle' };
    cR1.font = {
      name: FONT_NAME,
      size: 11,
      color: { argb: isMuted ? COLORS.textLight : COLORS.infoText },
    };

    const cR2 = row.getCell(5);
    cR2.value = { formula: `ROUND(C${rowIdx}*${rate2}/100,2)` };
    cR2.numFmt = GEL_FMT;
    cR2.alignment = { horizontal: 'right', vertical: 'middle' };
    cR2.font = {
      name: FONT_NAME,
      size: 11,
      color: { argb: isMuted ? COLORS.textLight : COLORS.orangeText },
    };

    const cShare = row.getCell(6);
    cShare.value = { formula: `IF($C$20>0,C${rowIdx}/$C$20,0)` };
    cShare.numFmt = '0.0%';
    cShare.alignment = { horizontal: 'center', vertical: 'middle' };
    cShare.font = {
      name: FONT_NAME,
      size: 10,
      color: { argb: isMuted ? COLORS.textLight : COLORS.textMuted },
    };

    for (let col = 1; col <= 6; col += 1) {
      const cell = row.getCell(col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = THIN_BORDER;
    }
  }

  // Totals row (20)
  const totalRow = wsSummary.getRow(20);
  totalRow.height = 28;
  const totalDefs: Array<{ val: string | { formula: string }; fmt?: string; align: 'left' | 'center' | 'right'; color: string }> = [
    { val: `სულ წლიური (${year})`, align: 'left', color: COLORS.textMain },
    { val: { formula: 'SUM(B8:B19)' }, fmt: '#,##0', align: 'center', color: COLORS.textMain },
    { val: { formula: 'SUM(C8:C19)' }, fmt: GEL_FMT, align: 'right', color: COLORS.successText },
    { val: { formula: 'SUM(D8:D19)' }, fmt: GEL_FMT, align: 'right', color: COLORS.infoText },
    { val: { formula: 'SUM(E8:E19)' }, fmt: GEL_FMT, align: 'right', color: COLORS.orangeText },
    { val: { formula: 'IF(C20>0,1,0)' }, fmt: '0.0%', align: 'center', color: COLORS.textMain },
  ];
  totalDefs.forEach((def, idx) => {
    const c = totalRow.getCell(idx + 1);
    c.value = def.val;
    if (def.fmt) c.numFmt = def.fmt;
    c.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: def.color } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalsBg } };
    c.alignment = { horizontal: def.align, vertical: 'middle', indent: idx === 0 ? 1 : 0 };
    c.border = TOTALS_BORDER;
  });

  // Status mini-breakdown (rows 22–26)
  wsSummary.getRow(21).height = 14;
  wsSummary.mergeCells('A22:C22');
  const sbTitle = wsSummary.getCell('A22');
  sbTitle.value = `შეკვეთების სტატუსი (${year} წლის ფაილში)`;
  sbTitle.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: COLORS.white } };
  sbTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerBg } };
  sbTitle.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsSummary.getRow(22).height = 24;
  for (let col = 1; col <= 3; col += 1) wsSummary.getRow(22).getCell(col).border = THIN_BORDER;

  const statusRows = [
    { label: 'შესრულებული', count: completedCountLive, bg: COLORS.successBg, fg: COLORS.successText },
    { label: 'დადასტურებული (მიმდინარე)', count: confirmedOnlyCount, bg: COLORS.warnBg, fg: COLORS.warnText },
    { label: 'დასადასტურებელი', count: pendingCount, bg: COLORS.pendingBg, fg: COLORS.pendingText },
  ];
  statusRows.forEach((s, i) => {
    const r = wsSummary.getRow(23 + i);
    r.height = 22;
    wsSummary.mergeCells(`A${23 + i}:B${23 + i}`);
    const lc = r.getCell(1);
    lc.value = s.label;
    lc.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: s.fg } };
    lc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s.bg } };
    lc.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    const cc = r.getCell(3);
    cc.value = s.count;
    cc.numFmt = '#,##0';
    cc.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: s.fg } };
    cc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s.bg } };
    cc.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let col = 1; col <= 3; col += 1) r.getCell(col).border = THIN_BORDER;
  });

  if (crossYearCompletedOrders.length > 0) {
    wsSummary.getRow(26).height = 10;
    wsSummary.mergeCells('A27:F27');
    const noteCell = wsSummary.getCell('A27');
    noteCell.value = `შენიშვნა: ამ ფაილში შედის ${crossYearCompletedOrders.length} შეკვეთა, რომელიც შეიქმნა ${year} წელს, მაგრამ დასრულდა სხვა წელს (მათი ჯამები გადადის შესრულების წლის შეჯამებაში).`;
    noteCell.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: COLORS.warnText } };
    noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.warnBg } };
    noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    wsSummary.getRow(27).height = 28;
    for (let col = 1; col <= 6; col += 1) wsSummary.getRow(27).getCell(col).border = THIN_BORDER;
  }

  // =========================================================================
  // SHEET 2: შეკვეთების რეესტრი (Clean, Filterable, Human-Readable Table)
  // =========================================================================
  const wsOrders = wb.addWorksheet(`შეკვეთები ${year}`.slice(0, 31), {
    properties: { tabColor: { argb: COLORS.successText } },
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });

  const orderColDefs = [
    { header: '№', width: 9, align: 'center' as const },
    { header: 'თარიღი', width: 13, align: 'center' as const },
    { header: 'დამკვეთი', width: 24, align: 'left' as const },
    { header: 'ტელეფონი', width: 16, align: 'center' as const },
    { header: 'ფილა / დეტალები', width: 40, align: 'left' as const },
    { header: 'რაოდ.', width: 10, align: 'center' as const },
    { header: 'CNC (₾)', width: 15, align: 'right' as const },
    { header: 'სულ (₾)', width: 15, align: 'right' as const },
    { header: 'სტატუსი', width: 19, align: 'center' as const },
    { header: 'დადასტურება', width: 14, align: 'center' as const },
    { header: 'შესრულება', width: 14, align: 'center' as const },
    { header: 'ინვოისი', width: 10, align: 'center' as const },
    { header: 'ს/კ', width: 14, align: 'center' as const },
    { header: 'ელ-ფოსტა', width: 23, align: 'left' as const },
    { header: 'შენიშვნა', width: 28, align: 'left' as const },
  ];
  wsOrders.columns = orderColDefs.map((d) => ({ width: d.width }));

  // Banner row 1
  wsOrders.mergeCells('A1:O1');
  const oTitle = wsOrders.getCell('A1');
  oTitle.value = `GEODECOR CNC  —  ${year} წლის შეკვეთების რეესტრი`;
  oTitle.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: COLORS.white } };
  oTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.brandDark } };
  oTitle.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsOrders.getRow(1).height = 36;

  // Subtitle row 2
  wsOrders.mergeCells('A2:O2');
  const oSub = wsOrders.getCell('A2');
  oSub.value = `სულ შეკვეთა: ${activeOrders.length}   ·   შესრულებული: ${completedCountLive}   ·   დადასტურებული: ${confirmedOnlyCount}   ·   დასადასტურებელი: ${pendingCount}   ·   ჩამოტვირთულია: ${exportTimestamp}`;
  oSub.font = { name: FONT_NAME, size: 10, color: { argb: COLORS.textMuted } };
  oSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.subHeaderBg } };
  oSub.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsOrders.getRow(2).height = 22;

  wsOrders.getRow(3).height = 8;

  // Header row 4
  const oHeader = wsOrders.getRow(4);
  oHeader.height = 29;
  orderColDefs.forEach((col, idx) => {
    const c = oHeader.getCell(idx + 1);
    c.value = col.header;
    c.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: COLORS.white } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerBg } };
    c.alignment = { horizontal: col.align, vertical: 'middle', wrapText: true };
    c.border = THIN_BORDER;
  });

  if (activeOrders.length === 0) {
    wsOrders.mergeCells('A5:O5');
    const emptyCell = wsOrders.getCell('A5');
    emptyCell.value = `${year} წელს აქტიური შეკვეთები არ არის`;
    emptyCell.font = { name: FONT_NAME, size: 11, italic: true, color: { argb: COLORS.textMuted } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    wsOrders.getRow(5).height = 30;
    for (let col = 1; col <= 15; col += 1) wsOrders.getRow(5).getCell(col).border = THIN_BORDER;
  } else {
    activeOrders.forEach((o, i) => {
      const rIdx = 5 + i;
      const row = wsOrders.getRow(rIdx);
      const isZebra = i % 2 === 1;
      const rowBg = isZebra ? COLORS.zebraBg : COLORS.white;

      const itemsList = o.items || [];
      const itemsText = itemsList
        .map((it) => {
          const priceTxt = Number(it.unitPrice) > 0 ? ` — ${formatCurrencyInline(Number(it.unitPrice))} ₾` : '';
          return `• ${it.name} × ${it.qty}${priceTxt}`;
        })
        .join('\n');
      const totalQty =
        Math.round(itemsList.reduce((acc, it) => acc + (Number(it.qty) || 0), 0) * 100) / 100;

      const statusLabel = o.completed
        ? 'შესრულებული'
        : o.confirmed
          ? 'დადასტურებული'
          : 'დასადასტურებელი';
      const statusBg = o.completed
        ? COLORS.successBg
        : o.confirmed
          ? COLORS.warnBg
          : COLORS.pendingBg;
      const statusFg = o.completed
        ? COLORS.successText
        : o.confirmed
          ? COLORS.warnText
          : COLORS.pendingText;

      const values: Array<string | number> = [
        o.orderNumber,
        formatDateDisplay(o.createdDate),
        o.clientName || '—',
        o.phone || '—',
        itemsText || '—',
        totalQty,
        Number(o.cncCost) || 0,
        Number(o.totalCost) || 0,
        statusLabel,
        formatDateDisplay(o.confirmedDate),
        formatDateDisplay(o.completedDate),
        o.needsInvoice ? 'დიახ' : '—',
        o.taxId || '—',
        o.email || '—',
        o.note || '',
      ];

      values.forEach((v, idx) => {
        const c = row.getCell(idx + 1);
        c.value = v;
        c.alignment = {
          horizontal: orderColDefs[idx].align,
          vertical: 'middle',
          wrapText: idx === 2 || idx === 4 || idx === 13 || idx === 14,
        };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: idx === 8 ? statusBg : rowBg },
        };
        c.border = THIN_BORDER;

        let fontColor = COLORS.textMain;
        let isBold = false;
        if (idx === 0) isBold = true;
        if (idx === 2) isBold = true;
        if (idx === 6) {
          fontColor = COLORS.successText;
          isBold = true;
          c.numFmt = GEL_FMT;
        }
        if (idx === 7) {
          isBold = true;
          c.numFmt = GEL_FMT;
        }
        if (idx === 5) c.numFmt = '#,##0.##';
        if (idx === 8) {
          fontColor = statusFg;
          isBold = true;
        }
        if ((idx === 1 || idx === 3 || idx === 9 || idx === 10 || idx === 11 || idx === 12 || idx === 13) && v === '—') {
          fontColor = COLORS.textLight;
        }
        if (idx === 11 && v === 'დიახ') {
          fontColor = COLORS.infoText;
          isBold = true;
        }
        c.font = { name: FONT_NAME, size: idx === 4 ? 9.5 : 10, bold: isBold, color: { argb: fontColor } };
      });

      const noteLines = o.note ? Math.ceil(o.note.length / 26) : 1;
      const clientLines = o.clientName ? Math.ceil(o.clientName.length / 22) : 1;
      const maxLines = Math.max(1, itemsList.length, noteLines, clientLines);
      row.height = Math.max(23, Math.min(120, maxLines * 16 + 8));
    });

    // Totals footer row
    const lastDataRow = 4 + activeOrders.length;
    const footerRow = wsOrders.getRow(lastDataRow + 1);
    footerRow.height = 28;
    for (let col = 1; col <= 15; col += 1) {
      const c = footerRow.getCell(col);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalsBg } };
      c.border = TOTALS_BORDER;
      c.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: COLORS.textMain } };
      c.alignment = { horizontal: orderColDefs[col - 1].align, vertical: 'middle' };
    }
    footerRow.getCell(1).value = { formula: `COUNTA(A5:A${lastDataRow})` };
    footerRow.getCell(1).numFmt = '#,##0';
    wsOrders.mergeCells(`B${lastDataRow + 1}:E${lastDataRow + 1}`);
    footerRow.getCell(2).value = `სულ ${year} წელი (${activeOrders.length} შეკვეთა)`;
    footerRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    footerRow.getCell(6).value = { formula: `SUM(F5:F${lastDataRow})` };
    footerRow.getCell(6).numFmt = '#,##0.##';
    footerRow.getCell(7).value = { formula: `SUM(G5:G${lastDataRow})` };
    footerRow.getCell(7).numFmt = GEL_FMT;
    footerRow.getCell(7).font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: COLORS.successText } };
    footerRow.getCell(8).value = { formula: `SUM(H5:H${lastDataRow})` };
    footerRow.getCell(8).numFmt = GEL_FMT;

    // Auto-filter on headers through last data row
    wsOrders.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: lastDataRow, column: 15 },
    };
  }

  // Generate buffer and trigger download (Chrome 109 / Windows 7 compatible)
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `GEODECOR_CNC_${year}_არქივი.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
