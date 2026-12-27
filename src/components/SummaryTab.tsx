import React, { useEffect, useMemo, useState } from 'react';
import { Archive, CalendarDays, Download, Plus, RefreshCw, Users, X } from 'lucide-react';
import type { OrderDoc, RateSlotIndex, SummaryRateConfig, YearArchiveDoc } from '../types';
import { clampNum, clampStr, GEORGIAN_MONTHS } from '../types';
import { formatGel } from '../utils/format';
import { TopClientsView } from './TopClientsView';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export type RatePatch = {
  rate1?: number;
  rate2?: number;
  rate1Label?: string;
  rate2Label?: string;
  rate3Enabled?: boolean;
  rate3Label?: string;
  rate3?: number;
  rate4Enabled?: boolean;
  rate4Label?: string;
  rate4?: number;
  rate5Enabled?: boolean;
  rate5Label?: string;
  rate5?: number;
};

interface SummaryTabProps {
  currentYear: string;
  canEdit?: boolean;
  orders: OrderDoc[];
  yearArchive: YearArchiveDoc | null;
  activeOrderCountInYear: number;
  hasMoreOrdersInYear: boolean;
  rateSlots: SummaryRateConfig[];
  archiving: boolean;
  checkingCrossYear: boolean;
  crossYearChecked: boolean;
  onUpdateRateSettings: (patch: RatePatch, activityText: string) => Promise<void>;
  onExportYearExcel: () => Promise<void>;
  onArchiveYear: (carryOverUnfinished: boolean) => Promise<void>;
  onCheckCrossYear: () => Promise<void>;
}

const RATE_COLORS: Record<RateSlotIndex, string> = {
  1: 'var(--status-info)',
  2: 'var(--status-warn)',
  3: '#8b5cf6',
  4: '#ec4899',
  5: '#14b8a6',
};

function getRateFieldKey(slot: RateSlotIndex): 'rate1' | 'rate2' | 'rate3' | 'rate4' | 'rate5' {
  return `rate${slot}` as 'rate1' | 'rate2' | 'rate3' | 'rate4' | 'rate5';
}

function getLabelFieldKey(
  slot: RateSlotIndex
): 'rate1Label' | 'rate2Label' | 'rate3Label' | 'rate4Label' | 'rate5Label' {
  return `rate${slot}Label` as
    | 'rate1Label'
    | 'rate2Label'
    | 'rate3Label'
    | 'rate4Label'
    | 'rate5Label';
}

function getEnabledFieldKey(
  slot: 3 | 4 | 5
): 'rate3Enabled' | 'rate4Enabled' | 'rate5Enabled' {
  return `rate${slot}Enabled` as 'rate3Enabled' | 'rate4Enabled' | 'rate5Enabled';
}

function getMetricsGridClass(cardCount: number): string {
  if (cardCount <= 4) return 'grid grid-cols-2 lg:grid-cols-4';
  if (cardCount === 5) return 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5';
  if (cardCount === 6) return 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6';
  return 'grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7';
}

