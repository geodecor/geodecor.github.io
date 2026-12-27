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

export type NestingMode = 'guillotine' | 'common_cut' | 'optimizer' | 'optimiser';

export interface NestingOptions {
  sheetWidthMm: number;
  sheetHeightMm: number;
  trimMm: number;
  kerfMm: number;
  allowRotate: boolean;
  mode?: NestingMode;
  bsuiteOffsetMm?: number;
  materialName?: string;
}

export interface PackSheetsConfig {
  sheetWidth: number;
  sheetHeight: number;
  trim: number;
  kerf: number;
  rotate90Enabled: boolean;
  bsuiteOffsetMm?: number;
  materialName?: string;
}

export interface CommonCutWarning {
  hasSmallPart: boolean;
  hasVeneer: boolean;
  smallPartCount: number;
  minPartDimMm: number | null;
}

export interface PlacedPart {
  id: string;
  instanceId: string;
  sourceId: string;
  label: string;
  refNum: number | null;
  /** X coordinate inside sheet (mm), strictly >= trimMm */
  x: number;
  /** Y coordinate inside sheet (mm), strictly >= trimMm */
  y: number;
  /** Placed width on sheet (mm) */
  w: number;
  /** Placed height on sheet (mm) */
  h: number;
  /** Placed width on sheet (mm) — alias for existing SVG callers */
  widthMm: number;
  /** Placed height on sheet (mm) — alias for existing SVG callers */
  heightMm: number;
  origWidthMm: number;
  origHeightMm: number;
  rotated: boolean;
  sheetIndex: number;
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
  wastePct: number;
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
  wastePercent: number;
  usableWidthMm: number;
  usableHeightMm: number;
  mode: 'guillotine' | 'common_cut' | 'optimizer';
  effectiveKerfMm: number;
  sharedCutCount: number;
  warningFlag: boolean;
  commonCutWarning: CommonCutWarning;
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
    if (placed.x > r.x + EPS) {
      next.push({ x: r.x, y: r.y, w: placed.x - r.x, h: r.h });
    }
    if (placed.x + placed.w < r.x + r.w - EPS) {
      next.push({
        x: placed.x + placed.w,
        y: r.y,
        w: r.x + r.w - (placed.x + placed.w),
        h: r.h,
      });
    }
    if (placed.y > r.y + EPS) {
      next.push({ x: r.x, y: r.y, w: r.w, h: placed.y - r.y });
    }
    if (placed.y + placed.h < r.y + r.h - EPS) {
      next.push({
        x: r.x,
        y: placed.y + placed.h,
        w: r.w,
        h: r.y + r.h - (placed.y + placed.h),
      });
    }
  }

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

type GuillotineSplitRule =
  | 'max_area'
  | 'min_area'
  | 'shorter_axis'
  | 'vertical_first'
  | 'horizontal_first';

type GuillotineFitRule = 'short_side' | 'area_fit' | 'top_left';

/**
 * True Guillotine BSP split: divides the free rectangle edge-to-edge either
 * horizontally or vertically, preserving large contiguous leftover rectangles
 * so subsequent large parts still fit onto the same sheet.
 */
function splitGuillotineBsp(
  rect: FreeRect,
  placedW: number,
  placedH: number,
  rule: GuillotineSplitRule,
): FreeRect[] {
  const remW = rect.w - placedW;
  const remH = rect.h - placedH;
  if (remW <= EPS && remH <= EPS) return [];

  let splitHorizontal: boolean;
  if (rule === 'horizontal_first') {
    splitHorizontal = true;
  } else if (rule === 'vertical_first') {
    splitHorizontal = false;
  } else if (rule === 'shorter_axis') {
    splitHorizontal = remW < remH;
  } else {
    // Horizontal split: right = (remW x placedH), bottom = (rect.w x remH)
    const hMax = Math.max(remW * placedH, rect.w * remH);
    const hMin = Math.min(remW * placedH, rect.w * remH);
    // Vertical split: right = (remW x rect.h), bottom = (placedW x remH)
    const vMax = Math.max(remW * rect.h, placedW * remH);
    const vMin = Math.min(remW * rect.h, placedW * remH);
    splitHorizontal = rule === 'max_area' ? hMax >= vMax : hMin <= vMin;
  }

  const out: FreeRect[] = [];
  if (splitHorizontal) {
    if (remW > EPS && placedH > EPS) {
      out.push({ x: rect.x + placedW, y: rect.y, w: remW, h: placedH });
    }
    if (remH > EPS && rect.w > EPS) {
      out.push({ x: rect.x, y: rect.y + placedH, w: rect.w, h: remH });
    }
  } else {
    if (remW > EPS && rect.h > EPS) {
      out.push({ x: rect.x + placedW, y: rect.y, w: remW, h: rect.h });
    }
    if (remH > EPS && placedW > EPS) {
      out.push({ x: rect.x, y: rect.y + placedH, w: placedW, h: remH });
    }
  }
  return out;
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
  const orients: Array<{ w: number; h: number; rotated: boolean }> = [
    { w: reqW, h: reqH, rotated: false },
  ];
  if (allowRotate && Math.abs(reqW - reqH) > EPS) {
    orients.push({ w: reqH, h: reqW, rotated: true });
  }

  for (const o of orients) {
    for (const r of freeRects) {
      if (o.w <= r.w + EPS && o.h <= r.h + EPS) {
        const leftoverH = Math.abs(r.h - o.h);
        const leftoverW = Math.abs(r.w - o.w);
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
          best = { x: r.x, y: r.y, w: o.w, h: o.h, rotated: o.rotated, shortSideFit, longSideFit };
        }
      }
    }
  }
  return best;
}

