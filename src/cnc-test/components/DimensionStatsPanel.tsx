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
  const [showBreakdown, setShowBreakdown] = useState(true);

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

  const formatMm = (meters: number) => `${Math.round(meters * 1000)} მმ`;

  const formatPieceSize = (
    lengthM: number,
    widthM: number,
    isLinearOnly: boolean,
    unit: DimensionUnit,
  ) => {
    const scale = unit === 'mm' ? 1000 : unit === 'cm' ? 100 : 1;
    const fmt = (v: number) => {
      const scaled = v * scale;
      return unit === 'mm'
        ? String(Math.round(scaled))
        : scaled.toFixed(unit === 'cm' ? 1 : 2).replace(/\.0+$/, '');
    };
    const unitLabel = unit === 'mm' ? 'მმ' : unit === 'cm' ? 'სმ' : 'მ';
    return isLinearOnly
      ? `${fmt(lengthM)} ${unitLabel}`
      : `${fmt(lengthM)}×${fmt(widthM)} ${unitLabel}`;
  };

  return (
    <section className="no-print bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Calculator className="w-4 h-4 text-primary shrink-0" />
          <h2 className="text-xs font-semibold text-foreground whitespace-nowrap">
            ზომების სტატისტიკა (A4-ის გარეთ)
          </h2>
          <span className="text-[11px] font-mono tabular-nums text-muted-foreground whitespace-nowrap">
            {stats.items.length > 0 ? `${stats.totalPieces} ცალი` : '0 ჩანაწერი'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-muted-foreground hidden sm:inline">ზომის ერთეული:</span>
          <div className="inline-flex rounded-md border border-border p-0.5 bg-muted">
            {UNIT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setInputUnit(opt.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  inputUnit === opt.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Helpful unit mismatch hint */}
      {stats.hasSuspiciouslySmallMm && (
        <div
          className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[11px]"
          style={{
            backgroundColor: 'var(--status-warn-bg)',
            borderColor: 'var(--status-warn-border)',
            color: 'var(--status-warn)',
          }}
        >
          <span>
            შეყვანილი რიცხვები მცირეა (მილიმეტრებში ითვლება). თუ ზომები სანტიმეტრში ან მეტრშია, გადართეთ:
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setInputUnit('cm')}
              className="px-2 py-0.5 bg-card border rounded font-medium text-foreground hover:bg-muted cursor-pointer"
              style={{ borderColor: 'var(--status-warn-border)' }}
            >
              სმ
            </button>
            <button
              type="button"
              onClick={() => setInputUnit('m')}
              className="px-2 py-0.5 bg-card border rounded font-medium text-foreground hover:bg-muted cursor-pointer"
              style={{ borderColor: 'var(--status-warn-border)' }}
            >
              მ
            </button>
          </div>
        </div>
      )}

      {/* 4 Primary KPI Readouts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border">
        <div className="p-3.5 bg-card">
          <p className="text-[11px] font-medium text-muted-foreground">ჯამური ფართობი</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
            {stats.areaSqm.toFixed(2)}{' '}
            <span className="text-xs font-medium text-muted-foreground">მ²</span>
          </p>
          <p className="mt-0.5 text-[10px] font-mono tabular-nums text-muted-foreground">
            {stats.areaSqm > 0 &&
            Math.abs(stats.areaSqm - Number(stats.areaSqm.toFixed(2))) >= 0.0005
              ? `ზუსტად: ${stats.areaSqm.toFixed(3)} მ²`
              : 'სიგრძე × სიგანე × რაოდ.'}
          </p>
        </div>

        <div className="p-3.5 bg-card">
          <p className="text-[11px] font-medium text-muted-foreground">გრძივი მეტრი (ჯამი)</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
            {totals.totalLinearM.toFixed(2)}{' '}
            <span className="text-xs font-medium text-muted-foreground">მ</span>
          </p>
          <p className="mt-0.5 text-[10px] font-mono tabular-nums text-muted-foreground">
            {lengthSides}×სიგრძე + {widthSides}×სიგანე
          </p>
        </div>

        <div className="p-3.5 bg-card flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-medium text-muted-foreground truncate">მხოლოდ სიგრძე</p>
            <div className="inline-flex rounded border border-border p-0.5 bg-muted shrink-0">
              {([2, 1] as const).map((sides) => (
                <button
                  key={sides}
                  type="button"
                  onClick={() => setLengthSides(sides)}
                  title={sides === 2 ? 'ორივე მხარე (2×)' : 'მხოლოდ 1 მხარე (1×)'}
                  className={`px-1.5 py-0 text-[9.5px] font-mono font-semibold rounded transition-colors cursor-pointer ${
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
          <p className="text-xl font-bold font-mono tabular-nums text-foreground">
            {totals.lengthLinearM.toFixed(2)}{' '}
            <span className="text-xs font-medium text-muted-foreground">მ</span>
          </p>
          <p className="text-[10px] font-mono tabular-nums text-muted-foreground">
            {formatMm(totals.lengthLinearM)} · {lengthSides === 2 ? 'ორივე მხარე' : '1 მხარე'}
          </p>
        </div>

        <div className="p-3.5 bg-card flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-medium text-muted-foreground truncate">მხოლოდ სიგანე</p>
            <div className="inline-flex rounded border border-border p-0.5 bg-muted shrink-0">
              {([2, 1] as const).map((sides) => (
                <button
                  key={sides}
                  type="button"
                  onClick={() => setWidthSides(sides)}
                  title={sides === 2 ? 'ორივე მხარე (2×)' : 'მხოლოდ 1 მხარე (1×)'}
                  className={`px-1.5 py-0 text-[9.5px] font-mono font-semibold rounded transition-colors cursor-pointer ${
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
          <p className="text-xl font-bold font-mono tabular-nums text-foreground">
            {totals.widthLinearM.toFixed(2)}{' '}
            <span className="text-xs font-medium text-muted-foreground">მ</span>
          </p>
          <p className="text-[10px] font-mono tabular-nums text-muted-foreground">
            {formatMm(totals.widthLinearM)} · {widthSides === 2 ? 'ორივე მხარე' : '1 მხარე'}
          </p>
        </div>
      </div>

      {/* Footer note & toggle */}
      <div className="px-4 py-2 bg-muted/40 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono tabular-nums">
            1× (ს+გ): {stats.sumSidesM.toFixed(2)} მ
          </span>
          {stats.totalNotesCount > 0 && (
            <span className="font-mono tabular-nums">
              დათვლილია: {stats.parsedNotesCount}/{stats.totalNotesCount} ხაზი
            </span>
          )}
          {stats.items.length === 0 && (
            <span>
              ფორმატი: <span className="font-mono text-foreground">1200 × 600 = 4 ც.</span>
            </span>
          )}
        </div>

        {stats.items.length > 0 && (
          <button
            type="button"
            onClick={() => setShowBreakdown((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline whitespace-nowrap cursor-pointer"
          >
            {showBreakdown ? 'ჩაშლის დამალვა' : 'ჩაშლის ნახვა'}
            {showBreakdown ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Unparsed notes warning so nothing is silently skipped */}
      {stats.unparsedNotes.length > 0 && (
        <div
          className="px-4 py-2 border-t flex items-start gap-2 text-[11px]"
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

      {/* Always-inspectable itemized breakdown table */}
      {showBreakdown && stats.items.length > 0 && (
        <div className="border-t border-border overflow-x-auto">
          <table className="w-full text-[11px] text-left">
            <thead>
              <tr className="border-b border-border text-muted-foreground bg-muted/30">
                <th className="py-1.5 px-3 font-medium">ჩანაწერი</th>
                <th className="py-1.5 px-2 font-medium text-right whitespace-nowrap">1 ც. ზომა</th>
                <th className="py-1.5 px-2 font-medium text-right">რაოდ.</th>
                <th className="py-1.5 px-2 font-medium text-right whitespace-nowrap">
                  სიგრძე ({lengthSides}×)
                </th>
                <th className="py-1.5 px-2 font-medium text-right whitespace-nowrap">
                  სიგანე ({widthSides}×)
                </th>
                <th className="py-1.5 px-2 font-medium text-right whitespace-nowrap">
                  გრძივი მ.
                </th>
                <th className="py-1.5 px-3 font-medium text-right">ფართობი</th>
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
                    <td className="py-1.5 px-3 text-foreground max-w-[180px] truncate">
                      {item.refNum ? (
                        <span className="font-mono font-semibold text-primary mr-1">
                          #{item.refNum}
                        </span>
                      ) : null}
                      {item.rawLabel}
                    </td>
                    <td className="py-1.5 px-2 font-mono tabular-nums text-right text-muted-foreground whitespace-nowrap">
                      {formatPieceSize(item.lengthM, item.widthM, item.isLinearOnly, item.unitUsed)}
                    </td>
                    <td className="py-1.5 px-2 font-mono tabular-nums text-right font-medium text-foreground">
                      {item.qty}
                    </td>
                    <td className="py-1.5 px-2 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                      {rowLen.toFixed(2)} მ
                    </td>
                    <td className="py-1.5 px-2 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                      {item.isLinearOnly ? '—' : `${rowWid.toFixed(2)} მ`}
                    </td>
                    <td className="py-1.5 px-2 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                      {rowTotalLinear.toFixed(2)} მ
                    </td>
                    <td className="py-1.5 px-3 font-mono tabular-nums text-right font-semibold text-foreground whitespace-nowrap">
                      {item.isLinearOnly ? '—' : `${item.areaSqm.toFixed(3)} მ²`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
