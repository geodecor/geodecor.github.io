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
  if (!iso || typeof iso !== 'string') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso.trim();
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function formatTimestampNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
  indigoBg: 'FFE0E7FF',
  indigoText: 'FF3730A3',
  orderDivider: 'FF94A3B8',
  innerLine: 'FFE2E8F0',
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
  archiveTotals?: { monthCounts: number[]; monthCncTotals: number[]; archivedOrdersCount?: number } | null,
  rateConfigs?: Array<{ label: string; percent: number }>
): Promise<void> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const activeRates =
    Array.isArray(rateConfigs) && rateConfigs.length > 0
      ? rateConfigs.slice(0, 5).map((r, i) => ({
          label: (r.label || '').trim() || `განაკვეთი ${i + 1}`,
          percent: Number(r.percent) || 0,
        }))
      : [
          { label: 'განაკვეთი 1', percent: rate1 },
          { label: 'განაკვეთი 2', percent: rate2 },
        ];
  const totalSummaryCols = 3 + activeRates.length + 1;
  const colLetter = (idx1: number) => String.fromCharCode(64 + idx1);
  const lastCol = colLetter(totalSummaryCols);
  const RATE_ARGB_PALETTE = [
    COLORS.infoText,
    COLORS.orangeText,
    'FF6D28D9',
    'FFBE185D',
    'FF0F766E',
  ];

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
    ...activeRates.map(() => ({ width: 20 })),
    { width: 14 }, // Share %
  ];

  // Title banner
  wsSummary.mergeCells(`A1:${lastCol}1`);
  const sumTitle = wsSummary.getCell('A1');
  sumTitle.value = `GEODECOR CNC  —  ${year} წლის შეჯამება`;
  sumTitle.font = { name: FONT_NAME, size: 17, bold: true, color: { argb: COLORS.white } };
  sumTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.brandDark } };
  sumTitle.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsSummary.getRow(1).height = 38;

  wsSummary.mergeCells(`A2:${lastCol}2`);
  const sumSub = wsSummary.getCell('A2');
  sumSub.value =
    `ექსპორტის თარიღი: ${exportTimestamp}` +
    activeRates.map((r) => `   ·   ${r.label}: ${r.percent}%`).join('') +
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
      rangeTitle: `E4:${lastCol}4`,
      rangeVal: `E5:${lastCol}5`,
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
    ...activeRates.map((r) => `${r.label} (${r.percent}%)`),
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
      horizontal: idx === 0 ? 'left' : idx === 1 || idx === totalSummaryCols - 1 ? 'center' : 'right',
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

    activeRates.forEach((rate, rIdx) => {
      const cRate = row.getCell(4 + rIdx);
      cRate.value = { formula: `ROUND(C${rowIdx}*${rate.percent}/100,2)` };
      cRate.numFmt = GEL_FMT;
      cRate.alignment = { horizontal: 'right', vertical: 'middle' };
      cRate.font = {
        name: FONT_NAME,
        size: 11,
        color: { argb: isMuted ? COLORS.textLight : RATE_ARGB_PALETTE[rIdx % RATE_ARGB_PALETTE.length] },
      };
    });

    const cShare = row.getCell(totalSummaryCols);
    cShare.value = { formula: `IF($C$20>0,C${rowIdx}/$C$20,0)` };
    cShare.numFmt = '0.0%';
    cShare.alignment = { horizontal: 'center', vertical: 'middle' };
    cShare.font = {
      name: FONT_NAME,
      size: 10,
      color: { argb: isMuted ? COLORS.textLight : COLORS.textMuted },
    };

    for (let col = 1; col <= totalSummaryCols; col += 1) {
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
    ...activeRates.map((_, rIdx) => {
      const l = colLetter(4 + rIdx);
      return {
        val: { formula: `SUM(${l}8:${l}19)` },
        fmt: GEL_FMT,
        align: 'right' as const,
        color: RATE_ARGB_PALETTE[rIdx % RATE_ARGB_PALETTE.length],
      };
    }),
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
    wsSummary.mergeCells(`A27:${lastCol}27`);
    const noteCell = wsSummary.getCell('A27');
    noteCell.value = `შენიშვნა: ამ ფაილში შედის ${crossYearCompletedOrders.length} შეკვეთა, რომელიც შეიქმნა ${year} წელს, მაგრამ დასრულდა სხვა წელს (მათი ჯამები გადადის შესრულების წლის შეჯამებაში).`;
    noteCell.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: COLORS.warnText } };
    noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.warnBg } };
    noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    wsSummary.getRow(27).height = 28;
    for (let col = 1; col <= totalSummaryCols; col += 1) wsSummary.getRow(27).getCell(col).border = THIN_BORDER;
  }

  // =========================================================================
  // SHEET 2: შეკვეთების რეესტრი (Site-matching, Lossless Round-Trip Table)
  // One row per board item; order-level fields sit on the first row of each
  // order so Excel SUM formulas and re-import both stay 100% exact.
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
    { header: '№', width: 8, align: 'center' as const },
    { header: 'წელი', width: 9, align: 'center' as const },
    { header: 'მიღების თარიღი', width: 15, align: 'center' as const },
    { header: 'დამკვეთი', width: 24, align: 'left' as const },
    { header: 'ტელეფონი', width: 16, align: 'center' as const },
    { header: 'ელ-ფოსტა', width: 23, align: 'left' as const },
    { header: 'ფილა', width: 34, align: 'left' as const },
    { header: 'რაოდენობა', width: 12, align: 'center' as const },
    { header: 'ერთეულის ფასი (₾)', width: 16, align: 'right' as const },
    { header: 'ინდივიდ.', width: 10, align: 'center' as const },
    { header: 'CNC (₾)', width: 14, align: 'right' as const },
    { header: 'სულ (₾)', width: 15, align: 'right' as const },
    { header: 'ხელით ჯამი', width: 11, align: 'center' as const },
    { header: 'ინვოისი', width: 10, align: 'center' as const },
    { header: 'ს/კ', width: 15, align: 'center' as const },
    { header: 'დადასტურებული', width: 14, align: 'center' as const },
    { header: 'დადასტურების თარიღი', width: 16, align: 'center' as const },
    { header: 'შესრულებული', width: 14, align: 'center' as const },
    { header: 'შესრულების თარიღი', width: 16, align: 'center' as const },
    { header: 'შენიშვნა', width: 30, align: 'left' as const },
  ];
  const colCount = orderColDefs.length;
  wsOrders.columns = orderColDefs.map((d) => ({ width: d.width }));

  // Banner row 1
  wsOrders.mergeCells('A1:T1');
  const oTitle = wsOrders.getCell('A1');
  oTitle.value = `GEODECOR CNC  —  ${year} წლის შეკვეთების რეესტრი`;
  oTitle.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: COLORS.white } };
  oTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.brandDark } };
  oTitle.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsOrders.getRow(1).height = 36;

  // Subtitle row 2
  wsOrders.mergeCells('A2:T2');
  const oSub = wsOrders.getCell('A2');
  oSub.value = `სულ შეკვეთა: ${activeOrders.length}   ·   შესრულებული: ${completedCountLive}   ·   დადასტურებული: ${confirmedOnlyCount}   ·   დასადასტურებელი: ${pendingCount}   ·   ჩამოტვირთულია: ${exportTimestamp}   ·   (ფაილი მზადაა უკუ-იმპორტისთვის)`;
  oSub.font = { name: FONT_NAME, size: 10, color: { argb: COLORS.textMuted } };
  oSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.subHeaderBg } };
  oSub.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  wsOrders.getRow(2).height = 22;

  wsOrders.getRow(3).height = 8;

  // Header row 4
  const oHeader = wsOrders.getRow(4);
  oHeader.height = 32;
  orderColDefs.forEach((col, idx) => {
    const c = oHeader.getCell(idx + 1);
    c.value = col.header;
    c.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: COLORS.white } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerBg } };
    c.alignment = { horizontal: col.align, vertical: 'middle', wrapText: true };
    c.border = {
      top: { style: 'thin', color: { argb: COLORS.brandDark } },
      left: { style: 'thin', color: { argb: COLORS.borderDark } },
      bottom: { style: 'medium', color: { argb: COLORS.brandAccent } },
      right: { style: 'thin', color: { argb: COLORS.borderDark } },
    };
  });

  if (activeOrders.length === 0) {
    wsOrders.mergeCells('A5:T5');
    const emptyCell = wsOrders.getCell('A5');
    emptyCell.value = `${year} წელს აქტიური შეკვეთები არ არის`;
    emptyCell.font = { name: FONT_NAME, size: 11, italic: true, color: { argb: COLORS.textMuted } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    wsOrders.getRow(5).height = 30;
    for (let col = 1; col <= colCount; col += 1) wsOrders.getRow(5).getCell(col).border = THIN_BORDER;
  } else {
    let curRowIdx = 5;

    activeOrders.forEach((o, orderIdx) => {
      const isZebra = orderIdx % 2 === 1;
      const rowBg = isZebra ? COLORS.zebraBg : COLORS.white;
      const itemsList =
        o.items && o.items.length > 0
          ? o.items
          : [{ name: 'CNC სამუშაო', qty: 0, unitPrice: 0, isCustom: true }];

      itemsList.forEach((it, itemIdx) => {
        const isFirst = itemIdx === 0;
        const isLast = itemIdx === itemsList.length - 1;
        const row = wsOrders.getRow(curRowIdx);
        curRowIdx += 1;

        const safeItemQty = Number(it.qty) || 0;
        const safeUnitPrice = Number(it.unitPrice) || 0;
        const isCustomItem = Boolean(it.isCustom);

        const values: Array<string | number> = isFirst
          ? [
              o.orderNumber,
              o.year || year,
              formatDateDisplay(o.createdDate),
              o.clientName || '',
              o.phone || '',
              o.email || '',
              it.name || '',
              safeItemQty,
              safeUnitPrice,
              isCustomItem ? 'დიახ' : '',
              Number(o.cncCost) || 0,
              Number(o.totalCost) || 0,
              o.manualTotal ? 'დიახ' : '',
              o.needsInvoice ? 'დიახ' : '',
              o.taxId || '',
              o.confirmed ? 'დიახ' : '',
              o.confirmed ? formatDateDisplay(o.confirmedDate) : '',
              o.completed ? 'დიახ' : '',
              o.completed ? formatDateDisplay(o.completedDate) : '',
              o.note || '',
            ]
          : [
              '',
              '',
              '',
              '',
              '',
              '',
              it.name || '',
              safeItemQty,
              safeUnitPrice,
              isCustomItem ? 'დიახ' : '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
            ];

        const cellBorder = {
          top: {
            style: 'thin' as const,
            color: { argb: isFirst ? COLORS.border : COLORS.innerLine },
          },
          left: { style: 'thin' as const, color: { argb: COLORS.innerLine } },
          bottom: {
            style: isLast ? ('thin' as const) : ('hair' as const),
            color: { argb: isLast ? COLORS.orderDivider : COLORS.innerLine },
          },
          right: { style: 'thin' as const, color: { argb: COLORS.innerLine } },
        };

        values.forEach((v, idx) => {
          const c = row.getCell(idx + 1);
          c.value = v;
          c.alignment = {
            horizontal: orderColDefs[idx].align,
            vertical: 'middle',
            wrapText: idx === 3 || idx === 5 || idx === 6 || idx === 19,
          };

          let fillArgb = rowBg;
          let fontColor = COLORS.textMain;
          let isBold = false;

          if (idx === 0 && isFirst) isBold = true;
          if (idx === 1 && isFirst) fontColor = COLORS.textMuted;
          if (idx === 3 && isFirst) isBold = true;
          if (idx === 6 && !isFirst) fontColor = COLORS.textMuted;
          if (idx === 7) c.numFmt = '#,##0.##';
          if (idx === 8) c.numFmt = GEL_FMT;
          if (idx === 9 && v === 'დიახ') {
            fillArgb = COLORS.pendingBg;
            fontColor = COLORS.textMuted;
            isBold = true;
          }
          if (idx === 10 && isFirst) {
            fontColor = COLORS.successText;
            isBold = true;
            c.numFmt = GEL_FMT;
          }
          if (idx === 11 && isFirst) {
            isBold = true;
            c.numFmt = GEL_FMT;
          }
          if (idx === 12 && v === 'დიახ') {
            fillArgb = COLORS.indigoBg;
            fontColor = COLORS.indigoText;
            isBold = true;
          }
          if (idx === 13 && v === 'დიახ') {
            fillArgb = COLORS.infoBg;
            fontColor = COLORS.infoText;
            isBold = true;
          }
          if (idx === 15 && v === 'დიახ') {
            fillArgb = COLORS.warnBg;
            fontColor = COLORS.warnText;
            isBold = true;
          }
          if (idx === 17 && v === 'დიახ') {
            fillArgb = COLORS.successBg;
            fontColor = COLORS.successText;
            isBold = true;
          }
          if (idx === 19 && isFirst) {
            fontColor = COLORS.textMuted;
          }

          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
          c.border = cellBorder;
          c.font = {
            name: FONT_NAME,
            size: idx === 6 || idx === 19 ? 9.5 : 10,
            bold: isBold,
            color: { argb: fontColor },
          };
        });

        const boardLines = it.name ? Math.ceil(it.name.length / 30) : 1;
        const noteLines = isFirst && o.note ? Math.ceil(o.note.length / 26) : 1;
        const clientLines = isFirst && o.clientName ? Math.ceil(o.clientName.length / 22) : 1;
        const maxLines = Math.max(1, boardLines, noteLines, clientLines);
        row.height = Math.max(22, Math.min(96, maxLines * 15 + 7));
      });
    });

    // Totals footer row
    const lastDataRow = curRowIdx - 1;
    const footerRow = wsOrders.getRow(lastDataRow + 1);
    footerRow.height = 28;
    for (let col = 1; col <= colCount; col += 1) {
      const c = footerRow.getCell(col);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalsBg } };
      c.border = TOTALS_BORDER;
      c.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: COLORS.textMain } };
      c.alignment = { horizontal: orderColDefs[col - 1].align, vertical: 'middle' };
    }
    footerRow.getCell(1).value = { formula: `COUNTA(D5:D${lastDataRow})` };
    footerRow.getCell(1).numFmt = '#,##0';
    wsOrders.mergeCells(`B${lastDataRow + 1}:F${lastDataRow + 1}`);
    footerRow.getCell(2).value = `სულ ${year} წელი (${activeOrders.length} შეკვეთა)`;
    footerRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    footerRow.getCell(8).value = { formula: `SUM(H5:H${lastDataRow})` };
    footerRow.getCell(8).numFmt = '#,##0.##';
    footerRow.getCell(11).value = { formula: `SUM(K5:K${lastDataRow})` };
    footerRow.getCell(11).numFmt = GEL_FMT;
    footerRow.getCell(11).font = {
      name: FONT_NAME,
      size: 10.5,
      bold: true,
      color: { argb: COLORS.successText },
    };
    footerRow.getCell(12).value = { formula: `SUM(L5:L${lastDataRow})` };
    footerRow.getCell(12).numFmt = GEL_FMT;

    // Auto-filter on headers through last data row
    wsOrders.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: lastDataRow, column: colCount },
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