function findBestGuillotineSpot(
  freeRects: FreeRect[],
  reqW: number,
  reqH: number,
  allowRotate: boolean,
  fitRule: GuillotineFitRule = 'short_side',
): { rectIdx: number; placement: CandidatePlacement; score: number } | null {
  let bestIdx = -1;
  let bestPlacement: CandidatePlacement | null = null;
  let bestScore = Infinity;
  let bestTie = Infinity;
  const orients: Array<{ w: number; h: number; rotated: boolean }> = [
    { w: reqW, h: reqH, rotated: false },
  ];
  if (allowRotate && Math.abs(reqW - reqH) > EPS) {
    orients.push({ w: reqH, h: reqW, rotated: true });
  }

  for (const o of orients) {
    for (let i = 0; i < freeRects.length; i += 1) {
      const r = freeRects[i];
      if (o.w <= r.w + EPS && o.h <= r.h + EPS) {
        const leftoverW = Math.abs(r.w - o.w);
        const leftoverH = Math.abs(r.h - o.h);
        const shortSideFit = Math.min(leftoverW, leftoverH);
        const longSideFit = Math.max(leftoverW, leftoverH);
        const areaFit = r.w * r.h - o.w * o.h;
        let score: number;
        let tie: number;
        if (fitRule === 'area_fit') {
          score = areaFit;
          tie = shortSideFit;
        } else if (fitRule === 'top_left') {
          score = r.y * 100_000 + r.x;
          tie = shortSideFit;
        } else {
          score = shortSideFit;
          tie = longSideFit;
        }
        if (
          !bestPlacement ||
          score < bestScore - EPS ||
          (Math.abs(score - bestScore) <= EPS && tie < bestTie - EPS) ||
          (Math.abs(score - bestScore) <= EPS &&
            Math.abs(tie - bestTie) <= EPS &&
            (r.y < bestPlacement.y - EPS ||
              (Math.abs(r.y - bestPlacement.y) <= EPS && r.x < bestPlacement.x - EPS)))
        ) {
          bestIdx = i;
          bestScore = score;
          bestTie = tie;
          bestPlacement = {
            x: r.x,
            y: r.y,
            w: o.w,
            h: o.h,
            rotated: o.rotated,
            shortSideFit,
            longSideFit,
          };
        }
      }
    }
  }
  return bestIdx >= 0 && bestPlacement
    ? { rectIdx: bestIdx, placement: bestPlacement, score: bestScore }
    : null;
}

interface ExpandedPiece {
  instanceId: string;
  source: NestingInputPart;
}

