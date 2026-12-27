import React, { useMemo, useState } from 'react';
import { AlertCircle, Calculator, ChevronDown, ChevronUp } from 'lucide-react';
import { CncPart } from '../types/cnc';
import { calculateDimensionStats, DimensionUnit } from '../lib/dimensionStats';

interface DimensionStatsPanelProps {
  dimensionNotes: string[];
  parts: CncPart[];
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  sheetCount?: number;
  unit?: DimensionUnit;
  onUnitChange?: (unit: DimensionUnit) => void;
}

const UNIT_OPTIONS: { id: DimensionUnit; label: string }[] = [
  { id: 'mm', label: 'მმ' },
  { id: 'cm', label: 'სმ' },
  { id: 'm', label: 'მ' },
];

export const DimensionStatsPanel: React.FC<DimensionStatsPanelProps> = ({
  dimensionNotes,
  parts,
  unit,
  onUnitChange,
}) => {
  const [localUnit, setLocalUnit] = useState<DimensionUnit>('mm');
  const inputUnit = unit ?? localUnit;
  const setInputUnit = (next: DimensionUnit) => {
    setLocalUnit(next);
    onUnitChange?.(next);
  };
  const [lengthSides, setLengthSides] = useState<1 | 2>(2);
  const [widthSides, setWidthSides] = useState<1 | 2>(2);
  const [isExpanded, setIsExpanded] = useState(false);

  const stats = useMemo(
    () => calculateDimensionStats(dimensionNotes, parts, inputUnit),
    [dimensionNotes, parts, inputUnit],
  );

  // Compute exact reconciled linear meters based on active side counts (default: 2 sides each)
  const totals = useMemo(() => {
    let lengthLinearM = 0;
    let widthLinearM = 0;
    let totalLinearM = 0;

    stats.items.forEach((item) => {
      if (item.isLinearOnly) {
        const l = item.lengthM * item.qty;
        lengthLinearM += l;
        totalLinearM += l;
      } else {
        const l = item.lengthM * item.qty * lengthSides;
        const w = item.widthM * item.qty * widthSides;
        lengthLinearM += l;
        widthLinearM += w;
        totalLinearM += l + w;
      }
    });

    return { lengthLinearM, widthLinearM, totalLinearM };
  }, [stats.items, lengthSides, widthSides]);

  const hasAnyDimensions = stats.items.length > 0 || stats.unparsedNotes.length > 0;
  if (!hasAnyDimensions) {
    return null;
  }

  const formatMm = (meters: number) => `${Math.round(meters * 1000)} მმ`;

  const formatPieceSize = (
    lengthM: number,
    widthM: number,
    isLinearOnly: boolean,
    u: DimensionUnit,
  ) => {
    const scale = u === 'mm' ? 1000 : u === 'cm' ? 100 : 1;
    const fmt = (v: number) => {
      const scaled = v * scale;
      return u === 'mm'
        ? String(Math.round(scaled))
        : scaled.toFixed(u === 'cm' ? 1 : 2).replace(/\.0+$/, '');
    };
    const unitLabel = u === 'mm' ? 'მმ' : u === 'cm' ? 'სმ' : 'მ';
    return isLinearOnly
      ? `${fmt(lengthM)} ${unitLabel}`
      : `${fmt(lengthM)}×${fmt(widthM)} ${unitLabel}`;
  };

  return (
    <section className="no-print bg-card border border-border rounded-lg overflow-hidden">
      {/* Compact Collapsible Header Bar */}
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
            <Calculator className="w-3.5 h-3.5 text-primary shrink-0" />
            <h2 className="text-xs font-semibold text-foreground whitespace-nowrap">
              ზომების სტატისტიკა
            </h2>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-muted-foreground">
            <span className="font-semibold text-foreground">
              {stats.areaSqm.toFixed(2)} მ²
            </span>
            <span aria-hidden="true">·</span>
            <span>გრძ. {totals.totalLinearM.toFixed(2)} მ</span>
            <span aria-hidden="true">·</span>
            <span>{stats.totalPieces} ც.</span>
            {stats.unparsedNotes.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 font-sans font-medium"
                style={{ color: 'var(--status-danger)' }}
              >
                <AlertCircle className="w-3 h-3" />
                {stats.unparsedNotes.length}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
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

      {/* Expandable Compact Body */}
      {isExpanded && (
        <>
          {/* Unit mismatch hint */}
          {stats.hasSuspiciouslySmallMm && (
            <div
              className="px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-[11px]"
              style={{
                backgroundColor: 'var(--status-warn-bg)',
                borderColor: 'var(--status-warn-border)',
                color: 'var(--status-warn)',
              }}
            >
              <span>რიცხვები მცირეა (მმ-ში ითვლება). თუ სმ/მ-შია, გადართეთ:</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setInputUnit('cm')}
                  className="px-1.5 py-0.5 bg-card border rounded text-[10.5px] font-medium text-foreground hover:bg-muted cursor-pointer"
                  style={{ borderColor: 'var(--status-warn-border)' }}
                >
                  სმ
                </button>
                <button
                  type="button"
                  onClick={() => setInputUnit('m')}
                  className="px-1.5 py-0.5 bg-card border rounded text-[10.5px] font-medium text-foreground hover:bg-muted cursor-pointer"
                  style={{ borderColor: 'var(--status-warn-border)' }}
                >
                  მ
                </button>
              </div>
            </div>
          )}

          {/* Compact 4-metric strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border">
            <div className="px-3 py-2 bg-card">
              <p className="text-[10px] font-medium text-muted-foreground">ჯამური ფართობი</p>
              <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground leading-tight">
                {stats.areaSqm.toFixed(2)}{' '}
                <span className="text-[10.5px] font-medium text-muted-foreground">მ²</span>
              </p>
              {stats.areaSqm > 0 &&
                Math.abs(stats.areaSqm - Number(stats.areaSqm.toFixed(2))) >= 0.0005 && (
                  <p className="text-[9.5px] font-mono tabular-nums text-muted-foreground">
                    ზუსტად: {stats.areaSqm.toFixed(3)} მ²
                  </p>
                )}
            </div>

            <div className="px-3 py-2 bg-card">
              <p className="text-[10px] font-medium text-muted-foreground">
                გრძივი ({lengthSides}×ს+{widthSides}×გ)
              </p>
              <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground leading-tight">
                {totals.totalLinearM.toFixed(2)}{' '}
                <span className="text-[10.5px] font-medium text-muted-foreground">მ</span>
              </p>
              <p className="text-[9.5px] font-mono tabular-nums text-muted-foreground">
                1×(ს+გ): {stats.sumSidesM.toFixed(2)} მ
              </p>
            </div>

            <div className="px-3 py-2 bg-card">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[10px] font-medium text-muted-foreground truncate">სიგრძე</p>
                <div className="inline-flex rounded-sm border border-border p-0.5 bg-muted shrink-0">
                  {([2, 1] as const).map((sides) => (
                    <button
                      key={sides}
                      type="button"
                      onClick={() => setLengthSides(sides)}
                      title={sides === 2 ? 'ორივე მხარე (2×)' : '1 მხარე (1×)'}
                      className={`px-1 py-0 text-[9px] font-mono font-semibold rounded-sm transition-colors cursor-pointer ${
                        lengthSides === sides
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {sides}×
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground leading-tight">
                {totals.lengthLinearM.toFixed(2)}{' '}
                <span className="text-[10.5px] font-medium text-muted-foreground">მ</span>
              </p>
              <p className="text-[9.5px] font-mono tabular-nums text-muted-foreground">
                {formatMm(totals.lengthLinearM)}
              </p>
            </div>

            <div className="px-3 py-2 bg-card">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[10px] font-medium text-muted-foreground truncate">სიგანე</p>
                <div className="inline-flex rounded-sm border border-border p-0.5 bg-muted shrink-0">
                  {([2, 1] as const).map((sides) => (
                    <button
                      key={sides}
                      type="button"
                      onClick={() => setWidthSides(sides)}
                      title={sides === 2 ? 'ორივე მხარე (2×)' : '1 მხარე (1×)'}
                      className={`px-1 py-0 text-[9px] font-mono font-semibold rounded-sm transition-colors cursor-pointer ${
                        widthSides === sides
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {sides}×
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-0.5 text-base font-bold font-mono tabular-nums text-foreground leading-tight">
                {totals.widthLinearM.toFixed(2)}{' '}
                <span className="text-[10.5px] font-medium text-muted-foreground">მ</span>
              </p>
              <p className="text-[9.5px] font-mono tabular-nums text-muted-foreground">
                {formatMm(totals.widthLinearM)}
              </p>
            </div>
          </div>

          {/* Unparsed notes warning */}
          {stats.unparsedNotes.length > 0 && (
            <div
              className="px-3 py-1.5 border-t flex items-start gap-1.5 text-[10.5px]"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger)',
              }}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                ვერ დაითვალა ({stats.unparsedNotes.length}):{' '}
                <span className="font-mono">{stats.unparsedNotes.join(' · ')}</span>
              </span>
            </div>
          )}

          {/* Compact itemized breakdown table */}
          {stats.items.length > 0 && (
            <div className="border-t border-border overflow-x-auto">
              <table className="w-full text-[10.5px] text-left">
                <thead>
                  <tr className="border-b border-border text-muted-foreground bg-muted/30">
                    <th className="py-1 px-2.5 font-medium">ჩანაწერი</th>
                    <th className="py-1 px-2 font-medium text-right whitespace-nowrap">ზომა</th>
                    <th className="py-1 px-2 font-medium text-right">ც.</th>
                    <th className="py-1 px-2 font-medium text-right whitespace-nowrap">
                      ს ({lengthSides}×)
                    </th>
                    <th className="py-1 px-2 font-medium text-right whitespace-nowrap">
                      გ ({widthSides}×)
                    </th>
                    <th className="py-1 px-2 font-medium text-right whitespace-nowrap">გრძ.</th>
                    <th className="py-1 px-2.5 font-medium text-right">მ²</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {stats.items.map((item) => {
                    const rowLen = item.isLinearOnly
                      ? item.lengthM * item.qty
                      : item.lengthM * item.qty * lengthSides;
                    const rowWid = item.isLinearOnly
                      ? 0
                      : item.widthM * item.qty * widthSides;
                    const rowTotalLinear = rowLen + rowWid;

                    return (
                      <tr key={item.id} className="hover:bg-muted/40 transition-colors">
                        <td className="py-1 px-2.5 text-foreground max-w-[160px] truncate">
                          {item.refNum ? (
                            <span className="font-mono font-semibold text-primary mr-1">
                              #{item.refNum}
                            </span>
                          ) : null}
                          {item.rawLabel}
                        </td>
                        <td className="py-1 px-2 font-mono tabular-nums text-right text-muted-foreground whitespace-nowrap">
                          {formatPieceSize(item.lengthM, item.widthM, item.isLinearOnly, item.unitUsed)}
                        </td>
                        <td className="py-1 px-2 font-mono tabular-nums text-right font-medium text-foreground">
                          {item.qty}
                        </td>
                        <td className="py-1 px-2 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                          {rowLen.toFixed(2)} მ
                        </td>
                        <td className="py-1 px-2 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                          {item.isLinearOnly ? '—' : `${rowWid.toFixed(2)} მ`}
                        </td>
                        <td className="py-1 px-2 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                          {rowTotalLinear.toFixed(2)} მ
                        </td>
                        <td className="py-1 px-2.5 font-mono tabular-nums text-right font-semibold text-foreground whitespace-nowrap">
                          {item.isLinearOnly ? '—' : item.areaSqm.toFixed(3)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
};
