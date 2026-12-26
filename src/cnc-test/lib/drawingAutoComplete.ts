import { DrawingElement, DrawingLayer, DrawingPoint, FIELD_LIMITS } from '../types/cnc';

export interface SavedShapeTemplate {
  id: string;
  name: string;
  elements: DrawingElement[];
  widthMm: number;
  heightMm: number;
}

export interface AutoCompleteSuggestion {
  id: string;
  kind: 'pattern' | 'symmetry' | 'saved_shape' | 'close_contour';
  label: string;
  detail: string;
  score: number;
  elements: DrawingElement[];
}

interface Vec {
  dx: number;
  dy: number;
}

interface SegNode {
  id: string;
  layer: DrawingLayer;
  a: DrawingPoint;
  b: DrawingPoint;
  isBaseCandidate: boolean;
}

function makeGhostId(prefix: string, idx: number): string {
  return `ghost_${prefix}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
}

function dist(a: DrawingPoint, b: DrawingPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function vecLen(v: Vec): number {
  return Math.hypot(v.dx, v.dy);
}

function roundCoord(n: number): number {
  return Math.round(n);
}

function vectorsSimilar(a: Vec, b: Vec): boolean {
  const la = vecLen(a);
  const lb = vecLen(b);
  if (la < 4 || lb < 4) return false;
  const lenRatio = Math.min(la, lb) / Math.max(la, lb);
  if (lenRatio < 0.62) return false;
  const dot = (a.dx * b.dx + a.dy * b.dy) / (la * lb);
  return dot >= 0.93; // ~21° angle tolerance
}

/**
 * Convert line elements and multi-segment freehand polylines into clean
 * undirected segment nodes for topological chain extraction.
 */
function extractSegments(elements: DrawingElement[]): SegNode[] {
  const segs: SegNode[] = [];
  for (const el of elements) {
    if (el.type === 'line') {
      const a = { x: el.x1, y: el.y1 };
      const b = { x: el.x2, y: el.y2 };
      if (dist(a, b) >= 4) {
        segs.push({ id: el.id, layer: el.layer, a, b, isBaseCandidate: false });
      }
    } else if (el.type === 'freehand' && el.points.length >= 2) {
      // Simplify overly dense freehand points into straighter key segments
      const simplified = simplifyPolyline(el.points, 8);
      for (let i = 0; i < simplified.length - 1; i++) {
        const a = simplified[i];
        const b = simplified[i + 1];
        if (dist(a, b) >= 8) {
          segs.push({ id: `${el.id}_${i}`, layer: el.layer, a, b, isBaseCandidate: false });
        }
      }
    }
  }
  return segs;
}

function perpendicularDist(pt: DrawingPoint, a: DrawingPoint, b: DrawingPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return dist(pt, a);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function simplifyPolyline(pts: DrawingPoint[], eps: number): DrawingPoint[] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let index = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpendicularDist(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > eps) {
    const left = simplifyPolyline(pts.slice(0, index + 1), eps);
    const right = simplifyPolyline(pts.slice(index), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function mergeCollinearPoints(points: DrawingPoint[], tol: number): DrawingPoint[] {
  if (points.length <= 2) return points;
  const out: DrawingPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const next = points[i + 1];
    const v1: Vec = { dx: curr.x - prev.x, dy: curr.y - prev.y };
    const v2: Vec = { dx: next.x - curr.x, dy: next.y - curr.y };
    const l1 = vecLen(v1);
    const l2 = vecLen(v2);
    if (l1 < tol * 0.5) continue;
    if (l2 > 1 && (v1.dx * v2.dx + v1.dy * v2.dy) / (l1 * l2) > 0.996) {
      continue;
    }
    out.push(curr);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Find the longest open connected polyline chains across line segments.
 */
function buildChains(segs: SegNode[], tol: number): { points: DrawingPoint[]; layer: DrawingLayer }[] {
  if (segs.length === 0) return [];

  const samePt = (p1: DrawingPoint, p2: DrawingPoint) => dist(p1, p2) <= tol;
  const used = new Array<boolean>(segs.length).fill(false);

  const countDegree = (pt: DrawingPoint, layer: DrawingLayer): number => {
    let c = 0;
    for (const s of segs) {
      if (s.layer !== layer) continue;
      if (samePt(s.a, pt) || samePt(s.b, pt)) c++;
    }
    return c;
  };

  const chains: { points: DrawingPoint[]; layer: DrawingLayer }[] = [];

  const traceFrom = (startSegIdx: number, startAtB: boolean) => {
    used[startSegIdx] = true;
    const layer = segs[startSegIdx].layer;
    const pts: DrawingPoint[] = startAtB
      ? [segs[startSegIdx].b, segs[startSegIdx].a]
      : [segs[startSegIdx].a, segs[startSegIdx].b];

    let extended = true;
    while (extended) {
      extended = false;
      const tail = pts[pts.length - 1];
      let bestIdx = -1;
      let bestReverse = false;
      let bestDist = Infinity;

      for (let i = 0; i < segs.length; i++) {
        if (used[i] || segs[i].layer !== layer) continue;
        const da = dist(tail, segs[i].a);
        const db = dist(tail, segs[i].b);
        if (da <= tol && da < bestDist) {
          bestDist = da;
          bestIdx = i;
          bestReverse = false;
        }
        if (db <= tol && db < bestDist) {
          bestDist = db;
          bestIdx = i;
          bestReverse = true;
        }
      }

      if (bestIdx >= 0) {
        used[bestIdx] = true;
        const nextPt = bestReverse ? segs[bestIdx].a : segs[bestIdx].b;
        pts.push(nextPt);
        extended = true;
      }
    }

    chains.push({ points: mergeCollinearPoints(pts, tol), layer });
  };

  // Start from open endpoints (degree === 1) first so chains trace end-to-end
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const degA = countDegree(segs[i].a, segs[i].layer);
    const degB = countDegree(segs[i].b, segs[i].layer);
    if (degA === 1) {
      traceFrom(i, false);
    } else if (degB === 1) {
      traceFrom(i, true);
    }
  }

  for (let i = 0; i < segs.length; i++) {
    if (!used[i]) {
      traceFrom(i, false);
    }
  }

  chains.sort((a, b) => b.points.length - a.points.length);
  return chains;
}

interface BaseLineInfo {
  leftPt: DrawingPoint;
  rightPt: DrawingPoint;
  y: number;
  length: number;
  layer: DrawingLayer;
}

function findBaseLine(segs: SegNode[], tol: number): BaseLineInfo | null {
  let best: BaseLineInfo | null = null;
  let maxY = -Infinity;
  let minY = Infinity;
  for (const s of segs) {
    maxY = Math.max(maxY, s.a.y, s.b.y);
    minY = Math.min(minY, s.a.y, s.b.y);
  }
  const totalH = Math.max(1, maxY - minY);

  for (const s of segs) {
    const dx = Math.abs(s.b.x - s.a.x);
    const dy = Math.abs(s.b.y - s.a.y);
    const isHorizontal = dy <= Math.max(tol * 0.4, dx * 0.04);
    if (!isHorizontal || dx < 120) continue;

    const avgY = (s.a.y + s.b.y) / 2;
    const nearBottom = avgY >= maxY - Math.max(tol, totalH * 0.25);
    if (!nearBottom) continue;

    if (!best || dx > best.length) {
      const leftPt = s.a.x <= s.b.x ? s.a : s.b;
      const rightPt = s.a.x <= s.b.x ? s.b : s.a;
      best = { leftPt, rightPt, y: avgY, length: dx, layer: s.layer };
    }
  }
  return best;
}

/**
 * Given a chain that may include the base line and vertical left/right wall,
 * isolate the active top profile sub-chain running left-to-right.
 */
function isolateProfilePoints(
  points: DrawingPoint[],
  base: BaseLineInfo | null,
  tol: number,
): { profilePts: DrawingPoint[]; flipped: boolean; wallX?: number; targetX?: number; baseY?: number } | null {
  if (points.length < 3) return null;

  if (!base) {
    // Orient left-to-right
    const first = points[0];
    const last = points[points.length - 1];
    const flipped = first.x > last.x;
    const pts = flipped ? [...points].reverse() : [...points];
    return { profilePts: pts, flipped };
  }

  // Case 1: The base line is INSIDE this same chain
  let baseSegIdx = -1;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const isHoriz = Math.abs(b.y - a.y) <= Math.max(tol * 0.4, Math.abs(b.x - a.x) * 0.05);
    const sameY = Math.abs((a.y + b.y) / 2 - base.y) <= tol;
    const len = Math.abs(b.x - a.x);
    if (isHoriz && sameY && len >= base.length * 0.85) {
      baseSegIdx = i;
      break;
    }
  }

  let candidate: DrawingPoint[];
  if (baseSegIdx >= 0) {
    const before = points.slice(0, baseSegIdx + 1);
    const after = points.slice(baseSegIdx + 1);
    candidate = before.length >= after.length ? before.reverse() : after;
  } else {
    candidate = [...points];
  }

  // Remove the leading base-touching corner & vertical wall so profilePts starts at top edge
  while (
    candidate.length >= 3 &&
    Math.abs(candidate[0].y - base.y) <= tol
  ) {
    candidate.shift();
  }

  // Determine whether profile grows rightward from left wall or leftward from right wall
  if (candidate.length < 2) return null;

  const first = candidate[0];
  const last = candidate[candidate.length - 1];
  const distFirstLeft = Math.abs(first.x - base.leftPt.x);
  const distFirstRight = Math.abs(first.x - base.rightPt.x);

  if (distFirstLeft <= distFirstRight) {
    // Profile moves rightward toward base.rightPt.x
    if (last.x < base.rightPt.x - tol * 0.8) {
      return {
        profilePts: candidate,
        flipped: false,
        wallX: base.leftPt.x,
        targetX: base.rightPt.x,
        baseY: base.y,
      };
    }
  } else {
    // Profile moves leftward toward base.leftPt.x — mirror coordinates mentally by flipping X later
    if (last.x > base.leftPt.x + tol * 0.8) {
      return {
        profilePts: candidate,
        flipped: true,
        wallX: base.rightPt.x,
        targetX: base.leftPt.x,
        baseY: base.y,
      };
    }
  }

  return null;
}

interface PeriodMatch {
  startIdx: number;
  period: number;
  matchedCount: number;
  averagedUnit: Vec[];
  leadIn: Vec[];
  phase: number;
  score: number;
}

/**
 * Detect a repeating motif inside a sequence of directed profile vectors.
 * Handles an optional lead-in chamfer (e.g. 0..2 segments) and partial final cycles.
 */
function detectRepeatingPeriod(vecs: Vec[]): PeriodMatch | null {
  const n = vecs.length;
  if (n < 4) return null;

  let best: PeriodMatch | null = null;

  const maxLead = Math.min(3, n - 3);
  for (let start = 0; start <= maxLead; start++) {
    const body = vecs.slice(start);
    const m = body.length;
    if (m < 3) continue;

    const maxP = Math.min(8, Math.floor(m - 1));
    for (let P = 2; P <= maxP; P++) {
      // Check how many segments after the first period match the periodic pattern
      let matched = 0;
      let totalChecks = 0;
      let allMatch = true;

      for (let i = P; i < m; i++) {
        totalChecks++;
        if (vectorsSimilar(body[i], body[i % P])) {
          matched++;
        } else {
          allMatch = false;
          break;
        }
      }

      if (!allMatch || matched < 2) continue;

      // Require positive horizontal progression per cycle so we advance cleanly
      const avgUnit: Vec[] = [];
      let cycleDx = 0;
      let cycleDy = 0;
      for (let slot = 0; slot < P; slot++) {
        let sx = 0;
        let sy = 0;
        let cnt = 0;
        for (let i = slot; i < m; i += P) {
          sx += body[i].dx;
          sy += body[i].dy;
          cnt++;
        }
        const v = { dx: sx / cnt, dy: sy / cnt };
        avgUnit.push(v);
        cycleDx += v.dx;
        cycleDy += v.dy;
      }

      if (Math.abs(cycleDx) < 15) continue;
      // Avoid steeply drifting patterns (keep profiles roughly horizontal)
      if (Math.abs(cycleDy) > Math.abs(cycleDx) * 0.45) continue;

      const phase = m % P;
      const fullCyclesCompleted = Math.floor(m / P);
      // Favor full repeated periods, strong match count, smaller concise P, and short lead-in
      const score =
        matched * 1.4 +
        fullCyclesCompleted * 1.8 -
        start * 0.25 -
        P * 0.08 +
        (totalChecks >= P ? 2.5 : 0);

      if (!best || score > best.score) {
        best = {
          startIdx: start,
          period: P,
          matchedCount: matched,
          averagedUnit: avgUnit,
          leadIn: vecs.slice(0, start),
          phase,
          score,
        };
      }
    }
  }

  return best;
}

function buildPatternSuggestion(
  chains: { points: DrawingPoint[]; layer: DrawingLayer }[],
  base: BaseLineInfo | null,
  tol: number,
  maxAllowedElements: number,
): AutoCompleteSuggestion | null {
  if (maxAllowedElements < 2) return null;

  for (const chain of chains) {
    const isolated = isolateProfilePoints(chain.points, base, tol);
    if (!isolated || isolated.profilePts.length < 5) continue;

    // Ensure profile points move along +X during analysis (mirror X if right-to-left)
    const dir = isolated.flipped ? -1 : 1;
    const pts = isolated.profilePts;
    const vecs: Vec[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      vecs.push({
        dx: (pts[i + 1].x - pts[i].x) * dir,
        dy: pts[i + 1].y - pts[i].y,
      });
    }

    const match = detectRepeatingPeriod(vecs);
    if (!match) continue;

    // Calculate lead-in chamfer mirroring if the profile started with an angled chamfer
    // (even when the chamfer itself repeats inside the periodic motif at startIdx === 0)
    const firstSeg = vecs[0];
    const leadInVec =
      match.leadIn.length > 0
        ? match.leadIn[0]
        : firstSeg && firstSeg.dx > 5 && Math.abs(firstSeg.dy) > 5
          ? firstSeg
          : null;
    const hasEndChamfer =
      leadInVec !== null &&
      leadInVec.dx > 5 &&
      Math.abs(leadInVec.dy) > 5;

    const endChamfer: Vec | null = hasEndChamfer && leadInVec
      ? { dx: leadInVec.dx, dy: -leadInVec.dy }
      : null;

    const cur: DrawingPoint = { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
    const startX = cur.x;

    const hasBaseTarget = isolated.targetX !== undefined && isolated.baseY !== undefined;
    const targetDist = hasBaseTarget
      ? (isolated.targetX! - startX) * dir
      : vecLenSumDx(match.averagedUnit) * 2.2;

    if (targetDist < 15) continue;

    const cycleDx = vecLenSumDx(match.averagedUnit);
    if (cycleDx <= 5) continue;

    const reserveForEnd = endChamfer ? endChamfer.dx : 0;
    const outPoints: DrawingPoint[] = [{ x: cur.x, y: cur.y }];
    let movedDx = 0;
    let slot = match.phase;
    const maxSteps = Math.max(4, Math.min(maxAllowedElements - 2, 64));

    for (let step = 0; step < maxSteps; step++) {
      const seg = match.averagedUnit[slot];
      const nextMoved = movedDx + seg.dx;

      if (hasBaseTarget) {
        // Stop before overshooting targetX (leaving room for closing chamfer)
        if (nextMoved > targetDist - reserveForEnd + tol * 0.25) {
          // If the next segment is a flat top/bottom segment, smoothly trim it right up to the closing chamfer
          const isFlat = Math.abs(seg.dy) <= Math.max(6, Math.abs(seg.dx) * 0.08);
          const remaining = targetDist - reserveForEnd - movedDx;
          if (isFlat && remaining >= 12) {
            cur.x += remaining * dir;
            movedDx += remaining;
            outPoints.push({ x: roundCoord(cur.x), y: roundCoord(cur.y) });
          }
          break;
        }
      } else {
        if (step >= match.period * 2 + (match.phase === 0 ? 0 : match.period - match.phase)) {
          break;
        }
      }

      cur.x += seg.dx * dir;
      cur.y += seg.dy;
      movedDx += seg.dx;
      outPoints.push({ x: roundCoord(cur.x), y: roundCoord(cur.y) });
      slot = (slot + 1) % match.period;
    }

    if (outPoints.length < 2) continue;

    // Add closing chamfer & right vertical wall back down to the base line
    if (hasBaseTarget) {
      const targetX = isolated.targetX!;
      const baseY = isolated.baseY!;
      const remaining = (targetX - cur.x) * dir;
      const startTopY = pts[0].y;

      if (endChamfer && remaining >= endChamfer.dx * 0.45 && Math.abs(cur.y - startTopY) > 6) {
        // Adjust final flat spacing slightly if a tiny gap remains before chamfer
        const preGap = remaining - endChamfer.dx;
        if (preGap >= 10) {
          cur.x += preGap * dir;
          outPoints.push({ x: roundCoord(cur.x), y: roundCoord(cur.y) });
        }
        cur.x = targetX;
        cur.y += endChamfer.dy;
        outPoints.push({ x: roundCoord(cur.x), y: roundCoord(cur.y) });
      } else if (remaining >= 6) {
        cur.x = targetX;
        outPoints.push({ x: roundCoord(cur.x), y: roundCoord(cur.y) });
      }

      if (Math.abs(cur.y - baseY) >= 6) {
        outPoints.push({ x: roundCoord(targetX), y: roundCoord(baseY) });
      }
    }

    const cleanOutPoints = mergeCollinearPoints(outPoints, 4);
    const generated: DrawingElement[] = [];
    for (let i = 0; i < cleanOutPoints.length - 1; i++) {
      const a = cleanOutPoints[i];
      const b = cleanOutPoints[i + 1];
      if (dist(a, b) < 3) continue;
      generated.push({
        id: makeGhostId('pat', i),
        type: 'line',
        layer: chain.layer,
        x1: roundCoord(a.x),
        y1: roundCoord(a.y),
        x2: roundCoord(b.x),
        y2: roundCoord(b.y),
        text: '',
        points: [],
      });
    }

    if (generated.length === 0 || generated.length > maxAllowedElements) continue;

    return {
      id: 'pattern_repeat',
      kind: 'pattern',
      label: 'პატერნის გაგრძელება',
      detail: hasBaseTarget
        ? `${generated.length} ხაზი · ფუძემდე შეკვრა`
        : `${generated.length} ხაზი · განმეორებითი რიტმი`,
      score: hasBaseTarget ? 0.96 : 0.85,
      elements: generated,
    };
  }

  return null;
}

function vecLenSumDx(vecs: Vec[]): number {
  return vecs.reduce((sum, v) => sum + v.dx, 0);
}

/**
 * Mirror an unfinished left (or right) half across the base line midpoint (or sheet center).
 */
function buildSymmetrySuggestion(
  chains: { points: DrawingPoint[]; layer: DrawingLayer }[],
  base: BaseLineInfo | null,
  sheetWidthMm: number,
  tol: number,
  maxAllowedElements: number,
): AutoCompleteSuggestion | null {
  if (maxAllowedElements < 2) return null;

  for (const chain of chains) {
    const isolated = isolateProfilePoints(chain.points, base, tol);
    if (!isolated || isolated.profilePts.length < 3) continue;

    const pts = isolated.profilePts;
    const axisX = base ? (base.leftPt.x + base.rightPt.x) / 2 : sheetWidthMm / 2;
    const first = pts[0];
    const last = pts[pts.length - 1];

    // Only suggest symmetry if the drawn profile ends near or before the center axis
    const goingRight = !isolated.flipped;
    if (goingRight && last.x > axisX + tol * 2) continue;
    if (!goingRight && last.x < axisX - tol * 2) continue;
    if (Math.abs(last.x - first.x) < 40) continue;

    const mirroredPts: DrawingPoint[] = [];
    // If there's a small gap to the center axis, bridge straight across
    if (Math.abs(last.x - axisX) > tol * 0.5) {
      mirroredPts.push({ x: roundCoord(last.x), y: roundCoord(last.y) });
      mirroredPts.push({ x: roundCoord(axisX * 2 - last.x), y: roundCoord(last.y) });
    } else {
      mirroredPts.push({ x: roundCoord(last.x), y: roundCoord(last.y) });
    }

    for (let i = pts.length - 2; i >= 0; i--) {
      mirroredPts.push({
        x: roundCoord(axisX * 2 - pts[i].x),
        y: roundCoord(pts[i].y),
      });
    }

    // Close right/left wall down to base line
    if (base) {
      const endPt = mirroredPts[mirroredPts.length - 1];
      const targetWallX = goingRight ? base.rightPt.x : base.leftPt.x;
      if (Math.abs(endPt.x - targetWallX) <= tol * 1.5 && Math.abs(endPt.y - base.y) >= 6) {
        mirroredPts.push({ x: roundCoord(endPt.x), y: roundCoord(base.y) });
      }
    }

    const generated: DrawingElement[] = [];
    for (let i = 0; i < mirroredPts.length - 1; i++) {
      const a = mirroredPts[i];
      const b = mirroredPts[i + 1];
      if (dist(a, b) < 3) continue;
      generated.push({
        id: makeGhostId('sym', i),
        type: 'line',
        layer: chain.layer,
        x1: roundCoord(a.x),
        y1: roundCoord(a.y),
        x2: roundCoord(b.x),
        y2: roundCoord(b.y),
        text: '',
        points: [],
      });
    }

    if (generated.length === 0 || generated.length > maxAllowedElements) continue;

    return {
      id: 'symmetry_mirror',
      kind: 'symmetry',
      label: 'სიმეტრიული დასრულება',
      detail: `${generated.length} ხაზი · სარკისებრი არეკვლა`,
      score: base ? 0.72 : 0.65,
      elements: generated,
    };
  }

  return null;
}

/**
 * Simple open contour closing (e.g. U-shape or base + left wall + top edge).
 */
function buildCloseContourSuggestion(
  chains: { points: DrawingPoint[]; layer: DrawingLayer }[],
  base: BaseLineInfo | null,
  tol: number,
  maxAllowedElements: number,
): AutoCompleteSuggestion | null {
  if (maxAllowedElements < 1 || !base) return null;

  for (const chain of chains) {
    const isolated = isolateProfilePoints(chain.points, base, tol);
    if (!isolated || isolated.profilePts.length < 2) continue;

    const pts = isolated.profilePts;
    const last = pts[pts.length - 1];
    const targetX = isolated.targetX;
    const baseY = isolated.baseY;
    if (targetX === undefined || baseY === undefined) continue;

    const gapX = Math.abs(targetX - last.x);
    const gapY = Math.abs(baseY - last.y);
    if (gapX < 10 && gapY < 10) continue;

    const generated: DrawingElement[] = [];
    if (gapX >= 10) {
      generated.push({
        id: makeGhostId('cls', 0),
        type: 'line',
        layer: chain.layer,
        x1: roundCoord(last.x),
        y1: roundCoord(last.y),
        x2: roundCoord(targetX),
        y2: roundCoord(last.y),
        text: '',
        points: [],
      });
    }
    if (gapY >= 10) {
      generated.push({
        id: makeGhostId('cls', 1),
        type: 'line',
        layer: chain.layer,
        x1: roundCoord(targetX),
        y1: roundCoord(last.y),
        x2: roundCoord(targetX),
        y2: roundCoord(baseY),
        text: '',
        points: [],
      });
    }

    if (generated.length === 0 || generated.length > maxAllowedElements) continue;

    return {
      id: 'close_contour',
      kind: 'close_contour',
      label: 'კონტურის დახურვა',
      detail: `${generated.length} ხაზი · სწორი შეკვრა`,
      score: 0.45,
      elements: generated,
    };
  }

  return null;
}

function getBounds(elements: DrawingElement[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const push = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  for (const el of elements) {
    if (el.type === 'circle') {
      const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
      push(el.x1 - r, el.y1 - r);
      push(el.x1 + r, el.y1 + r);
    } else if ((el.type === 'freehand' || el.type === 'arc') && el.points.length > 0) {
      if (el.type === 'arc') {
        push(el.x1, el.y1);
        push(el.x2, el.y2);
      }
      el.points.forEach((p) => push(p.x, p.y));
    } else {
      push(el.x1, el.y1);
      push(el.x2, el.y2);
    }
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

function getElementCenter(el: DrawingElement): DrawingPoint {
  if (el.type === 'circle') return { x: el.x1, y: el.y1 };
  if (el.type === 'freehand' && el.points.length > 0) {
    const sx = el.points.reduce((s, p) => s + p.x, 0);
    const sy = el.points.reduce((s, p) => s + p.y, 0);
    return { x: sx / el.points.length, y: sy / el.points.length };
  }
  return { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
}

function transformElement(
  el: DrawingElement,
  scaleX: number,
  scaleY: number,
  offsetX: number,
  offsetY: number,
  srcMinX: number,
  srcMinY: number,
  idx: number,
): DrawingElement {
  const tx = (x: number) => roundCoord((x - srcMinX) * scaleX + offsetX);
  const ty = (y: number) => roundCoord((y - srcMinY) * scaleY + offsetY);

  if (el.type === 'circle') {
    const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
    const avgScale = (scaleX + scaleY) / 2;
    const cx = tx(el.x1);
    const cy = ty(el.y1);
    return {
      ...el,
      id: makeGhostId('tpl', idx),
      x1: cx,
      y1: cy,
      x2: roundCoord(cx + r * avgScale),
      y2: cy,
      points: [],
    };
  }

  return {
    ...el,
    id: makeGhostId('tpl', idx),
    x1: tx(el.x1),
    y1: ty(el.y1),
    x2: tx(el.x2),
    y2: ty(el.y2),
    points: el.points.map((p) => ({ x: tx(p.x), y: ty(p.y) })),
  };
}

/**
 * Compare the user's current unfinished drawing against their own saved custom
 * forms / sticker overrides and suggest completing missing primitives.
 */
function buildSavedShapeSuggestions(
  elements: DrawingElement[],
  savedShapes: SavedShapeTemplate[],
  maxAllowedElements: number,
): AutoCompleteSuggestion[] {
  if (elements.length < 1 || savedShapes.length === 0 || maxAllowedElements < 1) {
    return [];
  }

  const curBounds = getBounds(elements);
  if (!curBounds) return [];
  const curW = Math.max(1, curBounds.maxX - curBounds.minX);
  const curH = Math.max(1, curBounds.maxY - curBounds.minY);

  const curTypeCounts = new Map<string, number>();
  elements.forEach((el) => curTypeCounts.set(el.type, (curTypeCounts.get(el.type) || 0) + 1));

  const matches: AutoCompleteSuggestion[] = [];

  for (const shape of savedShapes) {
    const shapeEls = shape.elements.filter(
      (e) => e.type !== 'text' && e.type !== 'dimension',
    );
    if (shapeEls.length <= elements.length || shapeEls.length < 2) continue;

    // Require every primitive type drawn so far to exist in the template
    const tplTypeCounts = new Map<string, number>();
    shapeEls.forEach((el) => tplTypeCounts.set(el.type, (tplTypeCounts.get(el.type) || 0) + 1));

    let typeOk = true;
    for (const [t, cnt] of curTypeCounts.entries()) {
      if ((tplTypeCounts.get(t) || 0) < cnt) {
        typeOk = false;
        break;
      }
    }
    if (!typeOk) continue;

    const srcBounds = getBounds(shapeEls);
    if (!srcBounds) continue;
    const srcW = Math.max(1, srcBounds.maxX - srcBounds.minX);
    const srcH = Math.max(1, srcBounds.maxY - srcBounds.minY);

    // If user already drew a substantial portion (or matching outer rect/frame), align template to drawn bounds
    const curHasOuterRect = elements.some((e) => e.type === 'rect');
    let scaleX = curW / srcW;
    let scaleY = curH / srcH;

    if (!curHasOuterRect) {
      // Partial drawing (e.g. left half or top part) — use uniform scale matching height or width
      const uniform = Math.max(0.25, Math.min(4, curH / srcH));
      scaleX = uniform;
      scaleY = uniform;
      if (curW > srcW * uniform * 1.15) {
        const fitW = curW / srcW;
        scaleX = fitW;
        scaleY = fitW;
      }
    } else {
      // Clamp extreme distortion
      const ratio = scaleX / Math.max(0.01, scaleY);
      if (ratio > 2.2 || ratio < 0.45) {
        const avg = (scaleX + scaleY) / 2;
        scaleX = avg;
        scaleY = avg;
      }
    }

    const offsetX = curBounds.minX;
    const offsetY = curBounds.minY;
    const matchTol = Math.max(25, Math.max(curW, curH) * 0.14);

    const missing: DrawingElement[] = [];
    let matchedCount = 0;
    const usedCurrent = new Set<number>();

    shapeEls.forEach((tplEl, idx) => {
      const projected = transformElement(
        tplEl,
        scaleX,
        scaleY,
        offsetX,
        offsetY,
        srcBounds.minX,
        srcBounds.minY,
        idx,
      );
      const pc = getElementCenter(projected);

      let foundIdx = -1;
      for (let i = 0; i < elements.length; i++) {
        if (usedCurrent.has(i) || elements[i].type !== projected.type) continue;
        const cc = getElementCenter(elements[i]);
        if (dist(pc, cc) <= matchTol) {
          foundIdx = i;
          break;
        }
      }

      if (foundIdx >= 0) {
        usedCurrent.add(foundIdx);
        matchedCount++;
      } else {
        missing.push(projected);
      }
    });

    if (matchedCount === 0 || missing.length === 0) continue;
    if (missing.length > maxAllowedElements) continue;

    // Require strong alignment ratio against what the user drew
    const coverage = matchedCount / elements.length;
    if (coverage < 0.5) continue;

    const score = 0.68 + coverage * 0.22 + (curHasOuterRect ? 0.04 : 0);
    matches.push({
      id: `shape_${shape.id}`,
      kind: 'saved_shape',
      label: `ფორმა: ${shape.name}`,
      detail: `${missing.length} დამატებითი ელემენტი`,
      score: Math.min(0.95, score),
      elements: missing,
    });
  }

  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, 2);
}

/**
 * Main entry point: compute ranked auto-complete ghost suggestions for the
 * current drafting canvas state.
 */
export function computeDrawingAutoComplete(
  elements: DrawingElement[],
  sheetWidthMm: number,
  sheetHeightMm: number,
  savedShapes: SavedShapeTemplate[] = [],
): AutoCompleteSuggestion[] {
  const activeEls = elements.filter(
    (e) => e.type !== 'text' && e.type !== 'dimension',
  );
  if (activeEls.length < 1) return [];

  const maxAllowed = Math.max(0, FIELD_LIMITS.maxDrawingElements - elements.length);
  if (maxAllowed <= 0) return [];

  const maxDim = Math.max(100, sheetWidthMm, sheetHeightMm);
  const tol = Math.max(18, maxDim * 0.018);

  const suggestions: AutoCompleteSuggestion[] = [];

  const segs = extractSegments(activeEls);
  const chains = buildChains(segs, tol);
  const base = findBaseLine(segs, tol);

  if (segs.length >= 4) {
    const pattern = buildPatternSuggestion(chains, base, tol, maxAllowed);
    if (pattern) suggestions.push(pattern);
  }

  if (segs.length >= 2) {
    const sym = buildSymmetrySuggestion(chains, base, sheetWidthMm, tol, maxAllowed);
    if (sym) suggestions.push(sym);
  }

  if (savedShapes.length > 0) {
    suggestions.push(...buildSavedShapeSuggestions(activeEls, savedShapes, maxAllowed));
  }

  if (segs.length >= 2 && base) {
    const close = buildCloseContourSuggestion(chains, base, tol, maxAllowed);
    if (close) suggestions.push(close);
  }

  suggestions.sort((a, b) => b.score - a.score);
  return suggestions.slice(0, 4);
}