interface PassMetrics {
  sheets: NestedSheet[];
  unplaced: UnplacedPartInfo[];
  totalPlacedPieces: number;
  totalPartsAreaSqm: number;
  totalSheetsAreaSqm: number;
  totalUsableAreaSqm: number;
  overallUtilizationPct: number;
  wastePct: number;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function evaluateCommonCutWarning(
  inputParts: NestingInputPart[],
  materialName?: string,
): CommonCutWarning {
  let smallPartCount = 0;
  let minPartDimMm: number | null = null;
  for (const p of inputParts) {
    const minSide = Math.min(p.widthMm, p.heightMm);
    if (minPartDimMm === null || minSide < minPartDimMm) {
      minPartDimMm = minSide;
    }
    if (minSide < 250) {
      smallPartCount += Math.max(1, p.qty);
    }
  }
  const mat = String(materialName || '').toLowerCase();
  const hasVeneer = /შპონ|veneer|shpon/.test(mat);
  return {
    hasSmallPart: smallPartCount > 0,
    hasVeneer,
    smallPartCount,
    minPartDimMm,
  };
}

function makeUnplacedAdder(baseUnplaced: UnplacedPartInfo[]) {
  const unplacedMap = new Map<string, UnplacedPartInfo>();
  for (const u of baseUnplaced) {
    unplacedMap.set(`${u.id}_${u.reason}`, { ...u });
  }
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
  return { unplacedMap, addUnplaced };
}

/**
 * Metric sync: both per-sheet utilization/waste % and overall utilization/waste %
 * use the exact same formula:
 *   utilizationPct = (usedAreaSqm / usableAreaSqm) * 100
 *   wastePct = 100 - utilizationPct
 */
function finalizePass(
  sheetParts: PlacedPart[][],
  unplacedMap: Map<string, UnplacedPartInfo>,
  sheetW: number,
  sheetH: number,
  trimMm: number,
  kerfMm: number,
  usableW: number,
  usableH: number,
): PassMetrics {
  const usableAreaSqm = (usableW * usableH) / 1_000_000;
  const sheetAreaSqm = (sheetW * sheetH) / 1_000_000;

  const sheets: NestedSheet[] = sheetParts.map((parts, idx) => {
    const usedAreaSqm = parts.reduce((s, p) => s + (p.w * p.h) / 1_000_000, 0);
    const utilizationPct =
      usableAreaSqm > 0 ? Math.min(100, (usedAreaSqm / usableAreaSqm) * 100) : 0;
    const wastePct = Math.max(0, 100 - utilizationPct);
    return {
      index: idx + 1,
      widthMm: sheetW,
      heightMm: sheetH,
      trimMm,
      kerfMm,
      usableWidthMm: usableW,
      usableHeightMm: usableH,
      parts,
      usedAreaSqm,
      usableAreaSqm,
      utilizationPct,
      wastePct,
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
    totalPlacedPieces,
    totalPartsAreaSqm,
    totalSheetsAreaSqm,
    totalUsableAreaSqm,
    overallUtilizationPct,
    wastePct,
  };
}

function countSharedCutEdges(sheets: NestedSheet[], kerfMm: number): number {
  const tol = Math.max(1, kerfMm + 0.6);
  let shared = 0;
  for (const sh of sheets) {
    const parts = sh.parts;
    for (let i = 0; i < parts.length; i += 1) {
      const a = parts[i];
      for (let j = i + 1; j < parts.length; j += 1) {
        const b = parts[j];
        const sameH = Math.abs(a.h - b.h) <= EPS && Math.abs(a.y - b.y) <= EPS;
        const sameW = Math.abs(a.w - b.w) <= EPS && Math.abs(a.x - b.x) <= EPS;
        if (sameH) {
          const gapRight = Math.abs(b.x - (a.x + a.w));
          const gapLeft = Math.abs(a.x - (b.x + b.w));
          if ((gapRight <= tol && gapRight >= -0.2) || (gapLeft <= tol && gapLeft >= -0.2)) {
            shared += 1;
          }
        } else if (sameW) {
          const gapBottom = Math.abs(b.y - (a.y + a.h));
          const gapTop = Math.abs(a.y - (b.y + b.h));
          if ((gapBottom <= tol && gapBottom >= -0.2) || (gapTop <= tol && gapTop >= -0.2)) {
            shared += 1;
          }
        }
      }
    }
  }
  return shared;
}

interface GuillotineSheetState {
  freeRects: FreeRect[];
  parts: PlacedPart[];
}

function placeIntoGuillotineSheets(
  sheetStates: GuillotineSheetState[],
  piece: ExpandedPiece,
  trimMm: number,
  kerfMm: number,
  workW: number,
  workH: number,
  rotate90Enabled: boolean,
  splitRule: GuillotineSplitRule,
  addUnplaced: (p: NestingInputPart, qty: number, reason: 'too_large' | 'limit_reached') => void,
  fitRule: GuillotineFitRule = 'short_side',
  existingOnly = false,
): boolean {
  const reqW = piece.source.widthMm + kerfMm;
  const reqH = piece.source.heightMm + kerfMm;

  let chosenSheetIdx = -1;
  let chosenRectIdx = -1;
  let chosenPlacement: CandidatePlacement | null = null;
  let chosenScore = Infinity;

  for (let sIdx = 0; sIdx < sheetStates.length; sIdx += 1) {
    const spot = findBestGuillotineSpot(
      sheetStates[sIdx].freeRects,
      reqW,
      reqH,
      rotate90Enabled,
      fitRule,
    );
    if (spot && (!chosenPlacement || spot.score < chosenScore - EPS)) {
      chosenSheetIdx = sIdx;
      chosenRectIdx = spot.rectIdx;
      chosenPlacement = spot.placement;
      chosenScore = spot.score;
    }
  }

  if (chosenSheetIdx === -1) {
    if (existingOnly) return false;
    if (sheetStates.length >= MAX_SHEETS) {
      addUnplaced(piece.source, 1, 'limit_reached');
      return false;
    }
    const nextSheet: GuillotineSheetState = {
      // Inflate usable bounds by +kerfMm ONCE so outer edges flush with trimMm
      // and kerf is counted strictly once between neighboring contours.
      freeRects: [{ x: trimMm, y: trimMm, w: workW + kerfMm, h: workH + kerfMm }],
      parts: [],
    };
    const spot = findBestGuillotineSpot(
      nextSheet.freeRects,
      reqW,
      reqH,
      rotate90Enabled,
      fitRule,
    );
    if (!spot) {
      addUnplaced(piece.source, 1, 'too_large');
      return false;
    }
    sheetStates.push(nextSheet);
    chosenSheetIdx = sheetStates.length - 1;
    chosenRectIdx = spot.rectIdx;
    chosenPlacement = spot.placement;
  }

  if (!chosenPlacement || chosenRectIdx < 0) return false;
  const targetSheet = sheetStates[chosenSheetIdx];
  const targetRect = targetSheet.freeRects[chosenRectIdx];
  const placedW = chosenPlacement.rotated ? piece.source.heightMm : piece.source.widthMm;
  const placedH = chosenPlacement.rotated ? piece.source.widthMm : piece.source.heightMm;

  targetSheet.parts.push({
    id: piece.instanceId,
    instanceId: piece.instanceId,
    sourceId: piece.source.id,
    label: piece.source.label,
    refNum: piece.source.refNum,
    x: round1(chosenPlacement.x),
    y: round1(chosenPlacement.y),
    w: placedW,
    h: placedH,
    widthMm: placedW,
    heightMm: placedH,
    origWidthMm: piece.source.widthMm,
    origHeightMm: piece.source.heightMm,
    rotated: chosenPlacement.rotated,
    sheetIndex: chosenSheetIdx,
  });

  const splitRects = splitGuillotineBsp(
    targetRect,
    chosenPlacement.w,
    chosenPlacement.h,
    splitRule,
  );
  targetSheet.freeRects.splice(chosenRectIdx, 1, ...splitRects);
  return true;
}

/**
 * True Guillotine BSP packer:
 * - Divides the sheet / remaining free rectangle edge-to-edge horizontally or vertically
 *   so large and small parts fill remaining pockets efficiently on the same sheet.
 * - trim is subtracted once from sheet margins; kerf is counted once between contours.
 */
function runGuillotineBspPass(
  expanded: ExpandedPiece[],
  baseUnplaced: UnplacedPartInfo[],
  sheetW: number,
  sheetH: number,
  trimMm: number,
  kerfMm: number,
  workW: number,
  workH: number,
  sortBy: 'height' | 'area' | 'max_side',
  rotate90Enabled: boolean,
  splitRule: GuillotineSplitRule = 'max_area',
  fitRule: GuillotineFitRule = 'short_side',
): PassMetrics {
  const { unplacedMap, addUnplaced } = makeUnplacedAdder(baseUnplaced);
  const sorted = [...expanded].sort((a, b) => {
    const aw = a.source.widthMm;
    const ah = a.source.heightMm;
    const bw = b.source.widthMm;
    const bh = b.source.heightMm;
    if (sortBy === 'area') {
      const areaDiff = bw * bh - aw * ah;
      if (areaDiff !== 0) return areaDiff;
    } else if (sortBy === 'max_side') {
      const maxDiff = Math.max(bw, bh) - Math.max(aw, ah);
      if (maxDiff !== 0) return maxDiff;
      const areaDiff = bw * bh - aw * ah;
      if (areaDiff !== 0) return areaDiff;
    }
    if (bh !== ah) return bh - ah;
    return bw - aw;
  });

  const sheetStates: GuillotineSheetState[] = [];
  for (const piece of sorted) {
    placeIntoGuillotineSheets(
      sheetStates,
      piece,
      trimMm,
      kerfMm,
      workW,
      workH,
      rotate90Enabled,
      splitRule,
      addUnplaced,
      fitRule,
    );
  }

  return finalizePass(
    sheetStates.map((st) => st.parts),
    unplacedMap,
    sheetW,
    sheetH,
    trimMm,
    kerfMm,
    workW,
    workH,
  );
}

/**
 * Common Cut packer:
 * 1) Groups identical parts (e.g. 972x865) into compact rectangular blocks (zero extra padding,
 *    single shared kerf cut line between neighboring pieces inside the block).
 * 2) Places blocks (unrotated or 90°-rotated) into sheets using Guillotine BSP (single kerf).
 * 3) If a block cannot fit on an existing sheet as-is, checks if its pieces fit into existing
 *    free pockets via Guillotine BSP before opening a new sheet.
 * 4) Fills remaining free space on those sheets with any leftover single parts via Guillotine BSP.
 */
function cloneSheetStates(states: GuillotineSheetState[]): GuillotineSheetState[] {
  return states.map((st) => ({
    freeRects: st.freeRects.map((r) => ({ ...r })),
    parts: st.parts.map((p) => ({ ...p })),
  }));
}

function runCommonCutBlockPass(
  expanded: ExpandedPiece[],
  baseUnplaced: UnplacedPartInfo[],
  sheetW: number,
  sheetH: number,
  trimMm: number,
  kerfMm: number,
  workW: number,
  workH: number,
  rotate90Enabled: boolean,
  splitRule: GuillotineSplitRule = 'max_area',
  gridMode: 'aspect' | 'wide' | 'tall' = 'aspect',
  includeSinglesInSort = false,
): { metrics: PassMetrics; sharedCutCount: number } {
  const { unplacedMap, addUnplaced } = makeUnplacedAdder(baseUnplaced);
  const sharedGap = kerfMm; // Single shared kerf cut line, zero extra padding

  // Group identical size parts (rotation-invariant if rotate90Enabled)
  const groupMap = new Map<string, ExpandedPiece[]>();
  for (const piece of expanded) {
    const key = rotate90Enabled
      ? `${Math.min(piece.source.widthMm, piece.source.heightMm)}x${Math.max(piece.source.widthMm, piece.source.heightMm)}`
      : `${piece.source.widthMm}x${piece.source.heightMm}`;
    const list = groupMap.get(key);
    if (list) list.push(piece);
    else groupMap.set(key, [piece]);
  }

  interface BlockPlan {
    pieces: ExpandedPiece[];
    cols: number;
    rows: number;
    cellW: number;
    cellH: number;
    rotated: boolean;
    blockW: number;
    blockH: number;
    area: number;
  }

  const blockPlans: BlockPlan[] = [];
  const leftovers: ExpandedPiece[] = [];

  const groups = Array.from(groupMap.values()).sort((ga, gb) => {
    const aArea = ga.length * ga[0].source.widthMm * ga[0].source.heightMm;
    const bArea = gb.length * gb[0].source.widthMm * gb[0].source.heightMm;
    return bArea - aArea;
  });

  const pickBestGrid = (
    count: number,
    srcW: number,
    srcH: number,
  ): { cols: number; rows: number; cellW: number; cellH: number; rotated: boolean; blockW: number; blockH: number } | null => {
    const orients: Array<{ w: number; h: number; rotated: boolean }> = [
      { w: srcW, h: srcH, rotated: false },
    ];
    if (rotate90Enabled && srcW !== srcH) {
      orients.push({ w: srcH, h: srcW, rotated: true });
    }
    let best: { cols: number; rows: number; cellW: number; cellH: number; rotated: boolean; blockW: number; blockH: number; score: number } | null = null;
    for (const o of orients) {
      for (let cols = 1; cols <= count; cols += 1) {
        if (count % cols !== 0) continue;
        const rows = count / cols;
        const blockW = cols * o.w + (cols - 1) * sharedGap;
        const blockH = rows * o.h + (rows - 1) * sharedGap;
        if (blockW <= workW + EPS && blockH <= workH + EPS) {
          let score: number;
          if (gridMode === 'wide') {
            score = blockH / Math.max(1, blockW) + (workW - blockW) / Math.max(1, workW) * 0.5;
          } else if (gridMode === 'tall') {
            score = blockW / Math.max(1, blockH) + (workH - blockH) / Math.max(1, workH) * 0.5;
          } else {
            const aspectDiff = Math.abs(blockW / blockH - workW / workH);
            const wasteRatio = 1 - (blockW * blockH) / (workW * workH);
            score = aspectDiff + wasteRatio * 0.25;
          }
          if (!best || score < best.score) {
            best = { cols, rows, cellW: o.w, cellH: o.h, rotated: o.rotated, blockW, blockH, score };
          }
        }
      }
    }
    return best
      ? {
          cols: best.cols,
          rows: best.rows,
          cellW: best.cellW,
          cellH: best.cellH,
          rotated: best.rotated,
          blockW: best.blockW,
          blockH: best.blockH,
        }
      : null;
  };

  for (const grp of groups) {
    let remaining = [...grp];
    while (remaining.length >= 2) {
      const sample = remaining[0].source;
      let chosenGrid = pickBestGrid(remaining.length, sample.widthMm, sample.heightMm);
      let takeCount = remaining.length;

      if (!chosenGrid) {
        for (let k = remaining.length - 1; k >= 2; k -= 1) {
          const g = pickBestGrid(k, sample.widthMm, sample.heightMm);
          if (g) {
            chosenGrid = g;
            takeCount = k;
            break;
          }
        }
      }

      if (!chosenGrid) break;
      const chunk = remaining.slice(0, takeCount);
      remaining = remaining.slice(takeCount);
      blockPlans.push({
        pieces: chunk,
        ...chosenGrid,
        area: chosenGrid.blockW * chosenGrid.blockH,
      });
    }
    leftovers.push(...remaining);
  }

  if (includeSinglesInSort && leftovers.length > 0) {
    const promoted: ExpandedPiece[] = [];
    const remainingSingles: ExpandedPiece[] = [];
    for (const p of leftovers) {
      if (Math.max(p.source.widthMm, p.source.heightMm) >= Math.min(workW, workH) * 0.5) {
        promoted.push(p);
      } else {
        remainingSingles.push(p);
      }
    }
    for (const p of promoted) {
      blockPlans.push({
        pieces: [p],
        cols: 1,
        rows: 1,
        cellW: p.source.widthMm,
        cellH: p.source.heightMm,
        rotated: false,
        blockW: p.source.widthMm,
        blockH: p.source.heightMm,
        area: p.source.widthMm * p.source.heightMm,
      });
    }
    leftovers.length = 0;
    leftovers.push(...remainingSingles);
  }

  // Sort blocks largest area first
  blockPlans.sort((a, b) => b.area - a.area);

  let sheetStates: GuillotineSheetState[] = [];
  for (const blk of blockPlans) {
    const reqW = blk.blockW + kerfMm;
    const reqH = blk.blockH + kerfMm;

    let chosenSheetIdx = -1;
    let chosenRectIdx = -1;
    let chosenSpot: { rectIdx: number; placement: CandidatePlacement; score: number } | null = null;

    // Allow whole-block 90° rotation when rotate90Enabled (transposes grid cells with same shared kerf)
    for (let sIdx = 0; sIdx < sheetStates.length; sIdx += 1) {
      const spot = findBestGuillotineSpot(
        sheetStates[sIdx].freeRects,
        reqW,
        reqH,
        rotate90Enabled,
        'short_side',
      );
      if (spot && (!chosenSpot || spot.score < chosenSpot.score - EPS)) {
        chosenSheetIdx = sIdx;
        chosenRectIdx = spot.rectIdx;
        chosenSpot = spot;
      }
    }

    // If block doesn't fit as a whole on existing sheets, try placing its individual pieces
    // into existing free pockets (never spill to an extra sheet if the parts actually fit!)
    if (chosenSheetIdx === -1 && sheetStates.length > 0) {
      const trialStates = cloneSheetStates(sheetStates);
      let allFit = true;
      for (const piece of blk.pieces) {
        const placed = placeIntoGuillotineSheets(
          trialStates,
          piece,
          trimMm,
          kerfMm,
          workW,
          workH,
          rotate90Enabled,
          splitRule,
          addUnplaced,
          'short_side',
          true,
        );
        if (!placed) {
          allFit = false;
          break;
        }
      }
      if (allFit) {
        sheetStates = trialStates;
        continue;
      }
    }

    if (chosenSheetIdx === -1) {
      if (sheetStates.length >= MAX_SHEETS) {
        for (const piece of blk.pieces) {
          addUnplaced(piece.source, 1, 'limit_reached');
        }
        continue;
      }
      const nextSheet: GuillotineSheetState = {
        freeRects: [{ x: trimMm, y: trimMm, w: workW + kerfMm, h: workH + kerfMm }],
        parts: [],
      };
      const spot = findBestGuillotineSpot(
        nextSheet.freeRects,
        reqW,
        reqH,
        rotate90Enabled,
        'short_side',
      );
      if (!spot) {
        leftovers.push(...blk.pieces);
        continue;
      }
      sheetStates.push(nextSheet);
      chosenSheetIdx = sheetStates.length - 1;
      chosenRectIdx = spot.rectIdx;
      chosenSpot = spot;
    }

    if (!chosenSpot || chosenRectIdx < 0) continue;
    const targetSheet = sheetStates[chosenSheetIdx];
    const targetRect = targetSheet.freeRects[chosenRectIdx];
    const startX = chosenSpot.placement.x;
    const startY = chosenSpot.placement.y;
    const blockRotated = chosenSpot.placement.rotated;
    const effCols = blockRotated ? blk.rows : blk.cols;
    const effRows = blockRotated ? blk.cols : blk.rows;
    const effCellW = blockRotated ? blk.cellH : blk.cellW;
    const effCellH = blockRotated ? blk.cellW : blk.cellH;
    const effRotated = blockRotated ? !blk.rotated : blk.rotated;

    // Expand grid cells into real coordinates with single shared kerf cut line
    for (let r = 0; r < effRows; r += 1) {
      for (let c = 0; c < effCols; c += 1) {
        const piece = blk.pieces[r * effCols + c];
        if (!piece) continue;
        targetSheet.parts.push({
          id: piece.instanceId,
          instanceId: piece.instanceId,
          sourceId: piece.source.id,
          label: piece.source.label,
          refNum: piece.source.refNum,
          x: round1(startX + c * (effCellW + sharedGap)),
          y: round1(startY + r * (effCellH + sharedGap)),
          w: effCellW,
          h: effCellH,
          widthMm: effCellW,
          heightMm: effCellH,
          origWidthMm: piece.source.widthMm,
          origHeightMm: piece.source.heightMm,
          rotated: effRotated,
          sheetIndex: chosenSheetIdx,
        });
      }
    }

    const splitRects = splitGuillotineBsp(
      targetRect,
      chosenSpot.placement.w,
      chosenSpot.placement.h,
      splitRule,
    );
    targetSheet.freeRects.splice(chosenRectIdx, 1, ...splitRects);
  }

  // Fill remaining free space on existing sheets using Guillotine BSP (sort biggest area first)
  leftovers.sort((a, b) => {
    const areaDiff = b.source.widthMm * b.source.heightMm - a.source.widthMm * a.source.heightMm;
    if (areaDiff !== 0) return areaDiff;
    return Math.max(b.source.widthMm, b.source.heightMm) - Math.max(a.source.widthMm, a.source.heightMm);
  });
  for (const piece of leftovers) {
    placeIntoGuillotineSheets(
      sheetStates,
      piece,
      trimMm,
      kerfMm,
      workW,
      workH,
      rotate90Enabled,
      splitRule,
      addUnplaced,
      'short_side',
    );
  }

  const metrics = finalizePass(
    sheetStates.map((st) => st.parts),
    unplacedMap,
    sheetW,
    sheetH,
    trimMm,
    kerfMm,
    workW,
    workH,
  );
  return {
    metrics,
    sharedCutCount: countSharedCutEdges(metrics.sheets, sharedGap),
  };
}

/**
 * MaxRects Best-Short-Side-Fit packer (used by Optimizer variants c & d).
 */
function runMaxRectsPass(
  expanded: ExpandedPiece[],
  baseUnplaced: UnplacedPartInfo[],
  sheetW: number,
  sheetH: number,
  trimMm: number,
  kerfMm: number,
  workW: number,
  workH: number,
  sortBy: 'max_side' | 'area',
  rotate90Enabled: boolean,
): PassMetrics {
  const { unplacedMap, addUnplaced } = makeUnplacedAdder(baseUnplaced);
  const sorted = [...expanded].sort((a, b) => {
    const aw = a.source.widthMm;
    const ah = a.source.heightMm;
    const bw = b.source.widthMm;
    const bh = b.source.heightMm;
    if (sortBy === 'area') {
      const areaDiff = bw * bh - aw * ah;
      if (areaDiff !== 0) return areaDiff;
    }
    const maxA = Math.max(aw, ah);
    const maxB = Math.max(bw, bh);
    if (maxB !== maxA) return maxB - maxA;
    return bw * bh - aw * ah;
  });

  interface SheetState {
    freeRects: FreeRect[];
    parts: PlacedPart[];
  }
  const sheetStates: SheetState[] = [];
  const createSheet = (): SheetState => ({
    freeRects: [{ x: trimMm, y: trimMm, w: workW + kerfMm, h: workH + kerfMm }],
    parts: [],
  });

  for (const piece of sorted) {
    const reqW = piece.source.widthMm + kerfMm;
    const reqH = piece.source.heightMm + kerfMm;

    let chosenSheetIdx = -1;
    let chosenPlacement: CandidatePlacement | null = null;

    for (let sIdx = 0; sIdx < sheetStates.length; sIdx += 1) {
      const candidate = findBestPlacement(sheetStates[sIdx].freeRects, reqW, reqH, rotate90Enabled);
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
      const candidate = findBestPlacement(nextSheet.freeRects, reqW, reqH, rotate90Enabled);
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
      id: piece.instanceId,
      instanceId: piece.instanceId,
      sourceId: piece.source.id,
      label: piece.source.label,
      refNum: piece.source.refNum,
      x: round1(chosenPlacement.x),
      y: round1(chosenPlacement.y),
      w: placedW,
      h: placedH,
      widthMm: placedW,
      heightMm: placedH,
      origWidthMm: piece.source.widthMm,
      origHeightMm: piece.source.heightMm,
      rotated: chosenPlacement.rotated,
      sheetIndex: chosenSheetIdx,
    });

    targetSheet.freeRects = splitFreeRects(targetSheet.freeRects, {
      x: chosenPlacement.x,
      y: chosenPlacement.y,
      w: chosenPlacement.w,
      h: chosenPlacement.h,
    });
  }

  return finalizePass(
    sheetStates.map((st) => st.parts),
    unplacedMap,
    sheetW,
    sheetH,
    trimMm,
    kerfMm,
    workW,
    workH,
  );
}

function isBetterPass(candidate: PassMetrics, currentBest: PassMetrics): boolean {
  const candUnplaced = candidate.unplaced.reduce((s, u) => s + u.qty, 0);
  const bestUnplaced = currentBest.unplaced.reduce((s, u) => s + u.qty, 0);
  if (candUnplaced !== bestUnplaced) return candUnplaced < bestUnplaced;
  if (candidate.sheets.length !== currentBest.sheets.length) {
    return candidate.sheets.length < currentBest.sheets.length;
  }
  return candidate.wastePct < currentBest.wastePct - EPS;
}

/**
 * Primary sheet packing entry point:
 *   packSheets(items, config, mode)
 * - 'guillotine': true Guillotine BSP splitting (horizontal/vertical edge-to-edge split)
 * - 'common_cut': compact identical-part blocks (single shared kerf, zero extra padding)
 *   + Guillotine BSP filler for remaining space
 * - 'optimizer': runs Guillotine BSP (height/area) + MaxRects (maxSide/area) and picks
 *   fewest sheets, then lowest wastePercent
 */
export function packSheets(
  items: NestingInputPart[],
  config: PackSheetsConfig,
  mode: NestingMode = 'guillotine',
): NestingResult {
  const normalizedMode: 'guillotine' | 'common_cut' | 'optimizer' =
    mode === 'optimiser' || mode === 'optimizer'
      ? 'optimizer'
      : mode === 'common_cut'
        ? 'common_cut'
        : 'guillotine';

  const sheetW = Math.max(100, Number(config.sheetWidth) || 2800);
  const sheetH = Math.max(100, Number(config.sheetHeight) || 2100);
  const trimMm = Math.max(0, Number(config.trim) || 0);
  const kerfMm = Math.max(0, Number(config.kerf) || 0);
  const bsuiteOffsetMm = Number.isFinite(Number(config.bsuiteOffsetMm))
    ? Number(config.bsuiteOffsetMm)
    : 0;
  const effectiveKerfMm = Math.max(0, Math.round((kerfMm + bsuiteOffsetMm) * 100) / 100);
  const rotate90Enabled = Boolean(config.rotate90Enabled);

  const workW = Math.max(0, sheetW - trimMm * 2);
  const workH = Math.max(0, sheetH - trimMm * 2);

  const totalInputPieces = items.reduce((s, p) => s + Math.max(0, p.qty), 0);
  const commonCutWarning = evaluateCommonCutWarning(items, config.materialName);
  const warningFlag = commonCutWarning.hasSmallPart;

  if (items.length === 0 || workW <= 0 || workH <= 0) {
    const unplaced: UnplacedPartInfo[] =
      workW <= 0 || workH <= 0
        ? items.map((p) => ({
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
      wastePercent: 0,
      usableWidthMm: workW,
      usableHeightMm: workH,
      mode: normalizedMode,
      effectiveKerfMm,
      sharedCutCount: 0,
      warningFlag,
      commonCutWarning,
    };
  }

  const { unplacedMap: baseMap, addUnplaced: addBaseUnplaced } = makeUnplacedAdder([]);
  const expanded: ExpandedPiece[] = [];
  for (const part of items) {
    const fitsNormal = part.widthMm <= workW + EPS && part.heightMm <= workH + EPS;
    const fitsRot = rotate90Enabled && part.heightMm <= workW + EPS && part.widthMm <= workH + EPS;
    if (!fitsNormal && !fitsRot) {
      addBaseUnplaced(part, part.qty, 'too_large');
      continue;
    }
    for (let i = 0; i < part.qty; i += 1) {
      if (expanded.length >= MAX_EXPANDED_PIECES) {
        addBaseUnplaced(part, part.qty - i, 'limit_reached');
        break;
      }
      expanded.push({ instanceId: `${part.id}_${i + 1}`, source: part });
    }
  }
  const baseUnplaced = Array.from(baseMap.values());

  let chosen: PassMetrics;
  let sharedCutCount = 0;

  if (normalizedMode === 'guillotine') {
    const gCandidates: PassMetrics[] = [
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'height',
        rotate90Enabled,
        'max_area',
        'short_side',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'area',
        rotate90Enabled,
        'max_area',
        'short_side',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'area',
        rotate90Enabled,
        'shorter_axis',
        'short_side',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'max_side',
        rotate90Enabled,
        'vertical_first',
        'area_fit',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'max_side',
        rotate90Enabled,
        'horizontal_first',
        'area_fit',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'height',
        rotate90Enabled,
        'vertical_first',
        'top_left',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'height',
        rotate90Enabled,
        'horizontal_first',
        'top_left',
      ),
    ];
    chosen = gCandidates[0];
    for (let i = 1; i < gCandidates.length; i += 1) {
      if (isBetterPass(gCandidates[i], chosen)) {
        chosen = gCandidates[i];
      }
    }
  } else if (normalizedMode === 'common_cut') {
    const ccVariants: Array<{
      split: GuillotineSplitRule;
      grid: 'aspect' | 'wide' | 'tall';
      includeSingles?: boolean;
    }> = [
      { split: 'max_area', grid: 'aspect' },
      { split: 'vertical_first', grid: 'aspect' },
      { split: 'horizontal_first', grid: 'wide' },
      { split: 'vertical_first', grid: 'tall' },
      { split: 'horizontal_first', grid: 'wide', includeSingles: true },
      { split: 'vertical_first', grid: 'wide', includeSingles: true },
      { split: 'vertical_first', grid: 'aspect', includeSingles: true },
    ];
    let bestCc = runCommonCutBlockPass(
      expanded,
      baseUnplaced,
      sheetW,
      sheetH,
      trimMm,
      effectiveKerfMm,
      workW,
      workH,
      rotate90Enabled,
      ccVariants[0].split,
      ccVariants[0].grid,
      Boolean(ccVariants[0].includeSingles),
    );
    for (let i = 1; i < ccVariants.length; i += 1) {
      const cand = runCommonCutBlockPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        rotate90Enabled,
        ccVariants[i].split,
        ccVariants[i].grid,
        Boolean(ccVariants[i].includeSingles),
      );
      const isStrictlyBetter = isBetterPass(cand.metrics, bestCc.metrics);
      const isSameSheetsAndWaste =
        cand.metrics.unplaced.reduce((s, u) => s + u.qty, 0) ===
          bestCc.metrics.unplaced.reduce((s, u) => s + u.qty, 0) &&
        cand.metrics.sheets.length === bestCc.metrics.sheets.length &&
        Math.abs(cand.metrics.wastePct - bestCc.metrics.wastePct) <= EPS;
      if (isStrictlyBetter || (isSameSheetsAndWaste && cand.sharedCutCount > bestCc.sharedCutCount)) {
        bestCc = cand;
      }
    }
    chosen = bestCc.metrics;
    sharedCutCount = bestCc.sharedCutCount;
  } else {
    // 4 optimizer variants:
    // a) Guillotine BSP (sort by height)
    // b) Guillotine BSP (sort by area)
    // c) MaxRects (sort by maxSide, allow 90° rotation if rotate90Enabled)
    // d) MaxRects (sort by area, allow 90° rotation if rotate90Enabled)
    const variants: PassMetrics[] = [
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'height',
        rotate90Enabled,
        'max_area',
      ),
      runGuillotineBspPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'area',
        rotate90Enabled,
        'max_area',
      ),
      runMaxRectsPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'max_side',
        rotate90Enabled,
      ),
      runMaxRectsPass(
        expanded,
        baseUnplaced,
        sheetW,
        sheetH,
        trimMm,
        effectiveKerfMm,
        workW,
        workH,
        'area',
        rotate90Enabled,
      ),
    ];

    chosen = variants[0];
    for (let i = 1; i < variants.length; i += 1) {
      if (isBetterPass(variants[i], chosen)) {
        chosen = variants[i];
      }
    }
  }

  return {
    ...chosen,
    totalInputPieces,
    wastePercent: chosen.wastePct,
    usableWidthMm: workW,
    usableHeightMm: workH,
    mode: normalizedMode,
    effectiveKerfMm,
    sharedCutCount,
    warningFlag,
    commonCutWarning,
  };
}

/**
 * Compatibility wrapper around packSheets.
 */
export function runSheetNesting(
  inputParts: NestingInputPart[],
  options: NestingOptions,
): NestingResult {
  return packSheets(
    inputParts,
    {
      sheetWidth: options.sheetWidthMm,
      sheetHeight: options.sheetHeightMm,
      trim: options.trimMm,
      kerf: options.kerfMm,
      rotate90Enabled: options.allowRotate,
      bsuiteOffsetMm: options.bsuiteOffsetMm,
      materialName: options.materialName,
    },
    options.mode || 'guillotine',
  );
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
