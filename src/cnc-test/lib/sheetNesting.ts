import { CncPart } from '../types/cnc';
import { calculateDimensionStats, DimensionUnit } from './dimensionStats';

export interface NestingInputPart {
  id: string;
  label: string;
  refNum: number | null;
  widthMm: number;
  heightMm: number;
  qty: number;
}

export interface NestingOptions {
  sheetWidthMm: number;
  sheetHeightMm: number;
  trimMm: number;
  kerfMm: number;
  allowRotate: boolean;
}

export interface PlacedPart {
  instanceId: string;
  sourceId: string;
  label: string;
  refNum: number | null;
  /** X coordinate inside sheet (mm), strictly >= trimMm */
  x: number;
  /** Y coordinate inside sheet (mm), strictly >= trimMm */
  y: number;
  /** Placed width on sheet (mm) */
  widthMm: number;
  /** Placed height on sheet (mm) */
  heightMm: number;
  origWidthMm: number;
  origHeightMm: number;
  rotated: boolean;
}

export interface NestedSheet {
  index: number;
  widthMm: number;
  heightMm: number;
  trimMm: number;
  kerfMm: number;
  usableWidthMm: number;
  usableHeightMm: number;
  parts: PlacedPart[];
  usedAreaSqm: number;
  usableAreaSqm: number;
  utilizationPct: number;
}

export interface UnplacedPartInfo {
  id: string;
  label: string;
  refNum: number | null;
  widthMm: number;
  heightMm: number;
  qty: number;
  reason: 'too_large' | 'limit_reached';
}

export interface NestingResult {
  sheets: NestedSheet[];
  unplaced: UnplacedPartInfo[];
  totalInputPieces: number;
  totalPlacedPieces: number;
  totalPartsAreaSqm: number;
  totalSheetsAreaSqm: number;
  totalUsableAreaSqm: number;
  overallUtilizationPct: number;
  wastePct: number;
  usableWidthMm: number;
  usableHeightMm: number;
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_EXPANDED_PIECES = 500;
const MAX_SHEETS = 60;
const EPS = 1e-6;

export function extractNestingParts(
  dimensionNotes: string[],
  parts: CncPart[],
  unit: DimensionUnit = 'mm',
): NestingInputPart[] {
  const stats = calculateDimensionStats(dimensionNotes, parts, unit);
  const result: NestingInputPart[] = [];

  for (const item of stats.items) {
    if (item.isLinearOnly) continue;
    const widthMm = Math.round(item.lengthM * 1000);
    const heightMm = Math.round(item.widthM * 1000);
    if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm < 1 || heightMm < 1) {
      continue;
    }
    const qty = Math.max(1, Math.min(1000, Math.round(item.qty) || 1));
    result.push({
      id: item.id,
      label: item.rawLabel,
      refNum: item.refNum,
      widthMm,
      heightMm,
      qty,
    });
  }

  return result;
}

function rectsIntersect(a: FreeRect, b: FreeRect): boolean {
  return (
    a.x < b.x + b.w - EPS &&
    a.x + a.w > b.x + EPS &&
    a.y < b.y + b.h - EPS &&
    a.y + a.h > b.y + EPS
  );
}

function isRectContained(inner: FreeRect, outer: FreeRect): boolean {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    inner.x + inner.w <= outer.x + outer.w + EPS &&
    inner.y + inner.h <= outer.y + outer.h + EPS
  );
}

