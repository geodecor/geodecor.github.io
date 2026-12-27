import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  LayoutGrid,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { CncPart } from '../types/cnc';
import { DimensionUnit } from '../lib/dimensionStats';
import {
  buildNestedSheetSvg,
  extractNestingParts,
  NestingMode,
  packSheets,
} from '../lib/sheetNesting';
import { downloadTextFile } from '../lib/cadExport';

interface SheetNestingPanelProps {
  dimensionNotes: string[];
  parts: CncPart[];
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetCount: number;
  materialName?: string;
  onApplySheetCount?: (nextCount: number) => void;
  onSheetDimsChange?: (widthMm: number, heightMm: number) => void;
  readOnly?: boolean;
  unit?: DimensionUnit;
  onUnitChange?: (unit: DimensionUnit) => void;
}

const PART_COLORS = [
  { fill: '#EFF6FF', stroke: '#1D4ED8', text: '#0F172A' },
  { fill: '#FFFBEB', stroke: '#B45309', text: '#0F172A' },
  { fill: '#F0FDF4', stroke: '#15803D', text: '#0F172A' },
  { fill: '#FEF2F2', stroke: '#B91C1C', text: '#0F172A' },
  { fill: '#F5F3FF', stroke: '#6D28D9', text: '#0F172A' },
  { fill: '#F0FDFA', stroke: '#0F766E', text: '#0F172A' },
  { fill: '#FDF2F8', stroke: '#BE185D', text: '#0F172A' },
  { fill: '#F1F5F9', stroke: '#334155', text: '#0F172A' },
];

function getPartColor(refNum: number | null, fallbackIndex: number) {
  const idx = refNum && refNum > 0 ? refNum - 1 : fallbackIndex;
  return PART_COLORS[idx % PART_COLORS.length];
}

const UNIT_OPTIONS: { id: DimensionUnit; label: string }[] = [
  { id: 'mm', label: 'მმ' },
  { id: 'cm', label: 'სმ' },
  { id: 'm', label: 'მ' },
];

const MODE_OPTIONS: { id: NestingMode; label: string; title: string }[] = [
  {
    id: 'guillotine',
    label: 'Guillotine',
    title: 'სწორხაზოვანი ზოლების/ბლოკების ჩალაგება (ფორმატულ ხერხთან მიახლოებული)',
  },
  {
    id: 'common_cut',
    label: 'Common Cut',
    title: 'იგივე ზომის/ორიენტაციის მეზობელ დეტალებს შორის ერთი საერთო ფრეზის გასვლა',
  },
  {
    id: 'optimizer',
    label: 'Cutting Optimiser',
    title: '4 ვარიანტის შედარება (Guillotine / MaxRects) მინიმალური ფილებისთვის და ნარჩენისთვის',
  },
];

