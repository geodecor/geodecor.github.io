import React from 'react';
import { DrawingElement, LAYER_META } from '../types/cnc';
import { useCustomStickers } from '../lib/customStickerStore';

export type StickerCategory =
  | 'facades'
  | 'fluted'
  | 'glass_facades'
  | 'doors'
  | 'handles';

export const STICKER_CATEGORIES: { id: StickerCategory; label: string }[] = [
  { id: 'facades', label: 'ფასადები' },
  { id: 'fluted', label: 'დაზოლვები' },
  { id: 'glass_facades', label: 'შუშიანი ფასადები' },
  { id: 'doors', label: 'კარებები' },
  { id: 'handles', label: 'სახელურები' },
];

export const STICKER_CATEGORY_LABELS: Record<StickerCategory, string> = {
  facades: 'ფასადები',
  fluted: 'დაზოლვები',
  glass_facades: 'შუშიანი ფასადები',
  doors: 'კარებები',
  handles: 'სახელურები',
};

export function normalizeStickerCategory(raw?: string): StickerCategory {
  if (
    raw === 'facades' ||
    raw === 'fluted' ||
    raw === 'glass_facades' ||
    raw === 'doors' ||
    raw === 'handles'
  ) {
    return raw;
  }
  if (raw === 'facade') return 'facades';
  if (raw === 'top_strip') return 'fluted';
  return 'fluted';
}

export interface StickerDimensionField {
  key: string;
  label: string;
  placeholder: string;
  unit?: string;
}

export interface StickerDefinition {
  id: string;
  name: string;
  category: StickerCategory;
  viewBox: string;
  aspectClass: string;
  fields: StickerDimensionField[];
}

export const DOOR_STANDARD_FIELDS: StickerDimensionField[] = [
  { key: 'bottom', label: 'ძირი', placeholder: '120', unit: 'მმ' },
  { key: 'sides', label: 'გვერდები', placeholder: '100', unit: 'მმ' },
  { key: 'top', label: 'თავი', placeholder: '100', unit: 'მმ' },
  { key: 'mid_rail', label: 'შუა ტიხარი', placeholder: '120', unit: 'მმ' },
  { key: 'bottom_panel', label: 'ქვედა კვადრატი', placeholder: '600', unit: 'მმ' },
];

/**
 * Automatically ensures every sticker exposes the core CNC measurement fields:
 * groove width (ღარი), straight/flat section (სწორი), step/pocket depth (სიღრმე/Z0),
 * and frame width (ჩარჩო, skipped on doors which use ძირი/გვერდები/თავი) without duplicating keys.
 */
export function ensureStandardStickerFields(
  fields: StickerDimensionField[],
  category: StickerCategory,
): StickerDimensionField[] {
  const result = [...fields];
  const hasKey = (keys: string[]) => result.some((f) => keys.includes(f.key));

  if (!hasKey(['slot'])) {
    result.push({ key: 'slot', label: 'ღარი', placeholder: '15', unit: 'მმ' });
  }
  if (!hasKey(['flat'])) {
    result.push({ key: 'flat', label: 'სწორი', placeholder: '30', unit: 'მმ' });
  }
  if (!hasKey(['z0', 'depth'])) {
    result.push({ key: 'z0', label: 'სიღრმე', placeholder: '8', unit: 'მმ' });
  }
  if (category !== 'doors' && !hasKey(['frame'])) {
    result.push({
      key: 'frame',
      label: 'ჩარჩო',
      placeholder: category === 'glass_facades' ? '70' : '60',
      unit: 'მმ',
    });
  }
  return result;
}

export function isVerticalStickerDef(def?: StickerDefinition | null): boolean {
  if (!def) return false;
  if (def.id.startsWith('facade_')) return true;
  if (def.category === 'doors' || def.category === 'glass_facades') {
    // Only use tall portrait layout when viewBox is taller than wide
    const parts = def.viewBox.split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return parts[3] > parts[2];
    }
    return true;
  }
  return false;
}