function splitFreeRects(freeRects: FreeRect[], placed: FreeRect): FreeRect[] {
  const next: FreeRect[] = [];
  for (const r of freeRects) {
    if (!rectsIntersect(r, placed)) {
      next.push(r);
      continue;
    }
    // Left slice
    if (placed.x > r.x + EPS) {
      next.push({ x: r.x, y: r.y, w: placed.x - r.x, h: r.h });
    }
    // Right slice
    if (placed.x + placed.w < r.x + r.w - EPS) {
      next.push({
        x: placed.x + placed.w,
        y: r.y,
        w: r.x + r.w - (placed.x + placed.w),
        h: r.h,
      });
    }
    // Top slice
    if (placed.y > r.y + EPS) {
      next.push({ x: r.x, y: r.y, w: r.w, h: placed.y - r.y });
    }
    // Bottom slice
    if (placed.y + placed.h < r.y + r.h - EPS) {
      next.push({
        x: r.x,
        y: placed.y + placed.h,
        w: r.w,
        h: r.y + r.h - (placed.y + placed.h),
      });
    }
  }

  // Prune redundant rectangles strictly contained in another rectangle
  const pruned: FreeRect[] = [];
  for (let i = 0; i < next.length; i += 1) {
    const a = next[i];
    if (a.w <= EPS || a.h <= EPS) continue;
    let contained = false;
    for (let j = 0; j < next.length; j += 1) {
      if (i === j) continue;
      if (isRectContained(a, next[j])) {
        contained = true;
        break;
      }
    }
    if (!contained) pruned.push(a);
  }
  return pruned;
}

interface CandidatePlacement {
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
  shortSideFit: number;
  longSideFit: number;
}

function findBestPlacement(
  freeRects: FreeRect[],
  reqW: number,
  reqH: number,
  allowRotate: boolean,
): CandidatePlacement | null {
  let best: CandidatePlacement | null = null;

  const tryOrient = (w: number, h: number, rotated: boolean) => {
    for (const r of freeRects) {
      if (w <= r.w + EPS && h <= r.h + EPS) {
        const leftoverH = Math.abs(r.h - h);
        const leftoverW = Math.abs(r.w - w);
        const shortSideFit = Math.min(leftoverW, leftoverH);
        const longSideFit = Math.max(leftoverW, leftoverH);
        if (
          !best ||
          shortSideFit < best.shortSideFit - EPS ||
          (Math.abs(shortSideFit - best.shortSideFit) <= EPS &&
            longSideFit < best.longSideFit - EPS) ||
          (Math.abs(shortSideFit - best.shortSideFit) <= EPS &&
            Math.abs(longSideFit - best.longSideFit) <= EPS &&
            (r.y < best.y - EPS || (Math.abs(r.y - best.y) <= EPS && r.x < best.x - EPS)))
        ) {
          best = { x: r.x, y: r.y, w, h, rotated, shortSideFit, longSideFit };
        }
      }
    }
  };

  tryOrient(reqW, reqH, false);
  if (allowRotate && Math.abs(reqW - reqH) > EPS) {
    tryOrient(reqH, reqW, true);
  }
  return best;
}

/**
 * Packs rectangular parts onto sheets using MaxRects Best-Short-Side-Fit.
 * Every part sits strictly inside [trimMm, sheetDim - trimMm] and every pair
 * of neighboring parts is separated by at least kerfMm (router bit diameter).
 */
