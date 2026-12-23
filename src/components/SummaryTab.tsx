import React, { useEffect, useMemo, useState } from 'react';
import { Archive, Download, RefreshCw } from 'lucide-react';
import type { OrderDoc, YearArchiveDoc } from '../types';
import { clampNum, GEORGIAN_MONTHS } from '../types';
import { formatGel } from '../utils/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

interface SummaryTabProps {
  currentYear: string;
  orders: OrderDoc[];
  yearArchive: YearArchiveDoc | null;
  activeOrderCountInYear: number;
  hasMoreOrdersInYear: boolean;
  rate1: number;
  rate2: number;
  archiving: boolean;
  checkingCrossYear: boolean;
  crossYearChecked: boolean;
  onUpdateRate: (key: 'rate1' | 'rate2', val: number) => Promise<void>;
  onExportYearExcel: () => Promise<void>;
  onArchiveYear: () => Promise<void>;
  onCheckCrossYear: () => Promise<void>;
}

export const SummaryTab: React.FC<SummaryTabProps> = ({
  currentYear,
  orders,
  yearArchive,
  activeOrderCountInYear,
  hasMoreOrdersInYear,
  rate1,
  rate2,
  archiving,
  checkingCrossYear,
  crossYearChecked,
  onUpdateRate,
  onExportYearExcel,
  onArchiveYear,
  onCheckCrossYear,
}) => {
  const [rate1Draft, setRate1Draft] = useState(String(rate1));
  const [rate2Draft, setRate2Draft] = useState(String(rate2));
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setRate1Draft(String(rate1));
  }, [rate1]);

  useEffect(() => {
    setRate2Draft(String(rate2));
  }, [rate2]);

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
    currentMonthRate1,
    currentMonthRate2,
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
    let yearRate1 = 0;
    let yearRate2 = 0;

    const computed = stats.map((m) => {
      const r1 = (m.cnc * rate1) / 100;
      const r2 = (m.cnc * rate2) / 100;
      yearCount += m.count;
      yearCnc += m.cnc;
      yearRate1 += r1;
      yearRate2 += r2;
      return { ...m, r1, r2 };
    });

    const currentMonthIdx = isCurrentCalendarYear ? new Date().getMonth() : -1;
    const currentMonthName =
      currentMonthIdx >= 0 ? GEORGIAN_MONTHS[currentMonthIdx] || '' : '';
    const activeMonthStats = currentMonthIdx >= 0 ? computed[currentMonthIdx] : null;
    const currentMonthCount = activeMonthStats ? activeMonthStats.count : yearCount;
    const currentMonthCnc = activeMonthStats ? activeMonthStats.cnc : yearCnc;
    const currentMonthRate1 = activeMonthStats ? activeMonthStats.r1 : yearRate1;
    const currentMonthRate2 = activeMonthStats ? activeMonthStats.r2 : yearRate2;

    return {
      months: computed,
      currentMonthIdx,
      currentMonthName,
      currentMonthCount,
      currentMonthCnc,
      currentMonthRate1,
      currentMonthRate2,
      totals: { yearCount, yearCnc, yearRate1, yearRate2 },
    };
  }, [completedOrders, yearArchive, rate1, rate2, currentYear, isCurrentCalendarYear]);

  const commitRate = (key: 'rate1' | 'rate2', draft: string) => {
    const clean = clampNum(Number(draft), 0, 100);
    if (key === 'rate1' && clean !== rate1) void onUpdateRate('rate1', clean);
    if (key === 'rate2' && clean !== rate2) void onUpdateRate('rate2', clean);
  };

  return (
    <section className="space-y-4">
      {/* Header & Rate Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              წლიური შეჯამება
            </h1>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {currentYear} წელი
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            ითვლება მხოლოდ <strong className="text-foreground">შესრულებულად</strong> მონიშნული
            შეკვეთების CNC ჯამი შესრულების თარიღის (წლისა და თვის) მიხედვით.
            {yearArchive && yearArchive.archivedOrdersCount > 0 && (
              <span className="ml-1.5 font-medium" style={{ color: 'var(--status-info)' }}>
                · არქივირებულია {yearArchive.archivedOrdersCount} შეკვეთა
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
            <Label htmlFor="rate1-input" className="text-xs font-medium whitespace-nowrap text-muted-foreground">
              განაკვეთი 1
            </Label>
            <Input
              id="rate1-input"
              type="number"
              step="0.5"
              min={0}
              max={100}
              value={rate1Draft}
              onChange={(e) => setRate1Draft(e.target.value)}
              onBlur={() => commitRate('rate1', rate1Draft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRate('rate1', rate1Draft);
              }}
              className="w-16 h-7 text-right text-xs font-semibold tabular-nums"
            />
            <span className="text-xs text-muted-foreground">%</span>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
            <Label htmlFor="rate2-input" className="text-xs font-medium whitespace-nowrap text-muted-foreground">
              განაკვეთი 2
            </Label>
            <Input
              id="rate2-input"
              type="number"
              step="0.5"
              min={0}
              max={100}
              value={rate2Draft}
              onChange={(e) => setRate2Draft(e.target.value)}
              onBlur={() => commitRate('rate2', rate2Draft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRate('rate2', rate2Draft);
              }}
              className="w-16 h-7 text-right text-xs font-semibold tabular-nums"
            />
            <span className="text-xs text-muted-foreground">%</span>
          </div>
        </div>
      </div>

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
          {(activeOrderCountInYear > 0 || hasMoreOrdersInYear) && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={archiving || exporting}
              onClick={() => setConfirmArchiveOpen(true)}
              className="h-8 px-3 text-xs font-semibold gap-1.5"
            >
              <Archive className="size-3.5" />
              <span>{archiving ? 'არქივდება...' : 'წლის არქივაცია'}</span>
            </Button>
          )}
        </div>
      </Card>

      {/* Metrics Strip */}
      <Card className="border border-border py-0 overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              {isCurrentCalendarYear
                ? `შესრულებული შეკვეთები (${currentMonthName})`
                : 'შესრულებული შეკვეთები'}
            </div>
            <div className="text-xl font-semibold tabular-nums text-foreground mt-1">
              {currentMonthCount}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              {isCurrentCalendarYear
                ? `მიმდინარე თვის ჯამი (${currentMonthName})`
                : `სულ ${currentYear} წლის CNC ჯამი`}
            </div>
            <div
              className="text-xl font-semibold tabular-nums mt-1"
              style={{ color: 'var(--status-success)' }}
            >
              {formatGel(currentMonthCnc)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              {isCurrentCalendarYear
                ? `პროცენტი 1 (${rate1}% · ${currentMonthName})`
                : `პროცენტი 1 (${rate1}%)`}
            </div>
            <div
              className="text-xl font-semibold tabular-nums mt-1"
              style={{ color: 'var(--status-info)' }}
            >
              {formatGel(currentMonthRate1)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              {isCurrentCalendarYear
                ? `პროცენტი 2 (${rate2}% · ${currentMonthName})`
                : `პროცენტი 2 (${rate2}%)`}
            </div>
            <div
              className="text-xl font-semibold tabular-nums mt-1"
              style={{ color: 'var(--status-warn)' }}
            >
              {formatGel(currentMonthRate2)}
            </div>
          </div>
        </div>
      </Card>

      {/* Monthly Table */}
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
                <TableHead className="py-2.5 px-4 text-right text-xs font-medium text-muted-foreground">
                  პროცენტი 1 ({rate1}%)
                </TableHead>
                <TableHead className="py-2.5 px-4 text-right text-xs font-medium text-muted-foreground">
                  პროცენტი 2 ({rate2}%)
                </TableHead>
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
                    <TableCell
                      className="py-2.5 px-4 text-right text-sm font-medium tabular-nums"
                      style={{ color: 'var(--status-info)' }}
                    >
                      {formatGel(m.r1)}
                    </TableCell>
                    <TableCell
                      className="py-2.5 px-4 text-right text-sm font-medium tabular-nums"
                      style={{ color: 'var(--status-warn)' }}
                    >
                      {formatGel(m.r2)}
                    </TableCell>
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
                <TableCell
                  className="py-3 px-4 text-right text-sm font-bold tabular-nums"
                  style={{ color: 'var(--status-info)' }}
                >
                  {formatGel(totals.yearRate1)}
                </TableCell>
                <TableCell
                  className="py-3 px-4 text-right text-sm font-bold tabular-nums"
                  style={{ color: 'var(--status-warn)' }}
                >
                  {formatGel(totals.yearRate2)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Card>

      <AlertDialog open={confirmArchiveOpen} onOpenChange={setConfirmArchiveOpen}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              {currentYear} წლის არქივაცია და გასუფთავება
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm space-y-2">
              <span className="block">
                სისტემა ჯერ ჩამოტვირთავს <strong>{currentYear} წლის</strong> ყველა შეკვეთას{' '}
                <strong>Excel ფაილად</strong>, შეინახავს თვეების ჯამებს ამ წლიურ შეჯამებაში და
                შემდეგ ბაზიდან წაშლის {currentYear} წლის შეკვეთებს ლიმიტების გასათავისუფლებლად.
              </span>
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
                setConfirmArchiveOpen(false);
                void onArchiveYear();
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
