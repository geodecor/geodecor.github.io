import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  FileSpreadsheet,
  GripVertical,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  CncCatalogItem,
  FIELD_LIMITS,
  formatGelCompact,
  MATERIAL_OPTIONS,
  OrderDraft,
  parseCatalogSheetMeta,
  parseCncAmount,
  SPECIAL_MATERIAL_OPTIONS,
  StickerInstance,
} from '../types/cnc';
import { useCustomStickers } from '../lib/customStickerStore';
import { calculateDimensionStats, DimensionUnit } from '../lib/dimensionStats';
import {
  isVerticalStickerDef,
  STICKER_MAP,
  StickerDimensionField,
  StickerSvg,
} from './StickerSvgs';

interface PrintableOrderSheetProps {
  draft: OrderDraft;
  onChange?: (next: OrderDraft) => void;
  orderNumber?: string;
  dateLabel?: string;
  readOnly?: boolean;
  catalogItems?: CncCatalogItem[];
  dimensionUnit?: DimensionUnit;
  onOpenImport?: () => void;
}

const CUSTOM_MATERIAL_VALUE = '__custom_material__';

interface FigureStyle {
  color: string;
  bg: string;
  border: string;
  dash?: string;
}

const FIGURE_STYLES: FigureStyle[] = [
  { color: '#1D4ED8', bg: '#EFF6FF', border: '#1D4ED8' },
  { color: '#B45309', bg: '#FFFBEB', border: '#B45309', dash: '6 3' },
  { color: '#15803D', bg: '#F0FDF4', border: '#15803D', dash: '2 3' },
  { color: '#B91C1C', bg: '#FEF2F2', border: '#B91C1C', dash: '9 3 2 3' },
  { color: '#6D28D9', bg: '#F5F3FF', border: '#6D28D9', dash: '5 2' },
  { color: '#0F766E', bg: '#F0FDFA', border: '#0F766E', dash: '10 3' },
  { color: '#BE185D', bg: '#FDF2F8', border: '#BE185D', dash: '3 3' },
  { color: '#334155', bg: '#F1F5F9', border: '#334155', dash: '7 2 2 2' },
];

function getFigureStyle(num: number): FigureStyle {
  return FIGURE_STYLES[(num - 1) % FIGURE_STYLES.length];
}

// Encodes sticker link cleanly inside existing string[] dimensionNotes (e.g. "[1] 1200×600 — 4 ც.")
function parseDimensionNote(raw: string): { refNum: number | null; text: string } {
  const match = raw.match(/^\[(\d{1,2})\]\s*(.*)$/);
  if (!match) return { refNum: null, text: raw };
  const num = Number(match[1]);
  if (!Number.isInteger(num) || num < 1 || num > FIELD_LIMITS.maxStickers) {
    return { refNum: null, text: raw };
  }
  return { refNum: num, text: match[2] };
}

function formatDimensionNote(refNum: number | null, text: string): string {
  const clean = text.trim();
  if (!refNum) return clean.slice(0, FIELD_LIMITS.dimensionNoteMax);
  return `[${refNum}] ${clean}`.slice(0, FIELD_LIMITS.dimensionNoteMax);
}