export function runSheetNesting(
  inputParts: NestingInputPart[],
  options: NestingOptions,
): NestingResult {
  const sheetW = Math.max(100, Number(options.sheetWidthMm) || 2800);
  const sheetH = Math.max(100, Number(options.sheetHeightMm) || 2100);
  const trimMm = Math.max(0, Number(options.trimMm) || 0);
  const kerfMm = Math.max(0, Number(options.kerfMm) || 0);
  const allowRotate = Boolean(options.allowRotate);

  const usableW = Math.max(0, sheetW - trimMm * 2);
  const usableH = Math.max(0, sheetH - trimMm * 2);

  const totalInputPieces = inputParts.reduce((s, p) => s + Math.max(0, p.qty), 0);

  if (inputParts.length === 0 || usableW <= 0 || usableH <= 0) {
    const unplaced: UnplacedPartInfo[] =
      usableW <= 0 || usableH <= 0
        ? inputParts.map((p) => ({
            id: p.id,
            label: p.label,
            refNum: p.refNum,
            widthMm: p.widthMm,
            heightMm: p.heightMm,
            qty: p.qty,
            reason: 'too_large',
          }))
        : [];
    return {
      sheets: [],
      unplaced,
      totalInputPieces,
      totalPlacedPieces: 0,
      totalPartsAreaSqm: 0,
      totalSheetsAreaSqm: 0,
      totalUsableAreaSqm: 0,
      overallUtilizationPct: 0,
      wastePct: 0,
      usableWidthMm: usableW,
      usableHeightMm: usableH,
    };
  }

  const unplacedMap = new Map<string, UnplacedPartInfo>();
  const addUnplaced = (p: NestingInputPart, qty: number, reason: 'too_large' | 'limit_reached') => {
    const key = `${p.id}_${reason}`;
    const existing = unplacedMap.get(key);
    if (existing) {
      existing.qty += qty;
    } else {
      unplacedMap.set(key, {
        id: p.id,
        label: p.label,
        refNum: p.refNum,
        widthMm: p.widthMm,
        heightMm: p.heightMm,
        qty,
        reason,
      });
    }
  };

  interface ExpandedPiece {
    instanceId: string;
    source: NestingInputPart;
  }
  const expanded: ExpandedPiece[] = [];
  for (const part of inputParts) {
    const fitsNormal = part.widthMm <= usableW + EPS && part.heightMm <= usableH + EPS;
    const fitsRot = allowRotate && part.heightMm <= usableW + EPS && part.widthMm <= usableH + EPS;
    if (!fitsNormal && !fitsRot) {
      addUnplaced(part, part.qty, 'too_large');
      continue;
    }
    for (let i = 0; i < part.qty; i += 1) {
      if (expanded.length >= MAX_EXPANDED_PIECES) {
        addUnplaced(part, part.qty - i, 'limit_reached');
        break;
      }
      expanded.push({ instanceId: `${part.id}_${i + 1}`, source: part });
    }
  }

  // Sort biggest edge first, then largest area first
  expanded.sort((a, b) => {
    const maxA = Math.max(a.source.widthMm, a.source.heightMm);
    const maxB = Math.max(b.source.widthMm, b.source.heightMm);
    if (maxB !== maxA) return maxB - maxA;
    return b.source.widthMm * b.source.heightMm - a.source.widthMm * a.source.heightMm;
  });

  // Inflate usable bounds by +kerfMm so every part consumes (part + kerf) while outer parts
  // still flush tightly against the trim boundary with zero wasted outer kerf.
  interface SheetState {
    freeRects: FreeRect[];
    parts: PlacedPart[];
  }
  const sheetStates: SheetState[] = [];
  const createSheet = (): SheetState => ({
    freeRects: [{ x: trimMm, y: trimMm, w: usableW + kerfMm, h: usableH + kerfMm }],
    parts: [],
  });

  for (const piece of expanded) {
    const reqW = piece.source.widthMm + kerfMm;
    const reqH = piece.source.heightMm + kerfMm;

    let chosenSheetIdx = -1;
    let chosenPlacement: CandidatePlacement | null = null;

    for (let sIdx = 0; sIdx < sheetStates.length; sIdx += 1) {
      const candidate = findBestPlacement(sheetStates[sIdx].freeRects, reqW, reqH, allowRotate);
      if (
        candidate &&
        (!chosenPlacement || candidate.shortSideFit < chosenPlacement.shortSideFit - EPS)
      ) {
        chosenSheetIdx = sIdx;
        chosenPlacement = candidate;
      }
    }

    if (chosenSheetIdx === -1) {
      if (sheetStates.length >= MAX_SHEETS) {
        addUnplaced(piece.source, 1, 'limit_reached');
        continue;
      }
      const nextSheet = createSheet();
      const candidate = findBestPlacement(nextSheet.freeRects, reqW, reqH, allowRotate);
      if (!candidate) {
        addUnplaced(piece.source, 1, 'too_large');
        continue;
      }
      sheetStates.push(nextSheet);
      chosenSheetIdx = sheetStates.length - 1;
      chosenPlacement = candidate;
    }

    if (!chosenPlacement) continue;
    const targetSheet = sheetStates[chosenSheetIdx];
    const placedW = chosenPlacement.rotated ? piece.source.heightMm : piece.source.widthMm;
    const placedH = chosenPlacement.rotated ? piece.source.widthMm : piece.source.heightMm;

    targetSheet.parts.push({
      instanceId: piece.instanceId,
      sourceId: piece.source.id,
      label: piece.source.label,
      refNum: piece.source.refNum,
      x: Math.round(chosenPlacement.x * 10) / 10,
      y: Math.round(chosenPlacement.y * 10) / 10,
      widthMm: placedW,
      heightMm: placedH,
      origWidthMm: piece.source.widthMm,
      origHeightMm: piece.source.heightMm,
      rotated: chosenPlacement.rotated,
    });

    targetSheet.freeRects = splitFreeRects(targetSheet.freeRects, {
      x: chosenPlacement.x,
      y: chosenPlacement.y,
      w: chosenPlacement.w,
      h: chosenPlacement.h,
    });
  }

  const usableAreaSqm = (usableW * usableH) / 1_000_000;
  const sheetAreaSqm = (sheetW * sheetH) / 1_000_000;

  const sheets: NestedSheet[] = sheetStates.map((st, idx) => {
    const usedAreaSqm = st.parts.reduce((s, p) => s + (p.widthMm * p.heightMm) / 1_000_000, 0);
    const utilizationPct =
      usableAreaSqm > 0 ? Math.min(100, (usedAreaSqm / usableAreaSqm) * 100) : 0;
    return {
      index: idx + 1,
      widthMm: sheetW,
      heightMm: sheetH,
      trimMm,
      kerfMm,
      usableWidthMm: usableW,
      usableHeightMm: usableH,
      parts: st.parts,
      usedAreaSqm,
      usableAreaSqm,
      utilizationPct,
    };
  });

  const totalPlacedPieces = sheets.reduce((s, sh) => s + sh.parts.length, 0);
  const totalPartsAreaSqm = sheets.reduce((s, sh) => s + sh.usedAreaSqm, 0);
  const totalSheetsAreaSqm = sheets.length * sheetAreaSqm;
  const totalUsableAreaSqm = sheets.length * usableAreaSqm;
  const overallUtilizationPct =
    totalUsableAreaSqm > 0 ? Math.min(100, (totalPartsAreaSqm / totalUsableAreaSqm) * 100) : 0;
  const wastePct = sheets.length > 0 ? Math.max(0, 100 - overallUtilizationPct) : 0;

  return {
    sheets,
    unplaced: Array.from(unplacedMap.values()),
    totalInputPieces,
    totalPlacedPieces,
    totalPartsAreaSqm,
    totalSheetsAreaSqm,
    totalUsableAreaSqm,
    overallUtilizationPct,
    wastePct,
    usableWidthMm: usableW,
    usableHeightMm: usableH,
  };
}