const BASE_STICKER_DEFINITIONS: StickerDefinition[] = [
  // --- დაზოლვები (Fluted / Grooved Profiles) ---
  {
    id: 'concave_wave',
    name: 'ტალღოვანი ჩაღრმავება',
    category: 'fluted',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: 'მაგ: 6', unit: 'მმ' },
      { key: 'width', label: 'ბიჯი', placeholder: 'მაგ: 40', unit: 'მმ' },
      { key: 'count', label: 'რაოდ.', placeholder: 'მაგ: 5', unit: 'ც.' },
    ],
  },
  {
    id: 'recessed_slots',
    name: 'სწორი ჩაღრმავებული ღარები',
    category: 'fluted',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '5', unit: 'მმ' },
      { key: 'ridge', label: 'შუალედი', placeholder: '20', unit: 'მმ' },
      { key: 'slot', label: 'ღარი', placeholder: '15', unit: 'მმ' },
    ],
  },
  {
    id: 'raised_ribs',
    name: 'ამოზნექილი ზოლები',
    category: 'fluted',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '6', unit: 'მმ' },
      { key: 'gap', label: 'დაშორება', placeholder: '15', unit: 'მმ' },
      { key: 'rib', label: 'ზოლი', placeholder: '25', unit: 'მმ' },
    ],
  },
  {
    id: 'single_step_rebate',
    name: 'ერთსაფეხურიანი ჩამოჭრა',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'width', label: 'სიგანე', placeholder: '60', unit: 'მმ' },
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
    ],
  },
  {
    id: 'double_step_channel',
    name: 'ასიმეტრიული საფეხური',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '10', unit: 'მმ' },
      { key: 'step', label: 'საფეხური', placeholder: '5', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '40', unit: 'მმ' },
    ],
  },
  {
    id: 'sym_stepped_channel',
    name: 'სიმეტრიული საფეხური',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '10', unit: 'მმ' },
      { key: 'step', label: 'საფეხური', placeholder: '5', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '50', unit: 'მმ' },
    ],
  },
  {
    id: 'two_step_rebate',
    name: 'ორსაფეხურიანი ჩამოჭრა',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'step1', label: 'საფ. 1', placeholder: '5', unit: 'მმ' },
      { key: 'step2', label: 'საფ. 2', placeholder: '10', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '45', unit: 'მმ' },
    ],
  },
  {
    id: 'convex_wave',
    name: 'ტალღოვანი ამოზნექილი',
    category: 'fluted',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
      { key: 'width', label: 'ბიჯი', placeholder: '40', unit: 'მმ' },
      { key: 'count', label: 'რაოდ.', placeholder: '5', unit: 'ც.' },
    ],
  },
  {
    id: 'angled_rebate',
    name: 'დახრილი ჩამოჭრა',
    category: 'handles',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '50', unit: 'მმ' },
      { key: 'angle', label: 'კუთხე', placeholder: '45°' },
    ],
  },
  {
    id: 'bevel_cove_channel',
    name: 'ტრაპეციული ღარი',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '7', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '60', unit: 'მმ' },
    ],
  },
  {
    id: 'classic_molding_cove',
    name: 'კლასიკური მოლდინგი',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '80', unit: 'მმ' },
      { key: 'radius', label: 'R', placeholder: '12', unit: 'მმ' },
    ],
  },
  {
    id: 'rounded_bullnose_edge',
    name: 'მომრგვალებული კიდე',
    category: 'handles',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'radius', label: 'რადიუსი R', placeholder: '10', unit: 'მმ' },
      { key: 'z0', label: 'Z0', placeholder: '18', unit: 'მმ' },
    ],
  },
  {
    id: 'curved_scoop_channel',
    name: 'რკალური ჩაღრმავება',
    category: 'facades',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '55', unit: 'მმ' },
    ],
  },
  {
    id: 'chamfer_edge',
    name: 'ფასკა (დახრილი კიდე)',
    category: 'handles',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'edge', label: 'დარჩ. კიდე', placeholder: '3', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '35', unit: 'მმ' },
    ],
  },
  {
    id: 'undercut_j_handle',
    name: 'ჩასაჭიდი J-პროფილი',
    category: 'handles',
    viewBox: '0 0 320 90',
    aspectClass: 'h-16',
    fields: [
      { key: 'z0', label: 'სიღრმე', placeholder: '22', unit: 'მმ' },
      { key: 'edge', label: 'კედელი', placeholder: '5', unit: 'მმ' },
    ],
  },

  // --- 5 Top Strip Profiles ---
  {
    id: 'sym_double_cove_edge',
    name: 'ორმაგი მოლდინგი (კიდით)',
    category: 'facades',
    viewBox: '0 0 320 82',
    aspectClass: 'h-14',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
      { key: 'width', label: 'სიგანე', placeholder: '90', unit: 'მმ' },
    ],
  },
  {
    id: 'sym_cove_center',
    name: 'სიმეტრიული რკალური ჭრილი',
    category: 'facades',
    viewBox: '0 0 320 82',
    aspectClass: 'h-14',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '8', unit: 'მმ' },
      { key: 'width', label: 'ჭრილი', placeholder: '70', unit: 'მმ' },
    ],
  },
  {
    id: 'four_narrow_grooves',
    name: '4 ვიწრო ღარი',
    category: 'fluted',
    viewBox: '0 0 320 82',
    aspectClass: 'h-14',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '6', unit: 'მმ' },
      { key: 'slot', label: 'ღარი', placeholder: '6', unit: 'მმ' },
      { key: 'gap', label: 'ბიჯი', placeholder: '50', unit: 'მმ' },
    ],
  },
  {
    id: 'three_narrow_grooves',
    name: '3 ვიწრო ღარი',
    category: 'fluted',
    viewBox: '0 0 320 82',
    aspectClass: 'h-14',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '6', unit: 'მმ' },
      { key: 'slot', label: 'ღარი', placeholder: '6', unit: 'მმ' },
      { key: 'gap', label: 'ბიჯი', placeholder: '70', unit: 'მმ' },
    ],
  },
  {
    id: 'two_narrow_grooves',
    name: '2 ვიწრო ღარი',
    category: 'fluted',
    viewBox: '0 0 320 82',
    aspectClass: 'h-14',
    fields: [
      { key: 'z0', label: 'Z0', placeholder: '6', unit: 'მმ' },
      { key: 'slot', label: 'ღარი', placeholder: '6', unit: 'მმ' },
      { key: 'gap', label: 'ბიჯი', placeholder: '90', unit: 'მმ' },
    ],
  },

  // --- 7 Door, Glass Facade & Frame Drawings ---
  {
    id: 'facade_grid_4x2',
    name: 'ფასადი 4×2 (8 უჯრა)',
    category: 'glass_facades',
    viewBox: '0 0 120 220',
    aspectClass: 'h-28',
    fields: [
      { key: 'size', label: 'ზომა', placeholder: '2000×800', unit: 'მმ' },
      { key: 'frame', label: 'ჩარჩო', placeholder: '70', unit: 'მმ' },
      { key: 'qty', label: 'ცალი', placeholder: '1' },
    ],
  },
  {
    id: 'facade_grid_2x2',
    name: 'ფასადი 2×2 (4 უჯრა)',
    category: 'glass_facades',
    viewBox: '0 0 140 160',
    aspectClass: 'h-24',
    fields: [
      { key: 'size', label: 'ზომა', placeholder: '900×700', unit: 'მმ' },
      { key: 'frame', label: 'ჩარჩო', placeholder: '60', unit: 'მმ' },
      { key: 'qty', label: 'ცალი', placeholder: '1' },
    ],
  },
  {
    id: 'facade_grid_6x2',
    name: 'ფასადი 6×2 (12 უჯრა)',
    category: 'glass_facades',
    viewBox: '0 0 110 250',
    aspectClass: 'h-28',
    fields: [
      { key: 'size', label: 'ზომა', placeholder: '2400×700', unit: 'მმ' },
      { key: 'frame', label: 'ჩარჩო', placeholder: '60', unit: 'მმ' },
      { key: 'qty', label: 'ცალი', placeholder: '1' },
    ],
  },
  {
    id: 'facade_small_shaker',
    name: 'პატარა ჩარჩო (1 უჯრა)',
    category: 'facades',
    viewBox: '0 0 110 140',
    aspectClass: 'h-24',
    fields: [
      { key: 'size', label: 'ზომა', placeholder: '450×350', unit: 'მმ' },
      { key: 'frame', label: 'ჩარჩო', placeholder: '50', unit: 'მმ' },
      { key: 'qty', label: 'ცალი', placeholder: '1' },
    ],
  },
  {
    id: 'facade_grid_3x2',
    name: 'ფასადი 3×2 (6 უჯრა)',
    category: 'glass_facades',
    viewBox: '0 0 120 190',
    aspectClass: 'h-28',
    fields: [
      { key: 'size', label: 'ზომა', placeholder: '1500×800', unit: 'მმ' },
      { key: 'frame', label: 'ჩარჩო', placeholder: '65', unit: 'მმ' },
      { key: 'qty', label: 'ცალი', placeholder: '1' },
    ],
  },
  {
    id: 'facade_double_panel',
    name: 'ორსექციანი კარი',
    category: 'doors',
    viewBox: '0 0 110 240',
    aspectClass: 'h-28',
    fields: [...DOOR_STANDARD_FIELDS],
  },
  {
    id: 'facade_single_panel',
    name: 'ერთსექციანი კარი',
    category: 'doors',
    viewBox: '0 0 110 240',
    aspectClass: 'h-28',
    fields: [...DOOR_STANDARD_FIELDS],
  },
];