export const SheetNestingPanel: React.FC<SheetNestingPanelProps> = ({
  dimensionNotes,
  parts,
  sheetWidthMm,
  sheetHeightMm,
  sheetCount,
  materialName,
  onApplySheetCount,
  onSheetDimsChange,
  readOnly = false,
  unit,
  onUnitChange,
}) => {
  const [localUnit, setLocalUnit] = useState<DimensionUnit>('mm');
  const inputUnit = unit ?? localUnit;
  const setInputUnit = (next: DimensionUnit) => {
    setLocalUnit(next);
    onUnitChange?.(next);
  };
  const [trimMm, setTrimMm] = useState<number>(10);
  const [kerfMm, setKerfMm] = useState<number>(6);
  const [bsuiteOffsetMm, setBsuiteOffsetMm] = useState<number>(0);
  const [nestingMode, setNestingMode] = useState<NestingMode>('guillotine');
  const [allowRotate, setAllowRotate] = useState<boolean>(true);
  const [overrideW, setOverrideW] = useState<number | null>(null);
  const [overrideH, setOverrideH] = useState<number | null>(null);
  const [syncedNotice, setSyncedNotice] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  React.useEffect(() => {
    setOverrideW(null);
    setOverrideH(null);
  }, [sheetWidthMm, sheetHeightMm, materialName]);

  const activeWidthMm = overrideW ?? (sheetWidthMm > 0 ? sheetWidthMm : 2800);
  const activeHeightMm = overrideH ?? (sheetHeightMm > 0 ? sheetHeightMm : 2100);
  const hasCustomSize =
    (overrideW !== null && overrideW !== sheetWidthMm) ||
    (overrideH !== null && overrideH !== sheetHeightMm);

  const inputParts = useMemo(
    () => extractNestingParts(dimensionNotes, parts, inputUnit),
    [dimensionNotes, parts, inputUnit],
  );

  const result = useMemo(
    () =>
      packSheets(
        inputParts,
        {
          sheetWidth: activeWidthMm,
          sheetHeight: activeHeightMm,
          trim: trimMm,
          kerf: kerfMm,
          rotate90Enabled: allowRotate,
          bsuiteOffsetMm,
          materialName,
        },
        nestingMode,
      ),
    [inputParts, activeWidthMm, activeHeightMm, trimMm, kerfMm, allowRotate, nestingMode, bsuiteOffsetMm, materialName],
  );

  const handleWidthChange = (raw: string) => {
    const val = Math.max(100, Math.min(6000, Number(raw) || 100));
    setOverrideW(val);
    onSheetDimsChange?.(val, activeHeightMm);
  };

  const handleHeightChange = (raw: string) => {
    const val = Math.max(100, Math.min(6000, Number(raw) || 100));
    setOverrideH(val);
    onSheetDimsChange?.(activeWidthMm, val);
  };

  const handleResetSize = () => {
    setOverrideW(null);
    setOverrideH(null);
  };

  const handleApplySheetCount = () => {
    if (!onApplySheetCount || result.sheets.length === 0) return;
    onApplySheetCount(result.sheets.length);
    setSyncedNotice(true);
    window.setTimeout(() => setSyncedNotice(false), 1800);
  };

  const hasAnyParts = inputParts.length > 0 || result.unplaced.length > 0;
  if (!hasAnyParts) {
    return null;
  }

  return (
    <section className="no-print bg-card border border-border rounded-lg overflow-hidden">
      {/* Compact Collapsible Header */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setIsExpanded((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsExpanded((prev) => !prev);
          }
        }}
        className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:bg-muted/40 transition-colors ${
          isExpanded ? 'border-b border-border' : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <LayoutGrid className="w-3.5 h-3.5 text-primary shrink-0" />
            <h2 className="text-xs font-semibold text-foreground whitespace-nowrap">
              ფილებზე ჩალაგება
            </h2>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-muted-foreground">
            {result.sheets.length > 0 ? (
              <>
                <span className="font-semibold text-primary">
                  {result.sheets.length} ფილა
                </span>
                <span aria-hidden="true">·</span>
                <span>{result.overallUtilizationPct.toFixed(0)}%</span>
                <span aria-hidden="true">·</span>
                <span>ნარჩ. {result.wastePct.toFixed(0)}%</span>
              </>
            ) : (
              <span>არ ეტევა</span>
            )}
            {result.unplaced.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 font-sans font-medium"
                style={{ color: 'var(--status-danger)' }}
              >
                <AlertCircle className="w-3 h-3" />
                {result.unplaced.reduce((s, u) => s + u.qty, 0)}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!readOnly && onApplySheetCount && result.sheets.length > 0 && !isExpanded && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleApplySheetCount();
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              {syncedNotice ? <Check className="w-3 h-3" /> : null}
              <span>
                {syncedNotice
                  ? 'განახლდა'
                  : sheetCount === result.sheets.length
                    ? `ბლანკშია: ${result.sheets.length}`
                    : `გადატანა (${result.sheets.length})`}
              </span>
            </button>
          )}
          <div
            className="inline-flex rounded border border-border p-0.5 bg-muted"
            onClick={(e) => e.stopPropagation()}
          >
            {UNIT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setInputUnit(opt.id)}
                className={`px-1.5 py-0.5 text-[10.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                  inputUnit === opt.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
            <span className="hidden sm:inline">{isExpanded ? 'ჩაკეცვა' : 'გამოშლა'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </span>
        </div>
      </div>

      {isExpanded && (
        <>
          {/* Compact Parameter Bar */}
          <div className="px-3 py-2 bg-muted/40 border-b border-border flex flex-wrap items-end gap-2 text-xs">
            <div className="w-[88px]">
              <label className="block text-[9.5px] font-medium text-muted-foreground mb-0.5">
                სიგანე (მმ)
          </label>
          <input
            type="number"
            min={100}
            max={6000}
            value={activeWidthMm}
            onChange={(e) => handleWidthChange(e.target.value)}
            className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-background text-foreground border border-input rounded focus:outline-none focus:border-primary"
          />
        </div>

        <div className="w-[88px]">
          <label className="block text-[9.5px] font-medium text-muted-foreground mb-0.5">
            სიმაღლე (მმ)
          </label>
          <input
            type="number"
            min={100}
            max={6000}
            value={activeHeightMm}
            onChange={(e) => handleHeightChange(e.target.value)}
            className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-background text-foreground border border-input rounded focus:outline-none focus:border-primary"
          />
        </div>

        <div className="w-[80px]">
          <label className="block text-[9.5px] font-medium text-muted-foreground mb-0.5">
            ტარცოვკა
          </label>
          <input
            type="number"
            min={0}
            max={200}
            value={trimMm}
            onChange={(e) => setTrimMm(Math.max(0, Math.min(200, Number(e.target.value) || 0)))}
            className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-background text-foreground border border-input rounded focus:outline-none focus:border-primary"
            title="კიდეებზე ჩამოსაჭრელი არე მთლიან ლისტზე"
          />
        </div>

        <div className="w-[80px]">
          <label className="block text-[9.5px] font-medium text-muted-foreground mb-0.5">
            ფრეზი (მმ)
          </label>
          <input
            type="number"
            min={0}
            max={100}
            value={kerfMm}
            onChange={(e) => setKerfMm(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
            className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-background text-foreground border border-input rounded focus:outline-none focus:border-primary"
            title="დეტალებს შორის დაცილება (ფრეზის დიამეტრი)"
          />
        </div>

        <div className="w-[104px]">
          <label
            className="block text-[9.5px] font-medium text-muted-foreground mb-0.5 whitespace-nowrap"
            title="bSuite-თან რეალური ფილების რაოდენობის დასამთხვევად (დამატება/კლება მმ-ში)"
          >
            bSuite კორექცია (მმ)
          </label>
          <input
            type="number"
            min={-50}
            max={200}
            value={bsuiteOffsetMm}
            onChange={(e) => {
              const raw = Number(e.target.value);
              setBsuiteOffsetMm(Number.isFinite(raw) ? Math.max(-50, Math.min(200, raw)) : 0);
            }}
            className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-background text-foreground border border-input rounded focus:outline-none focus:border-primary"
            title="bSuite კორექცია (მმ) — ემატება ფრეზის დაცილებას რეალურ რაოდენობასთან დასაახლოებლად"
          />
        </div>

        <button
          type="button"
          onClick={() => setAllowRotate((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
            allowRotate
              ? 'nav-tab-active border-primary/40'
              : 'bg-background border-input text-muted-foreground hover:text-foreground'
          }`}
          title="90°-ით შებრუნების დაშვება უკეთესი ჩალაგებისთვის"
        >
          <RotateCw className="w-3.5 h-3.5" />
          <span>ბრუნვა 90°</span>
        </button>

        <div
          className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
          role="group"
          aria-label="ჩალაგების რეჟიმი"
        >
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setNestingMode(opt.id)}
              title={opt.title}
              className={`px-2 py-1 text-[10.5px] font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                nestingMode === opt.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {hasCustomSize && (
          <button
            type="button"
            onClick={handleResetSize}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground rounded-md hover:bg-muted whitespace-nowrap cursor-pointer"
            title="ფილის ზომის დაბრუნება კატალოგიდან"
          >
            <RotateCcw className="w-3 h-3" />
            <span>სახელის ზომა</span>
          </button>
        )}

        {!readOnly && onApplySheetCount && result.sheets.length > 0 && (
          <button
            type="button"
            onClick={handleApplySheetCount}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:opacity-90 text-primary-foreground text-[11px] font-medium transition-opacity whitespace-nowrap cursor-pointer"
          >
            {syncedNotice ? <Check className="w-3.5 h-3.5" /> : null}
            <span>
              {syncedNotice
                ? 'რაოდენობა განახლდა'
                : sheetCount === result.sheets.length
                  ? `ბლანკშია: ${result.sheets.length} ფილა`
                  : `ფილების რაოდენობაში გადატანა (${result.sheets.length})`}
            </span>
          </button>
        )}
      </div>

      {/* Live usable area hint */}
      <div className="px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="font-mono tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span>
            სამუშაო არე (ტარცოვკის შიგნით):{' '}
            <strong className="text-foreground">
              {result.usableWidthMm}×{result.usableHeightMm} მმ
            </strong>
            {trimMm > 0 ? ` (კიდე: ${trimMm} მმ)` : ''} · დაცილება:{' '}
            <strong className="text-foreground">{result.effectiveKerfMm ?? kerfMm} მმ</strong>
            {bsuiteOffsetMm !== 0 ? ` (${bsuiteOffsetMm > 0 ? '+' : ''}${bsuiteOffsetMm} კორ.)` : ''}
          </span>
          {nestingMode === 'common_cut' &&
            (result.warningFlag || result.commonCutWarning?.hasVeneer) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-sans font-medium"
                style={{
                  backgroundColor: 'var(--status-warn-bg)',
                  borderColor: 'var(--status-warn-border, var(--border))',
                  color: 'var(--status-warn)',
                }}
                title="Common Cut რეჟიმში პატარა დეტალები ან შპონიანი ფილა საჭიროებს სიფრთხილეს"
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>
                  {[
                    result.warningFlag
                      ? `სიგანე/სიმაღლე < 250 მმ (${result.commonCutWarning.smallPartCount} ც.)`
                      : null,
                    result.commonCutWarning.hasVeneer ? 'შპონიანი ფილა' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            )}
        </span>
        {result.sheets.length > 0 && (
          <span className="font-mono tabular-nums">
            ჩალაგებულია: <strong className="text-foreground">{result.totalPlacedPieces}</strong>/
            {result.totalInputPieces} ც. · ფართობი:{' '}
            <strong className="text-foreground">{result.totalPartsAreaSqm.toFixed(2)} მ²</strong> ·
            ნარჩენი: <strong className="text-foreground">{result.wastePercent.toFixed(1)}%</strong>{' '}
            <span className="font-sans text-[10.5px] opacity-80">
              · სავარაუდო (bSuite-თან დასაახლოებლად)
            </span>
          </span>
        )}
      </div>

      {/* Unplaced warning */}
      {result.unplaced.length > 0 && (
        <div
          className="px-4 py-2.5 border-b flex items-start gap-2 text-[11px]"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger)',
          }}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              ვერ ჩაეტია {result.unplaced.reduce((s, u) => s + u.qty, 0)} დეტალი:
            </p>
            <p className="font-mono">
              {result.unplaced
                .map(
                  (u) =>
                    `${u.refNum ? `#${u.refNum} ` : ''}${u.widthMm}×${u.heightMm} მმ (${u.qty} ც.) — ${
                      u.reason === 'too_large' ? 'აღემატება სამუშაო არეს' : 'ლიმიტი'
                    }`,
                )
                .join(' · ')}
            </p>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="p-4">
        {result.sheets.length === 0 ? (
          <div className="border border-dashed border-border rounded-lg px-4 py-8 text-center text-xs text-muted-foreground">
            {inputParts.length === 0
              ? 'შეიყვანეთ ზომები ბლანკში (მაგ. 1200 × 600 = 4 ც.) და დეტალები ავტომატურად ჩალაგდება ფილებზე.'
              : 'არც ერთი დეტალი არ ეტევა მითითებულ ფილის ზომასა და ტარცოვკაში.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {result.sheets.map((sheet) => {
              const pad = Math.max(sheet.widthMm, sheet.heightMm) * 0.02;
              return (
                <div
                  key={sheet.index}
                  className="border border-border rounded-lg overflow-hidden bg-muted/30"
                >
                  <div className="px-3 py-2 bg-card border-b border-border flex items-center justify-between gap-2 text-[11px]">
                    <div className="font-semibold text-foreground tabular-nums">
                      ფილა #{sheet.index}{' '}
                      <span className="font-normal font-mono text-muted-foreground">
                        ({sheet.parts.length} ც. · {sheet.utilizationPct.toFixed(1)}% · ნარჩ.{' '}
                        {sheet.wastePct.toFixed(1)}%)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const safeMat = (materialName || 'sheet')
                          .replace(/[^a-zA-Z0-9_-]/g, '_')
                          .slice(0, 30);
                        downloadTextFile(
                          buildNestedSheetSvg(sheet),
                          `geodecor_nest_${safeMat}_${sheet.index}.svg`,
                          'image/svg+xml',
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border text-[10px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>SVG</span>
                    </button>
                  </div>

                  <div className="p-2">
                    <svg
                      viewBox={`${-pad} ${-pad} ${sheet.widthMm + pad * 2} ${sheet.heightMm + pad * 2}`}
                      className="w-full h-auto block"
                    >
                      {/* Outer sheet */}
                      <rect
                        x={0}
                        y={0}
                        width={sheet.widthMm}
                        height={sheet.heightMm}
                        fill={sheet.trimMm > 0 ? '#E2E8F0' : '#FFFFFF'}
                        stroke="#0F172A"
                        strokeWidth={Math.max(4, sheet.widthMm * 0.0025)}
                      />

                      {/* Inner usable zone (inside ტარცოვკა) */}
                      <rect
                        x={sheet.trimMm}
                        y={sheet.trimMm}
                        width={sheet.usableWidthMm}
                        height={sheet.usableHeightMm}
                        fill="#FFFFFF"
                        stroke={sheet.trimMm > 0 ? '#64748B' : 'none'}
                        strokeWidth={Math.max(2, sheet.widthMm * 0.0015)}
                        strokeDasharray={`${Math.max(12, sheet.widthMm * 0.01)} ${Math.max(8, sheet.widthMm * 0.007)}`}
                      />

                      {/* Placed parts (rendered strictly from real x, y, w, h) */}
                      {sheet.parts.map((p, pIdx) => {
                        const palette = getPartColor(p.refNum, pIdx);
                        const minDim = Math.min(p.w, p.h);
                        const fontSize = Math.max(24, Math.min(92, minDim * 0.22));
                        const showLabel = p.w >= sheet.widthMm * 0.06 && p.h >= sheet.heightMm * 0.05;
                        const labelText = `${p.refNum ? `#${p.refNum} ` : ''}${p.w}×${p.h}${p.rotated ? ' ↻' : ''}`;
                        return (
                          <g key={p.id}>
                            <title>
                              {`${p.refNum ? `#${p.refNum} · ` : ''}${p.w}×${p.h} მმ${
                                p.rotated ? ' (მობრუნებული 90°)' : ''
                              } · X:${p.x} Y:${p.y}`}
                            </title>
                            <rect
                              x={p.x}
                              y={p.y}
                              width={p.w}
                              height={p.h}
                              fill={palette.fill}
                              stroke={palette.stroke}
                              strokeWidth={Math.max(2.5, sheet.widthMm * 0.0018)}
                            />
                            {showLabel && (
                              <text
                                x={p.x + p.w / 2}
                                y={p.y + p.h / 2}
                                textAnchor="middle"
                                dominantBaseline="middle"
                                fontFamily="JetBrains Mono, ui-monospace, monospace"
                                fontWeight="600"
                                fontSize={fontSize}
                                fill={palette.text}
                              >
                                {labelText}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}
    </section>
  );
};