function formatPrintTimestamp(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${min}`;
}

export const PrintableOrderSheet: React.FC<PrintableOrderSheetProps> = ({
  draft,
  onChange,
  orderNumber,
  readOnly = false,
  catalogItems,
  dimensionUnit = 'mm',
  onOpenImport,
}) => {
  const {
    getStickerDefinition,
    getEffectiveFields,
    setStickerFields,
    resetStickerFields,
    fieldOverrides,
  } = useCustomStickers();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const lenInputRef = useRef<HTMLInputElement | null>(null);
  const widInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);
  const customMaterialRef = useRef<HTMLInputElement | null>(null);
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sheetNoteId = useId();

  const [fitScale, setFitScale] = useState(1);
  const [printTimestamp, setPrintTimestamp] = useState(() => formatPrintTimestamp());
  const [dimLen, setDimLen] = useState('');

  useEffect(() => {
    const updateTs = () => setPrintTimestamp(formatPrintTimestamp());
    window.addEventListener('beforeprint', updateTs);
    return () => window.removeEventListener('beforeprint', updateTs);
  }, []);
  const [dimWid, setDimWid] = useState('');
  const [dimQty, setDimQty] = useState('');
  const [editingNoteIdx, setEditingNoteIdx] = useState<number | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [editingFieldsTarget, setEditingFieldsTarget] = useState<{
    id: string;
    stickerId: string;
    label: string;
    defaultFields: StickerDimensionField[];
  } | null>(null);
  const [draftFields, setDraftFields] = useState<StickerDimensionField[]>([]);
  const [pendingResetFields, setPendingResetFields] = useState(false);
  const [stickerDrag, setStickerDrag] = useState<{
    mode: 'move' | 'resize';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origScale: number;
  } | null>(null);
  const [selectedRefForNew, setSelectedRefForNew] = useState<number | null>(null);
  const [hoveredRef, setHoveredRef] = useState<number | null>(null);
  const [manualMaterialMode, setManualMaterialMode] = useState(false);

  // Merge live Price Catalog with mandatory special items ("დეტალები ხერხიდან", "მოტანილი დეტალები")
  const normalizedCatalog = React.useMemo<CncCatalogItem[]>(() => {
    const byName = new Map<string, CncCatalogItem>();
    const pushItem = (item: CncCatalogItem) => {
      const cleanName = String(item.name || '').trim();
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      if (!byName.has(key)) {
        byName.set(key, {
          name: cleanName,
          category: String(item.category || 'სტანდარტული').trim() || 'სტანდარტული',
          price: Math.max(0, Number(item.price) || 0),
        });
      }
    };
    SPECIAL_MATERIAL_OPTIONS.forEach(pushItem);
    if (catalogItems && catalogItems.length > 0) {
      catalogItems.forEach(pushItem);
    } else {
      MATERIAL_OPTIONS.slice(0, -1).forEach((m) =>
        pushItem({ name: m, category: 'სხვა მასალა', price: 0 })
      );
    }
    return Array.from(byName.values());
  }, [catalogItems]);

  const groupedCatalog = React.useMemo(() => {
    const groups = new Map<string, CncCatalogItem[]>();
    for (const item of normalizedCatalog) {
      const list = groups.get(item.category) || [];
      list.push(item);
      groups.set(item.category, list);
    }
    return Array.from(groups.entries());
  }, [normalizedCatalog]);

  const matchedCatalogItem = React.useMemo(() => {
    const target = draft.material.trim().toLowerCase();
    if (!target) return undefined;
    return normalizedCatalog.find((item) => item.name.toLowerCase() === target);
  }, [draft.material, normalizedCatalog]);

  const isSpecialDetailMode =
    draft.material.trim() === 'დეტალები ხერხიდან' ||
    draft.material.trim() === 'მოტანილი დეტალები';
  const showManualInput =
    manualMaterialMode ||
    (!!draft.material.trim() && !matchedCatalogItem && draft.material !== 'MDF (უმი)');

  const sheetUnitPrice = matchedCatalogItem ? matchedCatalogItem.price : 0;
  const sheetQty = Math.max(0, Number(draft.sheetCount) || 0);
  const sheetSubtotal = Number((sheetUnitPrice * sheetQty).toFixed(2));
  const cncAmount = parseCncAmount(draft.cncNote);
  const estimatedGrandTotal = Number((sheetSubtotal + cncAmount).toFixed(2));
  const materialHasThicknessText = /\d\s*(?:მმ|mm)\b/i.test(draft.material);
  const enteredAreaSqm = React.useMemo(
    () => calculateDimensionStats(draft.dimensionNotes, draft.parts, dimensionUnit).areaSqm,
    [draft.dimensionNotes, draft.parts, dimensionUnit],
  );

  // Reset selected ref if that sticker no longer exists
  useEffect(() => {
    if (selectedRefForNew !== null && selectedRefForNew > draft.profileStickers.length) {
      setSelectedRefForNew(draft.profileStickers.length > 0 ? 1 : null);
    }
  }, [draft.profileStickers.length, selectedRefForNew]);

  // Measure unscaled natural height & auto-fit onto 1 exact A4 Landscape sheet
  const recalculateLayout = useCallback(() => {
    const sheetEl = sheetRef.current;
    const contentEl = contentRef.current;
    if (!sheetEl || !contentEl) return;

    const availableH = sheetEl.clientHeight;
    if (availableH <= 0) return;

    const prevTransform = contentEl.style.transform;
    const prevWidth = contentEl.style.width;
    const prevHeight = contentEl.style.height;
    const prevMinHeight = contentEl.style.minHeight;
    contentEl.style.transform = 'none';
    contentEl.style.width = '100%';
    contentEl.style.height = 'auto';
    contentEl.style.minHeight = '0';

    const naturalH = contentEl.scrollHeight;

    contentEl.style.transform = prevTransform;
    contentEl.style.width = prevWidth;
    contentEl.style.height = prevHeight;
    contentEl.style.minHeight = prevMinHeight;

    if (naturalH > availableH + 1) {
      setFitScale(Math.max(0.5, Number((availableH / naturalH).toFixed(3))));
    } else {
      setFitScale(1);
    }
  }, []);

  useLayoutEffect(() => {
    const ta = noteTextareaRef.current;
    if (ta) {
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight}px`;
    }
    recalculateLayout();
    const raf = requestAnimationFrame(recalculateLayout);
    return () => cancelAnimationFrame(raf);
  }, [
    draft.dimensionNotes,
    draft.profileStickers,
    draft.parts,
    draft.customerName,
    draft.customerPhone,
    draft.cncNote,
    draft.material,
    draft.description,
    recalculateLayout,
  ]);

  useEffect(() => {
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const observer = new ResizeObserver(() => recalculateLayout());
    observer.observe(sheetEl);
    window.addEventListener('beforeprint', recalculateLayout);
    window.addEventListener('resize', recalculateLayout);
    return () => {
      observer.disconnect();
      window.removeEventListener('beforeprint', recalculateLayout);
      window.removeEventListener('resize', recalculateLayout);
    };
  }, [recalculateLayout]);

  const update = <K extends keyof OrderDraft>(key: K, value: OrderDraft[K]) => {
    if (readOnly || !onChange) return;
    onChange({ ...draft, [key]: value });
  };

  const sanitizeDecimal = (val: string) => val.replace(/[^0-9.,]/g, '').slice(0, 10);
  const sanitizeQty = (val: string) => val.replace(/[^0-9]/g, '').slice(0, 5);

  const addDimensionNote = () => {
    if (readOnly || !onChange) return;
    const cleanLen = dimLen.trim().replace(',', '.');
    const cleanWid = dimWid.trim().replace(',', '.');
    if (!cleanLen || draft.dimensionNotes.length >= FIELD_LIMITS.maxDimensionNotes) return;

    const parsedQty = Math.floor(Number(dimQty.trim()));
    const qty = Number.isFinite(parsedQty) && parsedQty >= 1 ? Math.min(parsedQty, 9999) : 1;

    const lineBody = cleanWid
      ? `${cleanLen} × ${cleanWid} = ${qty} ც.`
      : `${cleanLen} = ${qty} ც.`;

    const formatted = formatDimensionNote(selectedRefForNew, lineBody);
    update('dimensionNotes', [...draft.dimensionNotes, formatted]);
    setDimLen('');
    setDimWid('');
    setDimQty('');
    lenInputRef.current?.focus();
  };

  const cycleNoteRef = (noteIndex: number) => {
    if (readOnly || !onChange || draft.profileStickers.length === 0) return;
    const { refNum, text } = parseDimensionNote(draft.dimensionNotes[noteIndex]);
    const nextRef =
      refNum === null
        ? 1
        : refNum < draft.profileStickers.length
          ? refNum + 1
          : null;
    const nextNotes = [...draft.dimensionNotes];
    nextNotes[noteIndex] = formatDimensionNote(nextRef, text);
    update('dimensionNotes', nextNotes);
  };

  const removeDimensionNote = (idx: number) => {
    if (readOnly || !onChange) return;
    if (editingNoteIdx === idx) {
      setEditingNoteIdx(null);
      setEditingNoteText('');
    }
    update(
      'dimensionNotes',
      draft.dimensionNotes.filter((_, i) => i !== idx),
    );
  };

  const startEditDimensionNote = (idx: number, currentText: string) => {
    if (readOnly || !onChange) return;
    setEditingNoteIdx(idx);
    setEditingNoteText(currentText);
  };

  const saveEditDimensionNote = () => {
    if (readOnly || !onChange || editingNoteIdx === null) return;
    const raw = draft.dimensionNotes[editingNoteIdx];
    if (raw === undefined) {
      setEditingNoteIdx(null);
      return;
    }
    const clean = editingNoteText.trim();
    if (clean) {
      const { refNum } = parseDimensionNote(raw);
      const nextNotes = [...draft.dimensionNotes];
      nextNotes[editingNoteIdx] = formatDimensionNote(refNum, clean);
      update('dimensionNotes', nextNotes);
    }
    setEditingNoteIdx(null);
    setEditingNoteText('');
  };

  const openFieldsEditor = (
    item: StickerInstance,
    currentFields: StickerDimensionField[],
    defaultFields: StickerDimensionField[],
  ) => {
    if (editingFieldsTarget?.id === item.id) {
      setEditingFieldsTarget(null);
      setPendingResetFields(false);
      return;
    }
    setEditingFieldsTarget({
      id: item.id,
      stickerId: item.stickerId,
      label: item.label,
      defaultFields: defaultFields.map((f) => ({ ...f })),
    });
    setDraftFields(currentFields.map((f) => ({ ...f })));
    setPendingResetFields(false);
  };

  const commitFieldsEditor = () => {
    if (!editingFieldsTarget) return;
    if (pendingResetFields) {
      resetStickerFields(editingFieldsTarget.stickerId);
      setPendingResetFields(false);
      setEditingFieldsTarget(null);
      return;
    }
    const cleaned = draftFields
      .map((f, idx) => ({
        key: f.key.trim() || `custom_${Date.now().toString(36)}_${idx}`,
        label: f.label.trim(),
        placeholder: f.placeholder || '',
        ...(f.unit && f.unit.trim() ? { unit: f.unit.trim() } : {}),
      }))
      .filter((f) => f.label.length > 0);
    setStickerFields(editingFieldsTarget.stickerId, cleaned);
    setPendingResetFields(false);
    setEditingFieldsTarget(null);
  };

  const updateSticker = useCallback(
    (id: string, patch: Partial<StickerInstance>) => {
      if (readOnly || !onChange) return;
      onChange({
        ...draft,
        profileStickers: draft.profileStickers.map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
      });
    },
    [draft, onChange, readOnly],
  );

  useEffect(() => {
    if (!stickerDrag || readOnly || !onChange) return;
    const scaleFactor = Math.max(0.35, fitScale || 1);

    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - stickerDrag.startClientX) / scaleFactor;
      const dy = (e.clientY - stickerDrag.startClientY) / scaleFactor;
      if (stickerDrag.mode === 'move') {
        const nextX = Math.max(-520, Math.min(620, Math.round(stickerDrag.origX + dx)));
        const nextY = Math.max(-280, Math.min(520, Math.round(stickerDrag.origY + dy)));
        updateSticker(stickerDrag.id, { offsetX: nextX, offsetY: nextY });
      } else {
        const deltaScale = (dx + dy * 0.5) / 220;
        const nextScale = Math.max(
          0.55,
          Math.min(1.85, Number((stickerDrag.origScale + deltaScale).toFixed(2))),
        );
        updateSticker(stickerDrag.id, { scale: nextScale });
      }
    };

    const onUp = () => setStickerDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [stickerDrag, readOnly, onChange, fitScale, updateSticker]);

  const startStickerMove = (e: React.PointerEvent, item: StickerInstance) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    setStickerDrag({
      mode: 'move',
      id: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.offsetX || 0,
      origY: item.offsetY || 0,
      origScale: item.scale || 1,
    });
  };

  const startStickerResize = (e: React.PointerEvent, item: StickerInstance) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    setStickerDrag({
      mode: 'resize',
      id: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.offsetX || 0,
      origY: item.offsetY || 0,
      origScale: item.scale || 1,
    });
  };

  const updateStickerDim = (id: string, key: string, value: string) => {
    if (readOnly || !onChange) return;
    const target = draft.profileStickers.find((item) => item.id === id);
    if (!target) return;
    updateSticker(id, {
      dims: {
        ...target.dims,
        [key]: value.slice(0, 32),
      },
    });
  };

  const duplicateSticker = (item: StickerInstance) => {
    if (readOnly || !onChange || draft.profileStickers.length >= FIELD_LIMITS.maxStickers) return;
    const clone: StickerInstance = {
      ...item,
      id: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      dims: { ...item.dims },
    };
    const idx = draft.profileStickers.findIndex((s) => s.id === item.id);
    const next = [...draft.profileStickers];
    next.splice(idx + 1, 0, clone);
    update('profileStickers', next);
  };

  const moveSticker = (index: number, direction: -1 | 1) => {
    if (readOnly || !onChange) return;
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= draft.profileStickers.length) return;
    const next = [...draft.profileStickers];
    const temp = next[index];
    next[index] = next[nextIdx];
    next[nextIdx] = temp;
    update('profileStickers', next);
  };

  const removeSticker = (id: string) => {
    if (readOnly || !onChange) return;
    update(
      'profileStickers',
      draft.profileStickers.filter((item) => item.id !== id),
    );
  };

  const noteCount = draft.dimensionNotes.length;

  // Group dimension notes by linked sticker number so each sticker gets its own horizontal column
  const groupedDimensionNotes: {
    key: string;
    refNum: number | null;
    items: { origIndex: number; text: string; refNum: number | null }[];
  }[] = [];
  const groupMap = new Map<string, { origIndex: number; text: string; refNum: number | null }[]>();

  draft.dimensionNotes.forEach((raw, idx) => {
    const { refNum, text } = parseDimensionNote(raw);
    const k = refNum ? `fig_${refNum}` : 'general';
    const list = groupMap.get(k) || [];
    list.push({ origIndex: idx, text, refNum });
    groupMap.set(k, list);
  });

  Array.from(groupMap.keys())
    .sort((a, b) => {
      if (a === 'general') return 1;
      if (b === 'general') return -1;
      return Number(a.slice(4)) - Number(b.slice(4));
    })
    .forEach((key) => {
      const refNum = key === 'general' ? null : Number(key.slice(4));
      groupedDimensionNotes.push({
        key,
        refNum,
        items: groupMap.get(key) || [],
      });
    });

  const stickerCount = draft.profileStickers.length;
  const stickerGridCols =
    stickerCount >= 9
      ? 'grid-cols-2 sm:grid-cols-4'
      : stickerCount >= 5
        ? 'grid-cols-2 sm:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  const profileHeightClass =
    stickerCount >= 9
      ? 'max-h-11'
      : stickerCount >= 5
        ? 'max-h-14'
        : stickerCount >= 3
          ? 'max-h-16'
          : 'max-h-24';

  const facadeHeightClass =
    stickerCount >= 9
      ? 'max-h-16'
      : stickerCount >= 5
        ? 'max-h-20'
        : stickerCount >= 3
          ? 'max-h-28'
          : 'max-h-36';

  const isCompactMode = stickerCount >= 7 || noteCount >= 9;
  const hasSheetNote = (draft.description || '').trim().length > 0;

  return (
    <div className="print-sheet-wrap space-y-2 print:space-y-0">
      {/* Subtle A4 Fit Status Bar (hidden on print) */}
      {!readOnly && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground px-1">
          <span className="font-mono tabular-nums">
            A4 ჰორიზონტალური (297 × 210 მმ) · ამობეჭდვისას ციფრები შავ-თეთრად იბეჭდება
          </span>
          <span
            className="font-medium tabular-nums"
            style={{
              color: fitScale < 0.99 ? 'var(--status-warn)' : 'var(--status-success)',
            }}
          >
            {fitScale < 0.99
              ? `ავტო-მორგება: ${Math.round(fitScale * 100)}% — 1 ფურცელი`
              : 'ეტევა 1 A4 ფურცელზე'}
          </span>
        </div>
      )}

      {/* Fixed A4 Landscape Sheet Frame (always white paper for accurate printing) */}
      <div
        ref={sheetRef}
        className="print-sheet bg-white text-[#0F172A] border border-border dark:border-border rounded-sm shadow-sm w-full aspect-[297/210] overflow-hidden relative"
      >
        <div
          ref={contentRef}
          className="print-sheet-inner relative flex flex-col justify-between p-4 sm:p-5 origin-top-left"
          style={{
            width: `${100 / fitScale}%`,
            minHeight: `${100 / fitScale}%`,
            transform: fitScale < 0.999 ? `scale(${fitScale})` : undefined,
          }}
        >

          {/* TOP HEADER */}
          <div className="relative z-20 space-y-4">
            <div className="flex flex-row items-start justify-between gap-4">
              {/* Top-Left: • ზომები with Figure Number Badges */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 text-base font-medium text-[#0F172A]">
                  <span aria-hidden="true" className="text-lg leading-none">•</span>
                  <span>ზომები</span>
                  {noteCount > 0 && (
                    <span className="no-print text-[10px] font-mono tabular-nums text-[#64748B] ml-1">
                      ({noteCount}/{FIELD_LIMITS.maxDimensionNotes})
                    </span>
                  )}
                </div>

                {groupedDimensionNotes.length > 0 && (
                  <div className="mt-1.5 pl-2 flex flex-wrap items-start gap-x-3.5 gap-y-2">
                    {groupedDimensionNotes.map((group, gIdx) => {
                      const isGroupActive = group.refNum !== null && hoveredRef === group.refNum;
                      return (
                        <div
                          key={group.key}
                          onMouseEnter={() => group.refNum && setHoveredRef(group.refNum)}
                          onMouseLeave={() => setHoveredRef(null)}
                          className={`print-group-col flex flex-col gap-0.5 min-w-0 max-w-full shrink-0 rounded transition-colors ${
                            gIdx > 0 ? 'pl-2.5 border-l border-[#E2E8F0]' : ''
                          } ${isGroupActive ? 'bg-[#F8FAFC]' : ''}`}
                        >
                          {group.items.map(({ origIndex, text, refNum }) => {
                            const fStyle = refNum ? getFigureStyle(refNum) : null;
                            return (
                              <div
                                key={origIndex}
                                className={`group flex items-center gap-1.5 rounded px-0.5 py-0.5 text-[#0F172A] ${
                                  noteCount >= 10 ? 'text-[10px]' : 'text-[11px]'
                                }`}
                              >
                                {refNum && fStyle ? (
                                  <button
                                    type="button"
                                    disabled={readOnly}
                                    onClick={() => cycleNoteRef(origIndex)}
                                    title={
                                      readOnly
                                        ? `ფიგურა ${refNum}`
                                        : 'დააჭირეთ სხვა ფიგურაზე მისაბმელად'
                                    }
                                    style={{
                                      backgroundColor: fStyle.color,
                                      borderColor: fStyle.color,
                                    }}
                                    className="print-figure-badge inline-flex items-center justify-center w-4 h-4 rounded-sm text-[9px] font-mono font-bold text-white shrink-0 border"
                                  >
                                    {refNum}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={readOnly || draft.profileStickers.length === 0}
                                    onClick={() => cycleNoteRef(origIndex)}
                                    title={
                                      draft.profileStickers.length > 0 && !readOnly
                                        ? 'დააჭირეთ ფიგურაზე მისაბმელად'
                                        : ''
                                    }
                                    className="inline-flex items-center justify-center w-4 h-4 rounded-sm text-[10px] font-mono text-[#64748B] border border-dashed border-[#CBD5E1] shrink-0 disabled:border-transparent"
                                  >
                                    –
                                  </button>
                                )}

                                {editingNoteIdx === origIndex && !readOnly ? (
                                  <div className="no-print flex items-center gap-1 bg-[#F8FAFC] border border-[#1D4ED8] rounded px-1 py-0.5">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={editingNoteText}
                                      maxLength={FIELD_LIMITS.dimensionNoteMax}
                                      onChange={(e) => setEditingNoteText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          saveEditDimensionNote();
                                        } else if (e.key === 'Escape') {
                                          e.preventDefault();
                                          setEditingNoteIdx(null);
                                          setEditingNoteText('');
                                        }
                                      }}
                                      onBlur={saveEditDimensionNote}
                                      className="w-36 sm:w-44 bg-transparent font-mono tabular-nums text-[11px] text-[#0F172A] focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        saveEditDimensionNote();
                                      }}
                                      className="text-[#15803D] hover:opacity-75 shrink-0"
                                      title="შენახვა"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <span
                                      onClick={() => !readOnly && startEditDimensionNote(origIndex, text)}
                                      title={readOnly ? undefined : 'დააჭირეთ ზომის ჩასასწორებლად'}
                                      className={`leading-tight font-mono tabular-nums whitespace-nowrap ${
                                        readOnly ? '' : 'cursor-pointer hover:underline decoration-dotted'
                                      }`}
                                    >
                                      {text}
                                    </span>

                                    {!readOnly && (
                                      <button
                                        type="button"
                                        onClick={() => startEditDimensionNote(origIndex, text)}
                                        className="no-print opacity-0 group-hover:opacity-100 text-[#94A3B8] hover:text-[#1D4ED8] transition-opacity shrink-0"
                                        title="ჩასწორება"
                                      >
                                        <Pencil className="w-2.5 h-2.5" />
                                      </button>
                                    )}

                                    {!readOnly && (
                                      <button
                                        type="button"
                                        onClick={() => removeDimensionNote(origIndex)}
                                        className="no-print opacity-0 group-hover:opacity-100 text-[#94A3B8] hover:text-[#B91C1C] transition-opacity shrink-0"
                                        title="წაშლა"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add Dimension Line with Target Sticker Selector */}
                {!readOnly && draft.dimensionNotes.length < FIELD_LIMITS.maxDimensionNotes && (
                  <div className="no-print mt-2 pl-2 space-y-1.5 max-w-md">
                    {draft.profileStickers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-[10px]">
                        <span className="text-[#64748B] mr-0.5">მიაბი ფიგურას:</span>
                        <button
                          type="button"
                          onClick={() => setSelectedRefForNew(null)}
                          className={`px-1.5 py-0.5 rounded font-medium border transition-colors ${
                            selectedRefForNew === null
                              ? 'bg-[#0F172A] text-white border-[#0F172A]'
                              : 'bg-white text-[#64748B] border-[#CBD5E1] hover:border-[#0F172A]'
                          }`}
                        >
                          ზოგადი
                        </button>
                        {draft.profileStickers.map((stk, i) => {
                          const num = i + 1;
                          const st = getFigureStyle(num);
                          const active = selectedRefForNew === num;
                          return (
                            <button
                              key={stk.id}
                              type="button"
                              onClick={() => setSelectedRefForNew(num)}
                              title={stk.label}
                              style={
                                active
                                  ? { backgroundColor: st.color, borderColor: st.color, color: '#FFFFFF' }
                                  : { color: st.color, borderColor: st.border, backgroundColor: '#FFFFFF' }
                              }
                              className="w-5 h-5 rounded-sm font-mono font-bold border text-[10px] transition-colors"
                            >
                              {num}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex items-center gap-0.5 bg-[#F8FAFC] border border-dashed border-[#CBD5E1] focus-within:border-[#1D4ED8] focus-within:bg-white rounded px-1.5 py-1 transition-colors">
                        <input
                          ref={lenInputRef}
                          type="text"
                          inputMode="decimal"
                          value={dimLen}
                          onChange={(e) => setDimLen(sanitizeDecimal(e.target.value))}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' ||
                              e.key === 'x' ||
                              e.key === 'X' ||
                              e.key === 'ხ' ||
                              e.key === '×' ||
                              e.key === '*'
                            ) {
                              e.preventDefault();
                              widInputRef.current?.focus();
                            }
                          }}
                          placeholder="სიგრძე"
                          aria-label="სიგრძე"
                          className="w-[62px] sm:w-[68px] bg-transparent text-center font-mono tabular-nums text-[11px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
                        />
                        <span
                          aria-hidden="true"
                          className="text-[11px] font-mono font-bold text-[#475569] select-none px-0.5"
                        >
                          ×
                        </span>
                        <input
                          ref={widInputRef}
                          type="text"
                          inputMode="decimal"
                          value={dimWid}
                          onChange={(e) => setDimWid(sanitizeDecimal(e.target.value))}
                          onKeyDown={(e) => {
                            if (e.key === '=' || e.key === ' ') {
                              e.preventDefault();
                              qtyInputRef.current?.focus();
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              addDimensionNote();
                            } else if (e.key === 'Backspace' && !dimWid) {
                              lenInputRef.current?.focus();
                            }
                          }}
                          placeholder="სიგანე"
                          aria-label="სიგანე"
                          className="w-[62px] sm:w-[68px] bg-transparent text-center font-mono tabular-nums text-[11px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
                        />
                        <span
                          aria-hidden="true"
                          className="text-[11px] font-mono font-bold text-[#475569] select-none px-0.5"
                        >
                          =
                        </span>
                        <input
                          ref={qtyInputRef}
                          type="text"
                          inputMode="numeric"
                          value={dimQty}
                          onChange={(e) => setDimQty(sanitizeQty(e.target.value))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addDimensionNote();
                            } else if (e.key === 'Backspace' && !dimQty) {
                              widInputRef.current?.focus();
                            }
                          }}
                          placeholder="1"
                          aria-label="რაოდენობა"
                          title="რაოდენობა (ცარიელზე ავტომატურად 1 ცალი)"
                          className="w-[38px] bg-transparent text-center font-mono tabular-nums text-[11px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
                        />
                        <span className="text-[10px] text-[#64748B] select-none shrink-0 pr-0.5">
                          ც.
                        </span>
                        <button
                          type="button"
                          onClick={addDimensionNote}
                          disabled={!dimLen.trim()}
                          className="ml-auto inline-flex items-center justify-center p-0.5 text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:opacity-35 rounded transition-colors shrink-0"
                          title="ზომის დამატება"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 pl-0.5">
                        <p className="text-[9.5px] text-[#94A3B8]">
                          {selectedRefForNew
                            ? `ფიგურა #${selectedRefForNew} · რაოდენობა ცარიელი = 1 ც.`
                            : 'რაოდენობა ცარიელი = 1 ც. · Enter-ით დამატება'}
                        </p>
                        {onOpenImport && (
                          <button
                            type="button"
                            onClick={onOpenImport}
                            className="inline-flex items-center gap-1 text-[9.5px] font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            title="Excel, CSV, TXT ფაილიდან ან სურათიდან ზომების იმპორტი"
                          >
                            <FileSpreadsheet className="w-2.5 h-2.5" />
                            Excel / ფოტო იმპორტი
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {draft.dimensionNotes.length === 0 && readOnly && (
                  <p className="pl-3 mt-1 text-[11px] text-[#64748B]">—</p>
                )}
              </div>

              {/* Top-Right: Compact Customer / Sheet / CNC Block */}
              <div className="w-[265px] sm:w-[305px] shrink-0 space-y-1 text-xs text-[#0F172A]">
                <div className="grid grid-cols-[80px_1fr] items-end gap-1.5">
                  <label className="text-right text-[11px] font-medium whitespace-nowrap pb-0.5">
                    სახელი გვარი
                  </label>
                  <div className="print-underline border-b border-[#0F172A]">
                    {readOnly ? (
                      <p className="text-[11px] font-medium pb-0.5 truncate">
                        {draft.customerName || '\u00A0'}
                      </p>
                    ) : (
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.customerNameMax}
                        value={draft.customerName}
                        onChange={(e) => update('customerName', e.target.value)}
                        placeholder="სახელი გვარი"
                        className="w-full bg-transparent text-[11px] font-medium pb-0.5 focus:outline-none"
                      />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-[80px_1fr] items-end gap-1.5">
                  <label className="text-right text-[11px] font-medium whitespace-nowrap pb-0.5">
                    ტელეფონი
                  </label>
                  <div className="print-underline border-b border-[#0F172A]">
                    {readOnly ? (
                      <p className="text-[11px] font-mono tabular-nums pb-0.5 truncate">
                        {draft.customerPhone || '\u00A0'}
                      </p>
                    ) : (
                      <input
                        type="tel"
                        maxLength={FIELD_LIMITS.customerPhoneMax}
                        value={draft.customerPhone}
                        onChange={(e) => update('customerPhone', e.target.value)}
                        placeholder="5XX XX XX XX"
                        className="w-full bg-transparent text-[11px] font-mono tabular-nums pb-0.5 focus:outline-none"
                      />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-[80px_1fr] items-end gap-1.5">
                  <div className="flex items-end justify-end gap-1">
                    <div className="print-underline border-b border-[#0F172A] w-8">
                      {readOnly ? (
                        <p className="text-center font-mono tabular-nums text-[11px] font-semibold pb-0.5">
                          {draft.sheetCount}
                        </p>
                      ) : (
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={draft.sheetCount}
                          onChange={(e) =>
                            update('sheetCount', Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-full bg-transparent text-center font-mono tabular-nums text-[11px] font-semibold pb-0.5 focus:outline-none"
                        />
                      )}
                    </div>
                    <span className="text-[11px] font-medium whitespace-nowrap pb-0.5">
                      ფილა
                    </span>
                  </div>
                  <div className="print-underline border-b border-[#0F172A] flex items-end gap-1 min-w-0">
                    {readOnly ? (
                      <p className="text-[11px] pb-0.5 truncate">
                        {isSpecialDetailMode || materialHasThicknessText
                          ? draft.material
                          : `${draft.material} ${draft.thicknessMm}მმ`}
                      </p>
                    ) : showManualInput ? (
                      <>
                        <input
                          ref={customMaterialRef}
                          type="text"
                          maxLength={FIELD_LIMITS.materialMax}
                          value={draft.material}
                          onChange={(e) => update('material', e.target.value)}
                          placeholder="ჩაწერეთ ფილა ხელით..."
                          className="flex-1 min-w-0 bg-transparent text-[11px] pb-0.5 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setManualMaterialMode(false);
                            const fallback = normalizedCatalog[0];
                            if (fallback) {
                              onChange?.({
                                ...draft,
                                material: fallback.name,
                              });
                            }
                          }}
                          title="სიაში დაბრუნება"
                          className="no-print text-[#64748B] hover:text-[#0F172A] pb-0.5 shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={draft.thicknessMm}
                          onChange={(e) =>
                            update('thicknessMm', Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-7 bg-transparent text-right font-mono tabular-nums text-[11px] pb-0.5 focus:outline-none shrink-0"
                          title="სისქე (მმ)"
                        />
                        <span className="text-[10px] pb-0.5 shrink-0">მმ</span>
                      </>
                    ) : (
                      <>
                        <select
                          value={matchedCatalogItem ? matchedCatalogItem.name : ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === CUSTOM_MATERIAL_VALUE) {
                              setManualMaterialMode(true);
                              onChange?.({ ...draft, material: '' });
                              window.setTimeout(() => customMaterialRef.current?.focus(), 20);
                              return;
                            }
                            setManualMaterialMode(false);
                            const meta = parseCatalogSheetMeta(val);
                            onChange?.({
                              ...draft,
                              material: val,
                              ...(meta.thicknessMm ? { thicknessMm: meta.thicknessMm } : {}),
                              ...(meta.widthMm ? { sheetWidthMm: meta.widthMm } : {}),
                              ...(meta.heightMm ? { sheetHeightMm: meta.heightMm } : {}),
                            });
                          }}
                          className="flex-1 min-w-0 bg-transparent text-[11px] pb-0.5 focus:outline-none truncate print:hidden"
                        >
                          {!matchedCatalogItem && (
                            <option value="">აირჩიეთ ფილა...</option>
                          )}
                          {groupedCatalog.map(([category, items]) => (
                            <optgroup key={category} label={category}>
                              {items.map((item) => (
                                <option key={item.name} value={item.name}>
                                  {item.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                          <option value={CUSTOM_MATERIAL_VALUE}>ხელით ჩაწერა...</option>
                        </select>
                        <p className="hidden print:block flex-1 min-w-0 text-[11px] pb-0.5 truncate">
                          {matchedCatalogItem ? matchedCatalogItem.name : draft.material || '\u00A0'}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-[80px_1fr] items-end gap-1.5">
                  <label className="text-right text-[11px] font-medium whitespace-nowrap pb-0.5">
                    CNC
                  </label>
                  <div className="print-underline border-b border-[#0F172A]">
                    {readOnly ? (
                      <p className="text-[11px] font-mono tabular-nums font-medium pb-0.5 text-right truncate">
                        {draft.cncNote.trim()
                          ? /[₾]|ლარ/i.test(draft.cncNote)
                            ? draft.cncNote
                            : `${draft.cncNote.trim()} ₾`
                          : '\u00A0'}
                      </p>
                    ) : (
                      <>
                        <div
                          className="print:hidden no-print flex items-baseline justify-end gap-1 w-full min-w-0 cursor-text"
                          onClick={(e) => {
                            const inp = e.currentTarget.querySelector('input');
                            if (inp && e.target !== inp) inp.focus();
                          }}
                        >
                          <span className="relative inline-block min-w-0 max-w-full align-baseline">
                            <span
                              aria-hidden="true"
                              className="invisible whitespace-pre text-[11px] font-mono tabular-nums pb-0.5 inline-block"
                            >
                              {draft.cncNote || 'მაგ: 450 ₾'}
                            </span>
                            <input
                              type="text"
                              size={1}
                              maxLength={FIELD_LIMITS.cncNoteMax}
                              value={draft.cncNote}
                              onChange={(e) => update('cncNote', e.target.value)}
                              placeholder="მაგ: 450 ₾"
                              className="print:hidden absolute inset-0 w-full h-full bg-transparent text-right text-[11px] font-mono tabular-nums pb-0.5 focus:outline-none"
                            />
                          </span>
                          {draft.cncNote.trim() && !/[₾]|ლარ/i.test(draft.cncNote) && (
                            <span className="text-[11px] font-mono font-medium text-[#0F172A] pb-0.5 shrink-0 select-none">
                              ₾
                            </span>
                          )}
                        </div>
                        <p className="hidden print:block text-[11px] font-mono tabular-nums pb-0.5 text-right truncate">
                          {draft.cncNote.trim()
                            ? /[₾]|ლარ/i.test(draft.cncNote)
                              ? draft.cncNote
                              : `${draft.cncNote.trim()} ₾`
                            : '\u00A0'}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-right text-[9.5px] leading-tight text-[#475569] tabular-nums pt-0.5">
                  <span>სავარაუდო ჯამური ფასი: </span>
                  {sheetUnitPrice > 0 ? (
                    <>
                      <span>
                        {sheetQty > 1
                          ? `${sheetQty}×${formatGelCompact(sheetUnitPrice)}`
                          : formatGelCompact(sheetUnitPrice)}
                        {` + ${formatGelCompact(cncAmount)} = `}
                      </span>
                      <strong className="font-mono font-semibold text-[#0F172A]">
                        {formatGelCompact(estimatedGrandTotal)} ₾
                      </strong>
                    </>
                  ) : cncAmount > 0 ? (
                    <>
                      <span>{`0 + ${formatGelCompact(cncAmount)} = `}</span>
                      <strong className="font-mono font-semibold text-[#0F172A]">
                        {formatGelCompact(estimatedGrandTotal)} ₾
                      </strong>
                    </>
                  ) : (
                    <strong className="font-mono font-semibold text-[#0F172A]">0 ₾</strong>
                  )}
                </div>
              </div>
            </div>

            {/* MIDDLE AREA: Placed Stickers with Bold Matching Number Badge */}
            <div className="pt-2">
              {draft.profileStickers.length === 0 ? (
                <div
                  className={`border border-dashed border-[#CBD5E1] rounded px-4 py-16 text-center text-xs text-[#64748B] ${
                    readOnly ? 'hidden' : 'no-print'
                  }`}
                >
                  მარჯვნივ ბიბლიოთეკიდან აირჩიეთ სასურველი ფორმები — თითოეულს ავტომატურად მიენიჭება ნომერი (1, 2, 3...), რომლითაც მარტივად მიაბამთ ზომებს.
                </div>
              ) : (
                <div className={`grid gap-2.5 ${stickerGridCols}`}>
                  {draft.profileStickers.map((item, idx) => {
                    const num = idx + 1;
                    const fStyle = getFigureStyle(num);
                    const def = STICKER_MAP[item.stickerId] || getStickerDefinition(item.stickerId);
                    const isFacade = isVerticalStickerDef(def);
                    const colSpanClass =
                      item.span === 'full' && stickerCount < 5 ? 'sm:col-span-2' : '';
                    const isHighlighted = hoveredRef === num;

                    const offsetX = item.offsetX || 0;
                    const offsetY = item.offsetY || 0;
                    const scale = item.scale || 1;
                    const hasManualTransform =
                      offsetX !== 0 || offsetY !== 0 || Math.abs(scale - 1) > 0.01;
                    const isActiveDrag = stickerDrag?.id === item.id;
                    const transformParts: string[] = [];
                    if (offsetX !== 0 || offsetY !== 0) {
                      transformParts.push(`translate(${offsetX}px, ${offsetY}px)`);
                    }
                    if (Math.abs(scale - 1) > 0.01) {
                      transformParts.push(`scale(${scale})`);
                    }

                    return (
                      <div
                        key={item.id}
                        onMouseEnter={() => setHoveredRef(num)}
                        onMouseLeave={() => setHoveredRef(null)}
                        style={{
                          borderColor: isHighlighted ? fStyle.color : undefined,
                          backgroundColor: isHighlighted ? fStyle.bg : '#FFFFFF',
                          transform: transformParts.length > 0 ? transformParts.join(' ') : undefined,
                          transformOrigin: 'top left',
                          zIndex: isActiveDrag ? 40 : hasManualTransform ? 10 : undefined,
                        }}
                        className={`print-sticker-card relative border transition-colors flex flex-col ${
                          isHighlighted ? 'border-[1.5px]' : 'border-[#CBD5E1] print:border-[#0F172A]/60'
                        } ${isCompactMode ? 'p-1.5 gap-1' : 'p-2.5 gap-1.5'} ${colSpanClass}`}
                      >
                        {/* Title Bar with Move Grip & Figure Number Badge */}
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 flex-1 min-w-0">
                            {!readOnly && (
                              <button
                                type="button"
                                onPointerDown={(e) => startStickerMove(e, item)}
                                title="გადათრევა (სასურველ ადგილას დადება)"
                                className="no-print -ml-1 p-0.5 text-[#94A3B8] hover:text-[#0F172A] cursor-grab active:cursor-grabbing shrink-0 touch-none"
                              >
                                <GripVertical className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <span
                              style={{ backgroundColor: fStyle.color, borderColor: fStyle.color }}
                              className="print-figure-badge inline-flex items-center justify-center w-5 h-5 rounded-sm text-[10px] font-mono font-bold text-white border shrink-0"
                            >
                              {num}
                            </span>
                            {readOnly ? (
                              <span className="text-[10.5px] font-semibold text-[#0F172A] truncate">
                                {item.label}
                              </span>
                            ) : (
                              <input
                                type="text"
                                value={item.label}
                                maxLength={FIELD_LIMITS.stickerLabelMax}
                                onChange={(e) => updateSticker(item.id, { label: e.target.value })}
                                className="text-[10.5px] font-semibold text-[#0F172A] bg-transparent border-b border-transparent hover:border-[#CBD5E1] focus:border-[#1D4ED8] focus:outline-none flex-1 min-w-0"
                              />
                            )}
                          </div>

                          {!readOnly && (
                            <div className="no-print flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  updateSticker(item.id, {
                                    scale: Math.max(0.55, Number((scale - 0.1).toFixed(2))),
                                  })
                                }
                                title="დაპატარავება"
                                className="p-0.5 text-[#64748B] hover:text-[#0F172A]"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSticker(item.id, {
                                    scale: Math.min(1.85, Number((scale + 0.1).toFixed(2))),
                                  })
                                }
                                title="გადიდება"
                                className="p-0.5 text-[#64748B] hover:text-[#0F172A]"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              {hasManualTransform && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSticker(item.id, {
                                      offsetX: 0,
                                      offsetY: 0,
                                      scale: 1,
                                    })
                                  }
                                  title="ავტო-პოზიციაზე დაბრუნება"
                                  className="p-0.5 text-[#B45309] hover:text-[#92400E]"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => moveSticker(idx, -1)}
                                disabled={idx === 0}
                                title="ზემოთ"
                                className="p-0.5 text-[#64748B] hover:text-[#0F172A] disabled:opacity-25"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveSticker(idx, 1)}
                                disabled={idx === draft.profileStickers.length - 1}
                                title="ქვემოთ"
                                className="p-0.5 text-[#64748B] hover:text-[#0F172A] disabled:opacity-25"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              {stickerCount < 5 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSticker(item.id, {
                                      span: item.span === 'full' ? 'half' : 'full',
                                    })
                                  }
                                  title="სიგანე"
                                  className="p-0.5 text-[#64748B] hover:text-[#1D4ED8]"
                                >
                                  {item.span === 'full' ? (
                                    <Minimize2 className="w-3 h-3" />
                                  ) : (
                                    <Maximize2 className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  openFieldsEditor(
                                    item,
                                    getEffectiveFields(item.stickerId, def?.fields || []),
                                    def?.fields || [],
                                  )
                                }
                                title="ველების შეცვლა / დამატება"
                                className={`p-0.5 ${
                                  editingFieldsTarget?.id === item.id
                                    ? 'text-[#1D4ED8]'
                                    : 'text-[#64748B] hover:text-[#1D4ED8]'
                                }`}
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => duplicateSticker(item)}
                                title="დუბლირება"
                                className="p-0.5 text-[#64748B] hover:text-[#1D4ED8]"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSticker(item.id)}
                                title="წაშლა"
                                className="p-0.5 text-[#64748B] hover:text-[#B91C1C]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Vector + Dimensions */}
                        <div className={`flex gap-2 items-center ${isFacade ? 'flex-row' : 'flex-col'}`}>
                          <div className={isFacade ? 'w-14 sm:w-16 shrink-0 flex items-center justify-center' : 'w-full'}>
                            <StickerSvg
                              stickerId={item.stickerId}
                              dims={item.dims}
                              className={isFacade ? `w-full ${facadeHeightClass}` : `w-full ${profileHeightClass}`}
                            />
                          </div>

                          {(() => {
                            const fields = getEffectiveFields(item.stickerId, def?.fields || []);
                            const hasAnyFilledField = fields.some(
                              (f) => (item.dims[f.key] || '').trim().length > 0,
                            );
                            const visibleFields = readOnly
                              ? fields.filter((f) => (item.dims[f.key] || '').trim().length > 0)
                              : fields;
                            if (visibleFields.length === 0) return null;

                            return (
                              <div
                                className={`w-full flex flex-wrap gap-x-2 gap-y-0.5 ${
                                  hasAnyFilledField ? '' : 'no-print'
                                }`}
                              >
                                {visibleFields.map((field) => {
                                  const fieldValue = (item.dims[field.key] || '').trim();
                                  const isFilled = fieldValue.length > 0;
                                  return (
                                    <div
                                      key={field.key}
                                      className={`flex items-center gap-0.5 text-[10px] ${
                                        isFilled ? '' : 'no-print'
                                      }`}
                                    >
                                      <span className="text-[#475569] whitespace-nowrap">
                                        {field.label}:
                                      </span>
                                      {readOnly ? (
                                        <span className="font-mono tabular-nums font-semibold text-[#0F172A]">
                                          {fieldValue}
                                          {field.unit ? field.unit : ''}
                                        </span>
                                      ) : (
                                        <div className="print-underline flex items-center border-b border-[#94A3B8]">
                                          <input
                                            type="text"
                                            value={item.dims[field.key] || ''}
                                            onChange={(e) =>
                                              updateStickerDim(item.id, field.key, e.target.value)
                                            }
                                            placeholder={field.placeholder}
                                            className={`${
                                              field.key === 'size' ? 'w-14' : 'w-9'
                                            } bg-transparent font-mono tabular-nums text-[10px] text-[#0F172A] px-0.5 focus:outline-none`}
                                          />
                                          {field.unit && (
                                            <span className="text-[9px] text-[#64748B]">
                                              {field.unit}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Optional compact note */}
                        {(!readOnly || item.note) &&
                          (readOnly ? (
                            <p className="text-[9.5px] text-[#475569] leading-tight">
                              {item.note}
                            </p>
                          ) : (
                            <input
                              type="text"
                              value={item.note}
                              maxLength={FIELD_LIMITS.stickerNoteMax}
                              onChange={(e) => updateSticker(item.id, { note: e.target.value })}
                              placeholder="შენიშვნა..."
                              className={`w-full text-[9.5px] text-[#475569] bg-transparent border-t border-[#F1F5F9] pt-0.5 focus:outline-none focus:text-[#0F172A] ${
                                item.note.trim() ? '' : 'no-print'
                              }`}
                            />
                          ))}

                        {/* Bottom-right corner resize handle (hidden on print) */}
                        {!readOnly && (
                          <div
                            onPointerDown={(e) => startStickerResize(e, item)}
                            title="ზომის შეცვლა (გაჭიმეთ კუთხიდან)"
                            className="no-print absolute bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize touch-none flex items-end justify-end p-0.5 text-[#94A3B8] hover:text-[#1D4ED8]"
                          >
                            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
                              <path d="M7 1L1 7M7 4L4 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                            </svg>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Compact parts summary */}
              {draft.parts.length > 0 && (
                <div className="mt-2 pt-1.5 border-t border-[#E2E8F0] text-[10px] text-[#0F172A] leading-tight">
                  <span className="font-semibold mr-1.5">დეტალები:</span>
                  {draft.parts.map((p, i) => (
                    <span key={p.id} className="font-mono tabular-nums mr-2.5">
                      {i + 1}) {p.label}: {p.widthMm}×{p.heightMm} ({p.qty}ც)
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM AREA: Optional Sheet Note + Signature Line */}
          <div className="relative z-20 pt-3 text-[11px] text-[#0F172A]">
            {(!readOnly || hasSheetNote) && (
              <div
                className={
                  hasSheetNote
                    ? 'mb-2.5 pt-1.5 border-t border-[#CBD5E1] print:border-[#0F172A]/50'
                    : 'no-print mb-2.5 px-2.5 py-1.5 rounded border border-dashed border-[#CBD5E1] bg-[#F8FAFC]/70 focus-within:border-[#1D4ED8] focus-within:bg-white transition-colors'
                }
              >
                <div className="flex items-start gap-2">
                  <label
                    htmlFor={sheetNoteId}
                    className={`text-[10px] font-semibold whitespace-nowrap pt-0.5 select-none ${
                      hasSheetNote ? 'text-[#0F172A]' : 'text-[#64748B]'
                    }`}
                  >
                    შენიშვნა:
                  </label>
                  {readOnly ? (
                    <p className="flex-1 min-w-0 text-[10.5px] leading-snug text-[#0F172A] whitespace-pre-wrap break-words">
                      {draft.description}
                    </p>
                  ) : (
                    <textarea
                      id={sheetNoteId}
                      ref={noteTextareaRef}
                      rows={1}
                      maxLength={FIELD_LIMITS.descriptionMax}
                      value={draft.description}
                      onChange={(e) => update('description', e.target.value)}
                      placeholder="ჩაწერეთ შენიშვნა (ცარიელზე ამობეჭდვისას არაფერი გამოჩნდება)..."
                      className="flex-1 min-w-0 w-full resize-none overflow-hidden bg-transparent text-[10.5px] leading-snug text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
                    />
                  )}
                </div>
              </div>
            )}

            <div className="flex items-end justify-between gap-4">
              <div className="text-[10px] text-[#64748B] font-mono tabular-nums flex flex-wrap items-center gap-x-1.5">
                {orderNumber || draft.editingOrderNumber ? (
                  <span>{orderNumber || draft.editingOrderNumber} ·</span>
                ) : null}
                <span>ფართობი: {enteredAreaSqm.toFixed(2)} მ²</span>
                <span aria-hidden="true">·</span>
                <span className="print-meta-timestamp">{printTimestamp}</span>
              </div>
              <div className="flex items-end gap-2">
                <span className="font-medium whitespace-nowrap">ხელმოწერა:</span>
                <span className="inline-block w-44 border-b border-[#0F172A]" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Unclipped, theme-matched Sticker Fields Editor Modal (always outside A4 frame & hidden on print) */}
      {!readOnly && editingFieldsTarget && (
        <div
          className="no-print fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => {
            setEditingFieldsTarget(null);
            setPendingResetFields(false);
          }}
        >
          <div
            className="w-full max-w-md bg-card text-foreground border border-border rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground truncate">
                  სტიკერის ველების შეცვლა
                </h3>
                <p className="text-[11px] text-muted-foreground truncate">
                  {editingFieldsTarget.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingFieldsTarget(null);
                  setPendingResetFields(false);
                }}
                className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-2 max-h-[55vh] overflow-y-auto">
              {draftFields.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-4">
                  ველები არ არის დამატებული — დააჭირეთ „ველის დამატება“.
                </p>
              )}
              {draftFields.map((f, fIdx) => (
                <div key={`${f.key}_${fIdx}`} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={f.label}
                    onChange={(e) => {
                      const next = [...draftFields];
                      next[fIdx] = { ...next[fIdx], label: e.target.value };
                      setDraftFields(next);
                      setPendingResetFields(false);
                    }}
                    placeholder="ველის დასახელება"
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                  />
                  <input
                    type="text"
                    value={f.unit || ''}
                    onChange={(e) => {
                      const next = [...draftFields];
                      next[fIdx] = { ...next[fIdx], unit: e.target.value };
                      setDraftFields(next);
                      setPendingResetFields(false);
                    }}
                    placeholder="მმ"
                    className="w-14 px-2 py-1.5 text-xs text-center bg-background text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setDraftFields(draftFields.filter((_, i) => i !== fIdx));
                      setPendingResetFields(false);
                    }}
                    className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-muted rounded-md cursor-pointer"
                    title="წაშლა"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="px-4 py-3 border-t border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraftFields([
                    ...draftFields,
                    {
                      key: `custom_${Date.now().toString(36)}`,
                      label: '',
                      placeholder: '',
                      unit: 'მმ',
                    },
                  ]);
                  setPendingResetFields(false);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                ველის დამატება
              </button>

              <div className="flex items-center gap-2">
                {fieldOverrides[editingFieldsTarget.stickerId] !== undefined && !pendingResetFields && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftFields(editingFieldsTarget.defaultFields.map((f) => ({ ...f })));
                      setPendingResetFields(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md cursor-pointer"
                    title="საწყისი ველების დაბრუნება (შენახვამდე მხოლოდ თქვენთან)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    საწყისი
                  </button>
                )}
                <button
                  type="button"
                  onClick={commitFieldsEditor}
                  className="px-3.5 py-1.5 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md cursor-pointer"
                >
                  შენახვა
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