export const STICKER_DEFINITIONS: StickerDefinition[] = BASE_STICKER_DEFINITIONS.map((def) => ({
  ...def,
  fields: ensureStandardStickerFields(def.fields, def.category),
}));

export const STICKER_MAP: Record<string, StickerDefinition> = Object.fromEntries(
  STICKER_DEFINITIONS.map((def) => [def.id, def]),
);

const STROKE = '#0F172A';

function ArrowH({ x1, x2, y, label }: { x1: number; x2: number; y: number; label: string }) {
  return (
    <g>
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={STROKE} strokeWidth="1" />
      <polygon points={`${x1},${y} ${x1 + 4},${y - 2.5} ${x1 + 4},${y + 2.5}`} fill={STROKE} />
      <polygon points={`${x2},${y} ${x2 - 4},${y - 2.5} ${x2 - 4},${y + 2.5}`} fill={STROKE} />
      <text x={(x1 + x2) / 2} y={y - 3} fontSize="9.5" textAnchor="middle" fill={STROKE} fontFamily="JetBrains Mono, monospace">
        {label}
      </text>
    </g>
  );
}

function Z0Pointer({ y, label }: { y: number; label: string }) {
  return (
    <g>
      <text x="4" y={y + 3} fontSize="9.5" fill={STROKE} fontFamily="JetBrains Mono, monospace">
        {label}
      </text>
      <line x1="20" y1={y} x2="36" y2={y} stroke={STROKE} strokeWidth="1" />
      <polygon points={`38,${y} 33,${y - 2.5} 33,${y + 2.5}`} fill={STROKE} />
    </g>
  );
}