export const SummaryTab: React.FC<SummaryTabProps> = ({
  currentYear,
  canEdit = true,
  orders,
  yearArchive,
  activeOrderCountInYear,
  hasMoreOrdersInYear,
  rateSlots,
  archiving,
  checkingCrossYear,
  crossYearChecked,
  onUpdateRateSettings,
  onExportYearExcel,
  onArchiveYear,
  onCheckCrossYear,
}) => {
  const [subPage, setSubPage] = useState<'monthly' | 'clients'>('monthly');
  const [labelDrafts, setLabelDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      rateSlots.map((s) => [s.slot, s.label === s.defaultLabel ? '' : s.label])
    )
  );
  const [percentDrafts, setPercentDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(rateSlots.map((s) => [s.slot, String(s.percent)]))
  );
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [carryOverUnfinished, setCarryOverUnfinished] = useState(true);
  const [exporting, setExporting] = useState(false);

  const nextYear = /^\d{4}$/.test(currentYear) ? String(Number(currentYear) + 1) : '';
  const unfinishedCount = useMemo(
    () => orders.filter((o) => !o.deletedAt && !o.completed).length,
    [orders]
  );

  const slotsSignature = rateSlots
    .map((s) => `${s.slot}:${s.enabled ? 1 : 0}:${s.label}:${s.percent}`)
    .join('|');

  useEffect(() => {
    setLabelDrafts(
      Object.fromEntries(
        rateSlots.map((s) => [s.slot, s.label === s.defaultLabel ? '' : s.label])
      )
    );
    setPercentDrafts(Object.fromEntries(rateSlots.map((s) => [s.slot, String(s.percent)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotsSignature]);

  const activeRates = useMemo(() => rateSlots.filter((s) => s.enabled), [rateSlots]);
  const nextDisabledSlot = useMemo(
    () => rateSlots.find((s) => !s.enabled && s.slot >= 3) ?? null,
    [rateSlots]
  );

  // Only completed orders belonging to the selected completion year count toward Annual Summary.
  // If a valid completedDate exists, use its year/month strictly; legacy orders without completedDate fall back to order.year / createdDate.
  const completedOrders = useMemo(() => {
    const yearPrefix = `${currentYear}-`;
    return orders.filter((o) => {
      if (o.completed !== true || o.deletedAt) return false;
      const hasValidCompletedDate =
        typeof o.completedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.completedDate);
      if (hasValidCompletedDate) {
        return o.completedDate.startsWith(yearPrefix);
      }
      return o.year === currentYear;
    });
  }, [orders, currentYear]);

  const isCurrentCalendarYear = currentYear === String(new Date().getFullYear());

  const {
    months,
    currentMonthIdx,
    currentMonthName,
    currentMonthCount,
    currentMonthCnc,
    currentMonthRates,
    totals,
  } = useMemo(() => {
    const stats = GEORGIAN_MONTHS.map((monthName, idx) => ({
      idx,
      monthName,
      count: 0,
      cnc: 0,
    }));

    for (const o of completedOrders) {
      const cncVal = Number(o.cncCost) || 0;
      const hasValidCompletedDate =
        typeof o.completedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.completedDate);
      const dateStr = hasValidCompletedDate ? o.completedDate : o.createdDate || '';
      const parts = dateStr.split('-');
      const parsedMonth = parts.length >= 2 ? Number(parts[1]) : NaN;
      const mIdx = Number.isFinite(parsedMonth)
        ? Math.max(0, Math.min(11, parsedMonth - 1))
        : 0;
      stats[mIdx].count += 1;
      stats[mIdx].cnc += cncVal;
    }

    for (let i = 0; i < 12; i += 1) {
      stats[i].count += Number(yearArchive?.monthCounts?.[i]) || 0;
      stats[i].cnc += Number(yearArchive?.monthCncTotals?.[i]) || 0;
    }

    let yearCount = 0;
    let yearCnc = 0;
    const yearRateTotals = activeRates.map(() => 0);

    const computed = stats.map((m) => {
      const rateValues = activeRates.map((r, rIdx) => {
        const val = (m.cnc * r.percent) / 100;
        yearRateTotals[rIdx] += val;
        return val;
      });
      yearCount += m.count;
      yearCnc += m.cnc;
      return { ...m, rateValues };
    });

    const currentMonthIdx = isCurrentCalendarYear ? new Date().getMonth() : -1;
    const currentMonthName =
      currentMonthIdx >= 0 ? GEORGIAN_MONTHS[currentMonthIdx] || '' : '';
    const activeMonthStats = currentMonthIdx >= 0 ? computed[currentMonthIdx] : null;
    const currentMonthCount = activeMonthStats ? activeMonthStats.count : yearCount;
    const currentMonthCnc = activeMonthStats ? activeMonthStats.cnc : yearCnc;
    const currentMonthRates = activeMonthStats
      ? activeMonthStats.rateValues
      : yearRateTotals;

    return {
      months: computed,
      currentMonthIdx,
      currentMonthName,
      currentMonthCount,
      currentMonthCnc,
      currentMonthRates,
      totals: { yearCount, yearCnc, yearRateTotals },
    };
  }, [completedOrders, yearArchive, activeRates, isCurrentCalendarYear]);

  const commitPercent = (slot: SummaryRateConfig, draft: string) => {
    if (!canEdit) return;
    const clean = clampNum(Number(draft), 0, 100);
    setPercentDrafts((prev) => ({ ...prev, [slot.slot]: String(clean) }));
    if (clean !== slot.percent) {
      const field = getRateFieldKey(slot.slot);
      void onUpdateRateSettings(
        { [field]: clean },
        `შეცვალა განაკვეთი „${slot.label}“ (${clean}%)`
      );
    }
  };

  const commitLabel = (slot: SummaryRateConfig, draft: string) => {
    if (!canEdit) return;
    const clean = clampStr(draft, 40).trim();
    const currentStored = slot.label === slot.defaultLabel ? '' : slot.label;
    if (clean !== currentStored) {
      const field = getLabelFieldKey(slot.slot);
      const nextDisplay = clean || slot.defaultLabel;
      void onUpdateRateSettings(
        { [field]: clean },
        `შეცვალა განაკვეთის დასახელება: ${nextDisplay}`
      );
    }
  };

  const handleAddRateSlot = () => {
    if (!canEdit || !nextDisabledSlot || nextDisabledSlot.slot < 3) return;
    const slotNum = nextDisabledSlot.slot as 3 | 4 | 5;
    void onUpdateRateSettings(
      {
        [getEnabledFieldKey(slotNum)]: true,
        [getRateFieldKey(slotNum)]: nextDisabledSlot.percent,
        [getLabelFieldKey(slotNum)]:
          nextDisabledSlot.label === nextDisabledSlot.defaultLabel ? '' : nextDisabledSlot.label,
      },
      `დაამატა ${nextDisabledSlot.defaultLabel}`
    );
  };

  const handleRemoveRateSlot = (slot: SummaryRateConfig) => {
    if (!canEdit || slot.slot < 3) return;
    const slotNum = slot.slot as 3 | 4 | 5;
    void onUpdateRateSettings(
      { [getEnabledFieldKey(slotNum)]: false },
      `წაშალა განაკვეთი „${slot.label}“`
    );
  };

  const totalMetricCards = 2 + activeRates.length;

  return (
    <section className="space-y-4">
      {/* Header Title */}
      <div>
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {subPage === 'monthly' ? 'წლიური შეჯამება' : 'ტოპ 10 დამკვეთი'}
          </h1>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {currentYear} წელი
          </span>
          {!canEdit && (
            <span className="text-[11px] font-medium text-muted-foreground">
              · მხოლოდ ნახვის რეჟიმი
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          {subPage === 'monthly' ? (
            <>
              ითვლება მხოლოდ <strong className="text-foreground">შესრულებულად</strong> მონიშნული
              შეკვეთების CNC ჯამი შესრულების თარიღის (წლისა და თვის) მიხედვით.
              {yearArchive && yearArchive.archivedOrdersCount > 0 && (
                <span className="ml-1.5 font-medium" style={{ color: 'var(--status-info)' }}>
                  · არქივირებულია {yearArchive.archivedOrdersCount} შეკვეთა
                </span>
              )}
            </>
          ) : (
            <>
              {currentYear} წლის ტოპ 10 დამკვეთი{' '}
              <strong className="text-foreground">CNC თანხის</strong> მიხედვით (მხოლოდ შესრულებული
              შეკვეთები).
            </>
          )}
        </p>
      </div>

      {/* Single-Row Page Switcher + Uniform Editable Rate Chips (1–5) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex h-8 items-center rounded-lg border border-border bg-muted p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setSubPage('monthly')}
            className={`h-[26px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subPage === 'monthly'
                ? 'nav-tab-active'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <CalendarDays className="size-3.5 shrink-0" />
            <span>წლიური შეჯამება</span>
          </button>
          <button
            type="button"
            onClick={() => setSubPage('clients')}
            className={`h-[26px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              subPage === 'clients'
                ? 'nav-tab-active'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Users className="size-3.5 shrink-0" />
            <span>ტოპ 10 დამკვეთი</span>
          </button>
        </div>

        {subPage === 'monthly' && (
          <>
            {activeRates.map((slot) => {
              const color = RATE_COLORS[slot.slot];
              const isRemovable = canEdit && slot.slot >= 3;
              if (!canEdit) {
                return (
                  <div
                    key={slot.slot}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 shrink-0"
                  >
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-xs font-medium text-foreground whitespace-nowrap">
                      {slot.label}
                    </span>
                    <span className="h-3.5 w-px bg-border shrink-0" />
                    <span className="text-xs font-medium text-foreground tabular-nums">
                      {slot.percent}%
                    </span>
                  </div>
                );
              }
              return (
                <div
                  key={slot.slot}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2 shrink-0 focus-within:ring-2 focus-within:ring-ring"
                >
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <input
                    type="text"
                    maxLength={40}
                    value={labelDrafts[slot.slot] ?? ''}
                    placeholder={slot.defaultLabel}
                    aria-label={`${slot.defaultLabel} სახელი`}
                    title="შეგიძლიათ ჩაწეროთ თანამშრომლის სახელი"
                    onChange={(e) =>
                      setLabelDrafts((prev) => ({ ...prev, [slot.slot]: e.target.value }))
                    }
                    onBlur={() => commitLabel(slot, labelDrafts[slot.slot] ?? '')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    className="w-[88px] h-6 bg-transparent text-xs font-medium text-foreground placeholder:text-muted-foreground outline-none"
                  />
                  <span className="h-3.5 w-px bg-border shrink-0" />
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={100}
                    value={percentDrafts[slot.slot] ?? String(slot.percent)}
                    aria-label={`${slot.label} პროცენტი`}
                    onChange={(e) =>
                      setPercentDrafts((prev) => ({ ...prev, [slot.slot]: e.target.value }))
                    }
                    onBlur={() =>
                      commitPercent(slot, percentDrafts[slot.slot] ?? String(slot.percent))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    className="w-[38px] h-6 bg-transparent text-right text-xs font-medium text-foreground tabular-nums outline-none"
                  />
                  <span className="text-xs font-medium text-muted-foreground">%</span>
                  {isRemovable && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRateSlot(slot)}
                      title="განაკვეთის წაშლა"
                      aria-label={`${slot.label} წაშლა`}
                      className="ml-0.5 text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {canEdit && nextDisabledSlot && (
              <button
                type="button"
                onClick={handleAddRateSlot}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-dashed border-border bg-card px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                title={`დაამატე ${nextDisabledSlot.defaultLabel}`}
              >
                <Plus className="size-3.5 shrink-0" />
                <span>განაკვეთი {nextDisabledSlot.slot}</span>
              </button>
            )}
          </>
        )}
      </div>

      {subPage === 'clients' ? (
        <TopClientsView
          currentYear={currentYear}
          completedOrders={completedOrders}
          archivedOrdersCount={yearArchive?.archivedOrdersCount || 0}
          checkingCrossYear={checkingCrossYear}
          crossYearChecked={crossYearChecked}
          onCheckCrossYear={onCheckCrossYear}
        />
      ) : (
        <>
          {/* Quota-Friendly Archive & Export Bar */}
          <Card className="p-3 border border-border bg-muted flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs text-muted-foreground">
              {crossYearChecked
                ? `სხვა წლებში შექმნილი და ${currentYear} წელს დასრულებული შეკვეთები გადამოწმებულია.`
                : 'ლიმიტების დაზოგვისთვის სხვა წლის შეკვეთები ავტომატურად არ იტვირთება.'}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={checkingCrossYear}
                onClick={() => void onCheckCrossYear()}
                className="h-8 px-3 text-xs font-medium gap-1.5 bg-card"
              >
                <RefreshCw className={`size-3.5 ${checkingCrossYear ? 'animate-spin' : ''}`} />
                <span>{checkingCrossYear ? 'მოწმდება...' : 'სხვა წლის შემოწმება'}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={exporting || archiving}
                onClick={async () => {
                  setExporting(true);
                  try {
                    await onExportYearExcel();
                  } finally {
                    setExporting(false);
                  }
                }}
                className="h-8 px-3 text-xs font-medium gap-1.5 bg-card"
              >
                <Download className="size-3.5" />
                <span>{exporting ? 'იტვირთება...' : 'Excel ექსპორტი'}</span>
              </Button>
              {canEdit && (activeOrderCountInYear > 0 || hasMoreOrdersInYear) && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={archiving || exporting}
                  onClick={() => {
                    setCarryOverUnfinished(true);
                    setConfirmArchiveOpen(true);
                  }}
                  className="h-8 px-3 text-xs font-semibold gap-1.5"
                >
                  <Archive className="size-3.5" />
                  <span>{archiving ? 'არქივდება...' : 'წლის არქივაცია'}</span>
                </Button>
              )}
            </div>
          </Card>

          {/* Metrics Strip (Dynamic for 2–5 Active Rates) */}
          <Card className="border border-border py-0 overflow-hidden">
            <div
              className={`${getMetricsGridClass(totalMetricCards)} divide-y lg:divide-y-0 lg:divide-x divide-border`}
            >
              <div className="p-4">
                <div className="text-xs text-muted-foreground">
                  {isCurrentCalendarYear
                    ? `შესრულებული (${currentMonthName})`
                    : 'შესრულებული შეკვეთები'}
                </div>
                <div className="text-xl font-semibold tabular-nums text-foreground mt-1">
                  {currentMonthCount}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs text-muted-foreground">
                  {isCurrentCalendarYear
                    ? `CNC ჯამი (${currentMonthName})`
                    : `სულ ${currentYear} CNC ჯამი`}
                </div>
                <div
                  className="text-xl font-semibold tabular-nums mt-1"
                  style={{ color: 'var(--status-success)' }}
                >
                  {formatGel(currentMonthCnc)}
                </div>
              </div>
              {activeRates.map((slot, rIdx) => (
                <div key={slot.slot} className="p-4 min-w-0">
                  <div className="text-xs text-muted-foreground truncate">
                    {isCurrentCalendarYear
                      ? `${slot.label} (${slot.percent}% · ${currentMonthName})`
                      : `${slot.label} (${slot.percent}%)`}
                  </div>
                  <div
                    className="text-xl font-semibold tabular-nums mt-1"
                    style={{ color: RATE_COLORS[slot.slot] }}
                  >
                    {formatGel(currentMonthRates[rIdx] ?? 0)}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Monthly Table (Dynamic for 2–5 Active Rates) */}
          <Card className="overflow-hidden border border-border py-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted hover:bg-muted border-b border-border">
                    <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                      თვე
                    </TableHead>
                    <TableHead className="py-2.5 px-4 text-center text-xs font-medium text-muted-foreground">
                      შესრულებული
                    </TableHead>
                    <TableHead className="py-2.5 px-4 text-right text-xs font-medium text-foreground">
                      თვის CNC ჯამი (₾)
                    </TableHead>
                    {activeRates.map((slot) => (
                      <TableHead
                        key={slot.slot}
                        className="py-2.5 px-4 text-right text-xs font-medium text-muted-foreground whitespace-nowrap"
                      >
                        {slot.label} ({slot.percent}%)
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {months.map((m) => {
                    const isCurrentMonth = m.idx === currentMonthIdx;
                    return (
                      <TableRow
                        key={m.idx}
                        className={`border-b border-border ${
                          isCurrentMonth
                            ? 'surface-primary-subtle'
                            : m.count > 0
                              ? ''
                              : 'opacity-60'
                        }`}
                      >
                        <TableCell className="py-2.5 px-4 text-sm font-medium text-foreground">
                          {m.monthName}
                        </TableCell>
                        <TableCell className="py-2.5 px-4 text-center text-sm tabular-nums">
                          {m.count}
                        </TableCell>
                        <TableCell
                          className="py-2.5 px-4 text-right text-sm font-semibold tabular-nums"
                          style={{ color: 'var(--status-success)' }}
                        >
                          {formatGel(m.cnc)}
                        </TableCell>
                        {activeRates.map((slot, rIdx) => (
                          <TableCell
                            key={slot.slot}
                            className="py-2.5 px-4 text-right text-sm font-medium tabular-nums"
                            style={{ color: RATE_COLORS[slot.slot] }}
                          >
                            {formatGel(m.rateValues[rIdx] ?? 0)}
                          </TableCell>
                        ))}
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter className="bg-muted border-t border-border">
                  <TableRow className="hover:bg-muted">
                    <TableCell className="py-3 px-4 text-sm font-semibold text-foreground">
                      სულ წლიური ({currentYear})
                    </TableCell>
                    <TableCell className="py-3 px-4 text-center text-sm font-semibold tabular-nums">
                      {totals.yearCount}
                    </TableCell>
                    <TableCell
                      className="py-3 px-4 text-right text-sm font-bold tabular-nums"
                      style={{ color: 'var(--status-success)' }}
                    >
                      {formatGel(totals.yearCnc)}
                    </TableCell>
                    {activeRates.map((slot, rIdx) => (
                      <TableCell
                        key={slot.slot}
                        className="py-3 px-4 text-right text-sm font-bold tabular-nums"
                        style={{ color: RATE_COLORS[slot.slot] }}
                      >
                        {formatGel(totals.yearRateTotals[rIdx] ?? 0)}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </Card>
        </>
      )}

      <AlertDialog open={confirmArchiveOpen} onOpenChange={setConfirmArchiveOpen}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              {currentYear} წლის არქივაცია და გასუფთავება
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm space-y-2.5">
              <span className="block">
                სისტემა ჯერ ჩამოტვირთავს <strong>{currentYear} წლის</strong> ყველა შეკვეთას{' '}
                <strong>Excel ფაილად</strong>, შეინახავს თვეების ჯამებს ამ წლიურ შეჯამებაში და
                შემდეგ ბაზიდან წაშლის {carryOverUnfinished ? 'დასრულებულ და წაშლილ' : 'ყველა'}{' '}
                {currentYear} წლის შეკვეთას ლიმიტების გასათავისუფლებლად.
              </span>
              {nextYear && (
                <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/60 p-3 text-left cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={carryOverUnfinished}
                    onChange={(e) => setCarryOverUnfinished(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-input accent-primary shrink-0"
                  />
                  <span className="space-y-0.5">
                    <span className="block text-xs font-semibold text-foreground">
                      შეუსრულებელი შეკვეთები გადავიტანო {nextYear} წელში (არ წაიშალოს)
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {!hasMoreOrdersInYear && unfinishedCount > 0
                        ? `ნაპოვნია ${unfinishedCount} შეუსრულებელი შეკვეთა — გადაინაცვლებს ${nextYear} წლის სიაში.`
                        : `არქივაციისას ყველა შეუსრულებელი შეკვეთა უსაფრთხოდ გადავა ${nextYear} წელში.`}
                    </span>
                  </span>
                </label>
              )}
              {isCurrentCalendarYear && (
                <span className="block font-medium" style={{ color: 'var(--status-warn)' }}>
                  ყურადღება: არჩეულია მიმდინარე კალენდარული წელი ({currentYear}).
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={archiving}
              onClick={() => {
                const moveUnfinished = carryOverUnfinished;
                setConfirmArchiveOpen(false);
                void onArchiveYear(moveUnfinished);
              }}
              className="h-9 px-4 text-sm font-semibold"
            >
              Excel + არქივაცია
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