export function buildNestedSheetSvg(sheet: NestedSheet): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const rectLines = sheet.parts
    .map((p) => {
      const fontSize = Math.max(18, Math.min(58, Math.min(p.widthMm, p.heightMm) * 0.22));
      const label = `${p.refNum ? `#${p.refNum} ` : ''}${p.widthMm}x${p.heightMm}${p.rotated ? ' R' : ''}`;
      return [
        `<rect x="${p.x}" y="${p.y}" width="${p.widthMm}" height="${p.heightMm}" fill="#EFF6FF" stroke="#1D4ED8" stroke-width="2" />`,
        `<text x="${p.x + p.widthMm / 2}" y="${p.y + p.heightMm / 2}" text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="${fontSize.toFixed(1)}" fill="#0F172A">${esc(label)}</text>`,
      ].join('\n  ');
    })
    .join('\n  ');

  const trimRect =
    sheet.trimMm > 0
      ? `<rect x="${sheet.trimMm}" y="${sheet.trimMm}" width="${sheet.usableWidthMm}" height="${sheet.usableHeightMm}" fill="none" stroke="#94A3B8" stroke-width="2" stroke-dasharray="14 8" />`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.widthMm}mm" height="${sheet.heightMm}mm" viewBox="0 0 ${sheet.widthMm} ${sheet.heightMm}">
  <rect x="0" y="0" width="${sheet.widthMm}" height="${sheet.heightMm}" fill="#FFFFFF" stroke="#0F172A" stroke-width="3" />
  ${trimRect}
  ${rectLines}
</svg>`;
}