function GridFacade({
  w,
  h,
  rows,
  cols,
  pad,
}: {
  w: number;
  h: number;
  rows: number;
  cols: number;
  pad: number;
}) {
  const innerX = pad;
  const innerY = pad;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const mul = 2.6;

  return (
    <g fill="none" stroke={STROKE} strokeWidth="1.4">
      <rect x={2} y={2} width={w - 4} height={h - 4} />
      <rect x={innerX} y={innerY} width={innerW} height={innerH} />
      {cols > 1 &&
        Array.from({ length: cols - 1 }).map((_, idx) => {
          const x = innerX + ((idx + 1) * innerW) / cols;
          return (
            <React.Fragment key={`c-${idx}`}>
              <line x1={x - mul / 2} y1={innerY} x2={x - mul / 2} y2={innerY + innerH} />
              <line x1={x + mul / 2} y1={innerY} x2={x + mul / 2} y2={innerY + innerH} />
            </React.Fragment>
          );
        })}
      {rows > 1 &&
        Array.from({ length: rows - 1 }).map((_, idx) => {
          const y = innerY + ((idx + 1) * innerH) / rows;
          return (
            <React.Fragment key={`r-${idx}`}>
              <line x1={innerX} y1={y - mul / 2} x2={innerX + innerW} y2={y - mul / 2} />
              <line x1={innerX} y1={y + mul / 2} x2={innerX + innerW} y2={y + mul / 2} />
            </React.Fragment>
          );
        })}
    </g>
  );
}

