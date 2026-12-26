import { CncPart } from '../types/cnc';

export type DimensionUnit = 'mm' | 'cm' | 'm';

export interface ParsedDimensionItem {
  id: string;
  source: 'note' | 'part';
  rawLabel: string;
  refNum: number | null;
  lengthM: number;
  widthM: number;
  qty: number;
  isLinearOnly: boolean;
  areaSqm: number;
  perimeterM: number;
  unitUsed: DimensionUnit;
}

export interface DimensionStatsSummary {
  items: ParsedDimensionItem[];
  unparsedNotes: string[];
  parsedNotesCount: number;
  totalNotesCount: number;
  totalPieces: number;
  areaSqm: number;
  perimeterM: number;
  sumSidesM: number;
  lengthOnlyM: number;
  widthOnlyM: number;
  hasSuspiciouslySmallMm: boolean;
}

function unitToMeters(value: number, unit: DimensionUnit): number {
  if (unit === 'mm') return value / 1000;
  if (unit === 'cm') return value / 100;
  return value;
}

function parseNumberToken(raw: string): number {
  const normalized = raw.replace(',', '.').trim();
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

// Unicode-safe unit detection (JS \b fails on Georgian letters!)
const END_OR_SEP = '(?=$|[\\s.,;:)\\]/\\-—–×*xXхХხ])';

function detectExplicitMmOrCm(text: string): 'mm' | 'cm' | null {
  if (new RegExp(`(?:მმ|mm)${END_OR_SEP}`, 'i').test(text)) return 'mm';
  if (new RegExp(`(?:სმ|cm)${END_OR_SEP}`, 'i').test(text)) return 'cm';
  return null;
}

function detectMeterToken(text: string, allowLooseMeter: boolean): 'm' | null {
  // Directly attached to a digit, e.g. "1.2მ", "2m"
  if (new RegExp(`\\d(?:მ|m)${END_OR_SEP}`, 'i').test(text)) {
    return 'm';
  }
  if (!allowLooseMeter) return null;
  // Space-separated meter token after a digit, e.g. "1.2 × 0.6 მ"
  if (new RegExp(`\\d\\s+(?:მ|m)(?=$|[\\s.,;:)\\]/\\-—–])`, 'i').test(text)) {
    return 'm';
  }
  return null;
}

function detectUnitToken(text: string, allowLooseMeter = true): DimensionUnit | null {
  return detectExplicitMmOrCm(text) || detectMeterToken(text, allowLooseMeter);
}

/**
 * Extracts quantity from the text right after a W×H pair (e.g. "— 4 ც.", "4ც კარი", "x3", "- 4", "(4)", " 4").
 */
function extractTrailingQty(tail: string): number | null {
  if (!tail) return null;

  // 1) Explicit piece keyword (ც, ც., ცალი, pcs, ც-ი) — Unicode safe!
  const explicitWord = tail.match(
    /^\s*(?:[—–\-:=,/(*xXхХხ×])?\s*(\d{1,5})\s*(?:ცალი|ც\.?|pcs?)(?=$|[\s.,;:)\]/\-—–])/i,
  );
  if (explicitWord) {
    const q = Number(explicitWord[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }

  // 2) Explicit multiplier or separator + integer (×3, x 3, ხ 3, - 3, — 3, = 3, : 3, (3), / 3)
  const sepQty = tail.match(
    /^\s*(?:[xXхХხ×*=:]|[—–\-/])\s*(\d{1,5})(\s*(?:მმ|mm|სმ|cm|მ|m))?(?=$|[\s.,;:)\]/\-—–])/i,
  );
  if (sepQty && !sepQty[2]) {
    const q = Number(sepQty[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }

  // 3) Parenthesized integer: (4) or (4 ც.)
  const parenQty = tail.match(
    /^\s*\(\s*(\d{1,5})\s*(?:ცალი|ც\.?|pcs?)?\s*\)/i,
  );
  if (parenQty) {
    const q = Number(parenQty[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }

  // 4) Plain integer separated by whitespace after optional unit ("1200×600 4", "1200×600 მმ 4")
  const afterUnitStripped = tail.replace(/^\s*(?:მმ|mm|სმ|cm|მ|m)(?=$|[\s.,;:)\]/\-—–])/i, '');
  const plainNum = afterUnitStripped.match(/^\s+(\d{1,5})(\s*(?:მმ|mm|სმ|cm|მ|m))?(?=$|[\s.,;:)\]/\-—–])/i);
  if (plainNum && !plainNum[2]) {
    const q = Number(plainNum[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }

  // Also check explicit piece word after optional unit ("1200×600 მმ — 4 ც.")
  const afterUnitExplicit = afterUnitStripped.match(
    /^\s*(?:[—–\-:=,/(*xXхХხ×])?\s*(\d{1,5})\s*(?:ცალი|ც\.?|pcs?)(?=$|[\s.,;:)\]/\-—–])/i,
  );
  if (afterUnitExplicit) {
    const q = Number(afterUnitExplicit[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }

  // Also check separator qty after optional unit ("1200×600 მმ — 4")
  const afterUnitSep = afterUnitStripped.match(
    /^\s*(?:[—–\-:=,/]|[*xXхХხ×])\s*(\d{1,5})(\s*(?:მმ|mm|სმ|cm|მ|m))?(?=$|[\s.,;:)\]/\-—–])/i,
  );
  if (afterUnitSep && !afterUnitSep[2]) {
    const q = Number(afterUnitSep[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }

  return null;
}

/**
 * Extracts leading quantity right before a W×H pair (e.g. "4 ც 1200×600", "3×(1200×600)", "2x 1000×500").
 */
function extractLeadingQty(prefix: string): number | null {
  if (!prefix) return null;

  const leadMatch = prefix.match(
    /(?:^|[\s,;/])(\d{1,5})\s*(?:ცალი|ც\.?|pcs?|[xXхХხ×*])\s*\(?\s*$/i,
  );
  if (leadMatch) {
    const q = Number(leadMatch[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 10000) return q;
  }
  return null;
}

function parseSingleSegment(
  segment: string,
  refNum: number | null,
  noteIndex: number,
  segIndex: number,
  defaultUnit: DimensionUnit,
): ParsedDimensionItem | null {
  const body = segment.trim();
  if (!body) return null;

  // Find W×H pairs (supports Latin x/X, Cyrillic х/Х, Georgian ხ, ×, *)
  const pairRegex =
    /(\d+(?:[.,]\d+)?)\s*(?:მმ|mm|სმ|cm|მ|m)?\s*(?:[xXхХხ×*✕])\s*(\d+(?:[.,]\d+)?)/gi;
  const match = pairRegex.exec(body);

  if (match) {
    let a = parseNumberToken(match[1]);
    let b = parseNumberToken(match[2]);
    if (!(a > 0) || !(b > 0)) return null;

    const matchStart = match.index;
    const matchEnd = matchStart + match[0].length;
    const prefix = body.slice(0, matchStart);
    const tail = body.slice(matchEnd);

    // Handle 3-number chains like "2×1200×600", "1200×600×18 = 4 ც.", "1200×600×18მმ = 4 ც."
    let qty = 1;
    let effectiveTail = tail;
    let resolvedQtyFromChain = false;
    const thirdMulMatch = tail.match(
      /^\s*[xXхХხ×*✕]\s*(\d+(?:[.,]\d+)?)(\s*(?:მმ|mm|სმ|cm|მ|m)(?=$|[\s.,;:)\]/\-—–]))?/i,
    );

    if (thirdMulMatch) {
      const cVal = parseNumberToken(thirdMulMatch[1]);
      const cHasUnit = Boolean(thirdMulMatch[2]);
      const afterThird = tail.slice(thirdMulMatch[0].length);
      const afterThirdQty = extractTrailingQty(afterThird);
      const isLeadingQtyChain =
        !cHasUnit && Number.isInteger(a) && a >= 1 && a <= 100 && b >= 100 && cVal >= 100;

      if (cHasUnit) {
        // e.g. "1200×600×18მმ = 4 ც." -> ignore thickness token
        effectiveTail = afterThird;
      } else if (afterThirdQty !== null) {
        if (isLeadingQtyChain) {
          // e.g. "2×1200×600 = 4 ც." -> use 1200×600 and explicit trailing qty 4
          a = b;
          b = cVal;
        }
        // e.g. "1200×600×18 = 4 ც." -> ignore 3rd thickness number and use explicit trailing qty 4
        qty = afterThirdQty;
        resolvedQtyFromChain = true;
        effectiveTail = afterThird;
      } else if (isLeadingQtyChain) {
        // e.g. "2×1200×600" -> leading qty 2, dimensions 1200×600
        qty = a;
        a = b;
        b = cVal;
        resolvedQtyFromChain = true;
        effectiveTail = afterThird;
      }
    }

    // Check explicit unit inside matched pair, right after pair, or in segment.
    // Disallow loose space-separated Georgian "მ" when numbers are >= 50 (e.g. "1000×500 მ")
    // so stray abbreviations never turn mm into 500,000 m².
    const allowLooseMeter = Math.max(a, b) < 50;
    const inlineUnit =
      detectUnitToken(match[0], allowLooseMeter) ||
      detectUnitToken(effectiveTail.slice(0, 8), allowLooseMeter) ||
      detectUnitToken(body, allowLooseMeter);
    const unit = inlineUnit || defaultUnit;

    if (!resolvedQtyFromChain) {
      const leadingQty = extractLeadingQty(prefix);
      const trailingQty = extractTrailingQty(effectiveTail);

      if (trailingQty !== null) {
        qty = trailingQty;
      } else if (leadingQty !== null) {
        qty = leadingQty;
      } else {
        // Check if an explicit piece count exists anywhere later in the segment ("1200×600 კარი 4 ც.")
        const anywhereQty = effectiveTail.match(
          /(?:^|[\s—–\-,(/])(\d{1,5})\s*(?:ცალი|ც\.?|pcs?)(?=$|[\s.,;:)\]/\-—–])/i,
        );
        if (anywhereQty) {
          const q = Number(anywhereQty[1]);
          if (Number.isInteger(q) && q >= 1 && q <= 10000) qty = q;
        }
      }
    } else {
      // If an explicit piece word appears later after a chain like "2×1200×600 კარი 4 ც.", let it win
      const anywhereQty = effectiveTail.match(
        /(?:^|[\s—–\-,(/])(\d{1,5})\s*(?:ცალი|ც\.?|pcs?)(?=$|[\s.,;:)\]/\-—–])/i,
      );
      if (anywhereQty && !extractTrailingQty(effectiveTail)) {
        const q = Number(anywhereQty[1]);
        if (Number.isInteger(q) && q >= 1 && q <= 10000) qty = q;
      }
    }

    const aM = unitToMeters(a, unit);
    const bM = unitToMeters(b, unit);
    const lengthM = Math.max(aM, bM);
    const widthM = Math.min(aM, bM);
    const areaSqm = aM * bM * qty;
    const perimeterM = 2 * (aM + bM) * qty;

    return {
      id: `note_${noteIndex}_${segIndex}`,
      source: 'note',
      rawLabel: body,
      refNum,
      lengthM,
      widthM,
      qty,
      isLinearOnly: false,
      areaSqm,
      perimeterM,
      unitUsed: unit,
    };
  }

  // Fallback: single 1D linear dimension (e.g. "2400 მმ — 5 ც." or "3.5 მ")
  const linearMatch = body.match(/^\s*(?:(\d{1,5})\s*(?:ცალი|ც\.?|pcs?|[xXхХხ×*])\s*)?(\d+(?:[.,]\d+)?)/i);
  if (linearMatch) {
    const lenVal = parseNumberToken(linearMatch[2]);
    if (!(lenVal > 0)) return null;

    const unit = detectUnitToken(body) || defaultUnit;
    const tail = body.slice(linearMatch[0].length);
    let qty = linearMatch[1] ? Number(linearMatch[1]) : 1;

    if (!linearMatch[1]) {
      const trailingQty = extractTrailingQty(tail);
      if (trailingQty !== null) qty = trailingQty;
    }

    const lengthM = unitToMeters(lenVal, unit);
    return {
      id: `note_${noteIndex}_${segIndex}`,
      source: 'note',
      rawLabel: body,
      refNum,
      lengthM,
      widthM: 0,
      qty,
      isLinearOnly: true,
      areaSqm: 0,
      perimeterM: lengthM * qty,
      unitUsed: unit,
    };
  }

  return null;
}

/**
 * Splits a single line into multiple independent dimension entries when the user
 * separates several W×H pairs with commas, semicolons, pipes, or " + ".
 */
function splitDimensionLine(body: string): string[] {
  // Split by ";" or "|" or " + " always; split by "," only when multiple W×H pairs exist
  const pairGlobal = /(\d+(?:[.,]\d+)?)\s*(?:[xXхХხ×*✕])\s*(\d+(?:[.,]\d+)?)/g;
  const pairMatches = body.match(pairGlobal) || [];

  if (pairMatches.length <= 1) {
    return [body];
  }

  const byMajorSep = body
    .split(/\s*(?:[;|+]|\s+\/\s+)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result: string[] = [];
  byMajorSep.forEach((chunk) => {
    const chunkPairs = chunk.match(pairGlobal) || [];
    if (chunkPairs.length > 1) {
      // Split by comma only when not part of a decimal number like "1,5"
      const byComma = chunk
        .split(/\s*,\s*(?=\d|\s)/)
        .map((s) => s.trim())
        .filter(Boolean);
      const commaPairs = byComma.filter((part) => pairGlobal.test(part));
      pairGlobal.lastIndex = 0;
      if (commaPairs.length > 1) {
        result.push(...byComma);
        return;
      }

      // Split whitespace-separated W×H chunks if user wrote "1500×1000 1500×1000 1500×1000"
      const wsChunks = chunk
        .split(/\s+(?=\d+(?:[.,]\d+)?\s*(?:[xXхХხ×*✕])\s*\d)/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (wsChunks.length > 1) {
        result.push(...wsChunks);
        return;
      }
    }
    result.push(chunk);
  });

  return result;
}

function parseDimensionNoteLine(
  raw: string,
  noteIndex: number,
  defaultUnit: DimensionUnit,
): ParsedDimensionItem[] {
  const refMatch = raw.match(/^\[(\d{1,2})\]\s*(.*)$/);
  const refNum = refMatch ? Number(refMatch[1]) : null;
  const body = (refMatch ? refMatch[2] : raw).trim();
  if (!body) return [];

  const segments = splitDimensionLine(body);
  const parsed: ParsedDimensionItem[] = [];

  segments.forEach((seg, segIndex) => {
    const item = parseSingleSegment(seg, refNum, noteIndex, segIndex, defaultUnit);
    if (item) parsed.push(item);
  });

  return parsed;
}

export function calculateDimensionStats(
  dimensionNotes: string[],
  parts: CncPart[],
  defaultUnit: DimensionUnit,
): DimensionStatsSummary {
  const items: ParsedDimensionItem[] = [];
  const unparsedNotes: string[] = [];
  let parsedNotesCount = 0;

  dimensionNotes.forEach((raw, idx) => {
    const parsedItems = parseDimensionNoteLine(raw, idx, defaultUnit);
    if (parsedItems.length > 0) {
      parsedNotesCount += 1;
      items.push(...parsedItems);
    } else if (raw.trim()) {
      unparsedNotes.push(raw.replace(/^\[\d{1,2}\]\s*/, '').trim());
    }
  });

  parts.forEach((part) => {
    if (part.widthMm > 0 && part.heightMm > 0 && part.qty > 0) {
      const aM = part.widthMm / 1000;
      const bM = part.heightMm / 1000;
      const lengthM = Math.max(aM, bM);
      const widthM = Math.min(aM, bM);
      items.push({
        id: `part_${part.id}`,
        source: 'part',
        rawLabel: `${part.label}: ${part.widthMm}×${part.heightMm} მმ — ${part.qty} ც.`,
        refNum: null,
        lengthM,
        widthM,
        qty: part.qty,
        isLinearOnly: false,
        areaSqm: aM * bM * part.qty,
        perimeterM: 2 * (aM + bM) * part.qty,
        unitUsed: 'mm',
      });
    }
  });

  let totalPieces = 0;
  let areaSqm = 0;
  let perimeterM = 0;
  let sumSidesM = 0;
  let lengthOnlyM = 0;
  let widthOnlyM = 0;

  items.forEach((item) => {
    totalPieces += item.qty;
    areaSqm += item.areaSqm;
    perimeterM += item.perimeterM;
    lengthOnlyM += item.lengthM * item.qty;
    widthOnlyM += item.widthM * item.qty;
    sumSidesM += (item.lengthM + item.widthM) * item.qty;
  });

  const note2dMm = items.filter(
    (i) => i.source === 'note' && !i.isLinearOnly && i.unitUsed === 'mm',
  );
  const hasSuspiciouslySmallMm =
    defaultUnit === 'mm' &&
    note2dMm.length > 0 &&
    note2dMm.every((i) => i.lengthM < 0.05 && i.widthM < 0.05);

  return {
    items,
    unparsedNotes,
    parsedNotesCount,
    totalNotesCount: dimensionNotes.length,
    totalPieces,
    areaSqm,
    perimeterM,
    sumSidesM,
    lengthOnlyM,
    widthOnlyM,
    hasSuspiciouslySmallMm,
  };
}