interface StickerSvgProps {
  stickerId: string;
  dims?: Record<string, string>;
  className?: string;
}

function CustomElementsSvg({
  elements,
  widthMm,
  heightMm,
  className,
  label,
}: {
  elements: DrawingElement[];
  widthMm: number;
  heightMm: number;
  className?: string;
  label: string;
}) {
  const safeW = Math.max(100, widthMm);
  const safeH = Math.max(100, heightMm);

  // Tightly frame drawn elements so custom stickers fill their card crisply
  let minX = safeW;
  let minY = safeH;
  let maxX = 0;
  let maxY = 0;

  elements.forEach((el) => {
    if (el.type === 'circle') {
      const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
      minX = Math.min(minX, el.x1 - r);
      minY = Math.min(minY, el.y1 - r);
      maxX = Math.max(maxX, el.x1 + r);
      maxY = Math.max(maxY, el.y1 + r);
    } else if ((el.type === 'freehand' || el.type === 'arc') && el.points.length > 0) {
      if (el.type === 'arc') {
        minX = Math.min(minX, el.x1, el.x2);
        minY = Math.min(minY, el.y1, el.y2);
        maxX = Math.max(maxX, el.x1, el.x2);
        maxY = Math.max(maxY, el.y1, el.y2);
      }
      el.points.forEach((p) => {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      });
    } else {
      minX = Math.min(minX, el.x1, el.x2);
      minY = Math.min(minY, el.y1, el.y2);
      maxX = Math.max(maxX, el.x1, el.x2);
      maxY = Math.max(maxY, el.y1, el.y2);
    }
  });

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = safeW;
    maxY = safeH;
  }

  const boxW = Math.max(60, maxX - minX);
  const boxH = Math.max(40, maxY - minY);
  const pad = Math.max(boxW, boxH) * 0.08;
  const sw = Math.max(2, Math.max(boxW, boxH) / 140);
  const fontSize = Math.max(16, Math.round(Math.max(boxW, boxH) / 18));

  return (
    <svg
      viewBox={`${minX - pad} ${minY - pad} ${boxW + pad * 2} ${boxH + pad * 2}`}
      className={className || 'w-full h-16'}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={label}
    >
      {elements.map((el) => {
        const meta = LAYER_META[el.layer] || LAYER_META.cut;
        const dash = el.layer === 'note' ? `${sw * 3} ${sw * 2}` : undefined;
        if (el.type === 'rect') {
          return (
            <rect
              key={el.id}
              x={Math.min(el.x1, el.x2)}
              y={Math.min(el.y1, el.y2)}
              width={Math.abs(el.x2 - el.x1)}
              height={Math.abs(el.y2 - el.y1)}
              fill="none"
              stroke={STROKE}
              strokeWidth={sw}
              strokeDasharray={dash}
            />
          );
        }
        if (el.type === 'circle') {
          const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
          return (
            <circle
              key={el.id}
              cx={el.x1}
              cy={el.y1}
              r={r}
              fill="none"
              stroke={STROKE}
              strokeWidth={sw}
              strokeDasharray={dash}
            />
          );
        }
        if (el.type === 'line') {
          return (
            <line
              key={el.id}
              x1={el.x1}
              y1={el.y1}
              x2={el.x2}
              y2={el.y2}
              stroke={STROKE}
              strokeWidth={sw}
              strokeDasharray={dash}
              strokeLinecap="round"
            />
          );
        }
        if (el.type === 'arc') {
          const ctrl = el.points[0] || { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
          return (
            <path
              key={el.id}
              d={`M ${el.x1} ${el.y1} Q ${ctrl.x} ${ctrl.y} ${el.x2} ${el.y2}`}
              fill="none"
              stroke={STROKE}
              strokeWidth={sw}
              strokeDasharray={dash}
              strokeLinecap="round"
            />
          );
        }
        if (el.type === 'freehand' && el.points.length > 1) {
          return (
            <polyline
              key={el.id}
              points={el.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={STROKE}
              strokeWidth={sw}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        }
        if (el.type === 'dimension') {
          const dist = Math.round(Math.hypot(el.x2 - el.x1, el.y2 - el.y1));
          const mx = (el.x1 + el.x2) / 2;
          const my = (el.y1 + el.y2) / 2;
          return (
            <g key={el.id}>
              <line
                x1={el.x1}
                y1={el.y1}
                x2={el.x2}
                y2={el.y2}
                stroke="#475569"
                strokeWidth={sw * 0.8}
                strokeDasharray={`${sw * 3} ${sw * 2}`}
              />
              <text
                x={mx}
                y={my - sw * 2}
                fill={STROKE}
                fontSize={fontSize}
                textAnchor="middle"
                fontFamily="JetBrains Mono, monospace"
              >
                {el.text || `${dist}`}
              </text>
            </g>
          );
        }
        if (el.type === 'text' && el.text) {
          return (
            <text
              key={el.id}
              x={el.x1}
              y={el.y1}
              fill={meta.color}
              fontSize={fontSize}
              fontWeight={600}
              fontFamily="Noto Sans Georgian, sans-serif"
            >
              {el.text}
            </text>
          );
        }
        return null;
      })}
    </svg>
  );
}

export const StickerSvg: React.FC<StickerSvgProps> = ({ stickerId, dims = {}, className = '' }) => {
  const { getVisualOverrideOrCustom } = useCustomStickers();
  const customOrOverride = getVisualOverrideOrCustom(stickerId);

  if (customOrOverride && customOrOverride.elements.length > 0) {
    return (
      <CustomElementsSvg
        elements={customOrOverride.elements}
        widthMm={customOrOverride.widthMm}
        heightMm={customOrOverride.heightMm}
        className={className}
        label={customOrOverride.name}
      />
    );
  }

  const def = STICKER_MAP[stickerId] || STICKER_DEFINITIONS[0];
  const z0Label = dims.z0 ? `Z${dims.z0}` : 'Z0';
  const showLabels = Object.values(dims).some((v) => v && v.trim() !== '') || true;

  const renderShape = () => {
    switch (stickerId) {
      case 'concave_wave':
        return (
          <g>
            <path
              d="M42,20 L50,20 A23,28 0 0,0 96,20 L102,20 A23,28 0 0,0 148,20 L154,20 A23,28 0 0,0 200,20 L206,20 A23,28 0 0,0 252,20 L258,20 A23,28 0 0,0 304,20 L312,20 L312,78 L42,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {showLabels && <Z0Pointer y={38} label={z0Label} />}
            <line x1="50" y1="60" x2="50" y2="73" stroke={STROKE} strokeWidth="1.2" />
            <line x1="96" y1="60" x2="96" y2="73" stroke={STROKE} strokeWidth="1.2" />
            <text x="73" y="70" fontSize="10" textAnchor="middle" fill={STROKE} fontFamily="JetBrains Mono, monospace">
              {dims.width || '0'}
            </text>
            <line x1="52" y1="66.5" x2="65" y2="66.5" stroke={STROKE} strokeWidth="0.9" strokeDasharray="3 2" />
            <line x1="81" y1="66.5" x2="94" y2="66.5" stroke={STROKE} strokeWidth="0.9" strokeDasharray="3 2" />
          </g>
        );

      case 'recessed_slots':
        return (
          <g>
            <path
              d="M42,26 L68,26 L68,36 L86,36 L86,26 L112,26 L112,36 L130,36 L130,26 L156,26 L156,36 L174,36 L174,26 L200,26 L200,36 L218,36 L218,26 L244,26 L244,36 L262,36 L262,26 L288,26 L288,36 L306,36 L306,78 L42,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            <Z0Pointer y={32} label={z0Label} />
            <ArrowH x1={42} x2={68} y={50} label={dims.ridge || '0'} />
            <ArrowH x1={68} x2={86} y={20} label={dims.slot || '0'} />
          </g>
        );

      case 'raised_ribs':
        return (
          <g>
            <path
              d="M42,36 L66,36 L66,26 L92,26 L92,36 L116,36 L116,26 L142,26 L142,36 L166,36 L166,26 L192,26 L192,36 L216,36 L216,26 L242,26 L242,36 L266,36 L266,26 L292,26 L292,36 L310,36 L310,78 L42,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            <Z0Pointer y={38} label={z0Label} />
            <ArrowH x1={42} x2={66} y={52} label={dims.gap || '0'} />
            <ArrowH x1={66} x2={92} y={21} label={dims.rib || '0'} />
          </g>
        );

      case 'single_step_rebate':
        return (
          <g>
            <path
              d="M20,30 L170,30 L170,46 L306,46 L306,80 L20,80 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            <ArrowH x1={20} x2={170} y={18} label={dims.width || '0'} />
            <text x="150" y="42" fontSize="10" fill={STROKE} fontFamily="JetBrains Mono, monospace">
              {z0Label}
            </text>
          </g>
        );

      case 'double_step_channel':
        return (
          <g>
            <path
              d="M20,24 L160,24 L160,60 L190,60 L190,42 L212,42 L212,24 L306,24 L306,80 L20,80 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {(dims.z0 || dims.width) && (
              <ArrowH x1={160} x2={212} y={16} label={dims.width || dims.z0 || ''} />
            )}
          </g>
        );

      case 'sym_stepped_channel':
        return (
          <g>
            <path
              d="M20,24 L126,24 L126,42 L144,42 L144,58 L194,58 L194,42 L212,42 L212,24 L306,24 L306,80 L20,80 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {(dims.z0 || dims.width) && (
              <ArrowH x1={126} x2={212} y={16} label={dims.width || dims.z0 || ''} />
            )}
          </g>
        );

      case 'two_step_rebate':
        return (
          <g>
            <path
              d="M20,24 L158,24 L158,42 L192,42 L192,60 L306,60 L306,80 L20,80 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.step1 && (
              <text x="164" y="36" fontSize="9.5" fill={STROKE} fontFamily="JetBrains Mono, monospace">
                {dims.step1}
              </text>
            )}
            {dims.step2 && (
              <text x="198" y="54" fontSize="9.5" fill={STROKE} fontFamily="JetBrains Mono, monospace">
                {dims.step2}
              </text>
            )}
          </g>
        );

      case 'convex_wave':
        return (
          <g>
            <path
              d="M20,78 L20,40 A26,26 0 0,1 72,40 L78,40 A26,26 0 0,1 130,40 L136,40 A26,26 0 0,1 188,40 L194,40 A26,26 0 0,1 246,40 L252,40 A26,26 0 0,1 304,40 L304,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.width && <ArrowH x1={20} x2={72} y={12} label={dims.width} />}
          </g>
        );

      case 'angled_rebate':
        return (
          <g>
            <path
              d="M20,28 L28,18 L170,18 L170,26 L186,44 L306,44 L306,80 L20,80 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.width && <ArrowH x1={170} x2={306} y={14} label={dims.width} />}
          </g>
        );

      case 'bevel_cove_channel':
        return (
          <g>
            <path
              d="M20,28 L28,18 L168,18 L168,26 L178,26 L190,46 L210,46 L238,26 L246,26 L246,18 L306,18 L306,80 L20,80 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.width && <ArrowH x1={168} x2={246} y={12} label={dims.width} />}
          </g>
        );

      case 'classic_molding_cove':
        return (
          <g>
            <path
              d="M20,78 L20,46 Q20,26 42,26 L42,18 L128,18 L128,26 Q150,26 150,52 Q196,50 218,26 L218,18 L306,18 L306,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.width && <ArrowH x1={128} x2={218} y={12} label={dims.width} />}
          </g>
        );

      case 'rounded_bullnose_edge':
        return (
          <g>
            <path
              d="M20,78 L20,46 Q20,20 48,20 L306,20 L306,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.radius && (
              <text x="48" y="42" fontSize="10" fill={STROKE} fontFamily="JetBrains Mono, monospace">
                R{dims.radius}
              </text>
            )}
          </g>
        );

      case 'curved_scoop_channel':
        return (
          <g>
            <path
              d="M20,20 L152,20 L152,52 Q196,52 216,26 L216,20 L306,20 L306,78 L20,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.width && <ArrowH x1={152} x2={216} y={12} label={dims.width} />}
          </g>
        );

      case 'chamfer_edge':
        return (
          <g>
            <path
              d="M20,18 L184,18 L244,60 L244,78 L20,78 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            <line x1="258" y1="60" x2="258" y2="78" stroke={STROKE} strokeWidth="1.1" />
            <polygon points="258,58 255,63 261,63" fill={STROKE} />
            <polygon points="258,80 255,75 261,75" fill={STROKE} />
            <text x="266" y="73" fontSize="10.5" fill={STROKE} fontFamily="JetBrains Mono, monospace">
              {dims.edge ? `${dims.edge}მმ` : '3მმ'}
            </text>
          </g>
        );

      case 'undercut_j_handle':
        return (
          <g>
            <path
              d="M20,66 L20,78 L290,78 L290,18 L194,18 C176,18 176,30 198,32 C226,34 228,62 198,64 L20,64 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.5"
            />
            {dims.z0 && (
              <text x="236" y="52" fontSize="10" fill={STROKE} fontFamily="JetBrains Mono, monospace">
                {dims.z0}მმ
              </text>
            )}
          </g>
        );

      case 'sym_double_cove_edge':
        return (
          <g>
            <path
              d="M14,72 L14,42 Q14,20 38,20 L38,14 L122,14 L122,20 Q144,20 144,46 L184,46 Q184,20 206,20 L206,14 L306,14 L306,72 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.6"
            />
          </g>
        );

      case 'sym_cove_center':
        return (
          <g>
            <path
              d="M14,72 L14,14 L122,14 L122,20 Q144,20 144,46 L184,46 Q184,20 206,20 L206,14 L306,14 L306,72 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.6"
            />
          </g>
        );

      case 'four_narrow_grooves':
        return (
          <g>
            <path
              d="M14,14 L64,14 L64,44 L74,44 L74,14 L126,14 L126,44 L136,44 L136,14 L188,14 L188,44 L198,44 L198,14 L250,14 L250,44 L260,44 L260,14 L306,14 L306,72 L14,72 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.6"
            />
          </g>
        );

      case 'three_narrow_grooves':
        return (
          <g>
            <path
              d="M14,14 L78,14 L78,44 L88,44 L88,14 L156,14 L156,44 L166,44 L166,14 L234,14 L234,44 L244,44 L244,14 L306,14 L306,72 L14,72 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.6"
            />
          </g>
        );

      case 'two_narrow_grooves':
        return (
          <g>
            <path
              d="M14,14 L102,14 L102,44 L112,44 L112,14 L212,14 L212,44 L222,44 L222,14 L306,14 L306,72 L14,72 Z"
              fill="#FFFFFF"
              stroke={STROKE}
              strokeWidth="1.6"
            />
          </g>
        );

      case 'facade_grid_4x2':
        return <GridFacade w={120} h={220} rows={4} cols={2} pad={13} />;

      case 'facade_grid_2x2':
        return <GridFacade w={140} h={160} rows={2} cols={2} pad={14} />;

      case 'facade_grid_6x2':
        return <GridFacade w={110} h={250} rows={6} cols={2} pad={11} />;

      case 'facade_small_shaker':
        return (
          <g fill="none" stroke={STROKE} strokeWidth="1.4">
            <rect x={8} y={8} width={94} height={124} />
            <rect x={22} y={22} width={66} height={96} />
            <rect x={28} y={28} width={54} height={84} strokeWidth="1.1" />
          </g>
        );

      case 'facade_grid_3x2':
        return <GridFacade w={120} h={190} rows={3} cols={2} pad={13} />;

      case 'facade_double_panel':
        return (
          <g fill="none" stroke={STROKE} strokeWidth="1.4">
            <rect x={6} y={4} width={98} height={232} />
            <rect x={18} y={18} width={74} height={126} />
            <rect x={24} y={24} width={62} height={114} strokeWidth="1.1" />
            <rect x={18} y={160} width={74} height={60} />
            <rect x={24} y={166} width={62} height={48} strokeWidth="1.1" />
          </g>
        );

      case 'facade_single_panel':
      default:
        return (
          <g fill="none" stroke={STROKE} strokeWidth="1.4">
            <rect x={6} y={4} width={98} height={232} />
            <rect x={18} y={18} width={74} height={204} />
            <rect x={24} y={24} width={62} height={192} strokeWidth="1.1" />
          </g>
        );
    }
  };

  return (
    <svg
      viewBox={def.viewBox}
      className={className || `w-full ${def.aspectClass}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={def.name}
    >
      {renderShape()}
    </svg>
  );
};
