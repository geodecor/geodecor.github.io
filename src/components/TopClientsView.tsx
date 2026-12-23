import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Mail, Phone, RefreshCw } from 'lucide-react';
import type { OrderDoc } from '../types';
import { formatGel } from '../utils/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface ClientStat {
  id: string;
  name: string;
  altNames: string[];
  phone: string;
  email: string;
  taxId: string;
  ordersCount: number;
  boardsQty: number;
  boardsCost: number;
  cncCost: number;
  totalCost: number;
  invoiceCount: number;
  lastDate: string;
}

interface TopClientsSnapshot {
  year: string;
  updatedAtText: string;
  sourceCount: number;
  sourceCncSum: number;
  top10: ClientStat[];
  uniqueClientsCount: number;
  top10Totals: {
    orders: number;
    boardsQty: number;
    boardsCost: number;
    cnc: number;
    total: number;
    invoices: number;
  };
  yearTotals: {
    orders: number;
    boardsQty: number;
    boardsCost: number;
    cnc: number;
    total: number;
    invoices: number;
  };
  maxCnc: number;
}

interface TopClientsViewProps {
  currentYear: string;
  completedOrders: OrderDoc[];
  archivedOrdersCount: number;
  checkingCrossYear: boolean;
  crossYearChecked: boolean;
  onCheckCrossYear: () => Promise<void>;
}

function formatQty(val: number): string {
  const safe = Number(val) || 0;
  return Number.isInteger(safe) ? String(safe) : Number(safe.toFixed(2)).toString();
}

function formatTimeNow(): string {
  try {
    return new Date().toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function normalizeClientName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function extractPhoneKeys(raw: string): string[] {
  if (!raw) return [];
  const parts = raw.split(/[,;/|]+/);
  const keys = new Set<string>();
  for (const part of parts) {
    let digits = part.replace(/\D/g, '');
    if (digits.startsWith('00995') && digits.length >= 14) {
      digits = digits.slice(5);
    } else if (digits.startsWith('995') && digits.length === 12) {
      digits = digits.slice(3);
    }
    if (digits.length >= 7) {
      keys.add(`tel:${digits}`);
    }
  }
  return Array.from(keys);
}

function extractEmailKeys(raw: string): string[] {
  if (!raw) return [];
  const parts = raw.split(/[,;\s/|]+/);
  const keys = new Set<string>();
  for (const part of parts) {
    const clean = part.trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
      keys.add(`mail:${clean}`);
    }
  }
  return Array.from(keys);
}

function buildTopClientsSnapshot(orders: OrderDoc[], year: string): TopClientsSnapshot {
  const n = orders.length;
  // Union-Find so orders sharing the same phone, email, or normalized name
  // merge into a single client (including transitive chains A↔B↔C).
  const parent = new Array<number>(n);
  for (let i = 0; i < n; i++) parent[i] = i;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    while (parent[x] !== root) {
      const next = parent[x];
      parent[x] = root;
      x = next;
    }
    return root;
  };

  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const keyOwner = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    const o = orders[i];
    const phoneKeys = extractPhoneKeys(o.phone || '');
    const emailKeys = extractEmailKeys(o.email || '');
    const rawName = (o.clientName || '').trim().replace(/\s+/g, ' ');
    const normName = normalizeClientName(rawName);
    const joinKeys = [...phoneKeys, ...emailKeys];
    if (normName && normName !== 'უსახელო დამკვეთი') {
      joinKeys.push(`name:${normName}`);
    }

    for (const k of joinKeys) {
      const prev = keyOwner.get(k);
      if (prev !== undefined) {
        union(prev, i);
      } else {
        keyOwner.set(k, i);
      }
    }
  }

  interface GroupAccum {
    orders: OrderDoc[];
    ordersCount: number;
    boardsQty: number;
    boardsCost: number;
    cncCost: number;
    totalCost: number;
    invoiceCount: number;
    lastDate: string;
    latestName: string;
    latestPhone: string;
    latestEmail: string;
    latestTaxId: string;
    nameCounts: Map<string, { display: string; count: number }>;
  }

  const groups = new Map<number, GroupAccum>();

  let yearOrders = 0;
  let yearBoardsQty = 0;
  let yearBoardsCost = 0;
  let yearCnc = 0;
  let yearTotal = 0;
  let yearInvoices = 0;

  for (let i = 0; i < n; i++) {
    const o = orders[i];
    const root = find(i);
    const displayName = (o.clientName || '').trim().replace(/\s+/g, ' ') || 'უსახელო დამკვეთი';
    const normName = normalizeClientName(displayName);
    const items = Array.isArray(o.items) ? o.items : [];
    const boardsQty = items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
    const boardsCost = items.reduce(
      (sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0),
      0
    );
    const cncCost = Number(o.cncCost) || 0;
    const rawTotal = Number(o.totalCost) || 0;
    const totalCost = rawTotal > 0 ? rawTotal : boardsCost + cncCost;
    const orderDate =
      typeof o.completedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.completedDate)
        ? o.completedDate
        : o.createdDate || '';
    const hasInvoice = Boolean(o.needsInvoice);

    yearOrders += 1;
    yearBoardsQty += boardsQty;
    yearBoardsCost += boardsCost;
    yearCnc += cncCost;
    yearTotal += totalCost;
    if (hasInvoice) yearInvoices += 1;

    let g = groups.get(root);
    if (!g) {
      g = {
        orders: [],
        ordersCount: 0,
        boardsQty: 0,
        boardsCost: 0,
        cncCost: 0,
        totalCost: 0,
        invoiceCount: 0,
        lastDate: '',
        latestName: displayName,
        latestPhone: '',
        latestEmail: '',
        latestTaxId: '',
        nameCounts: new Map(),
      };
      groups.set(root, g);
    }

    g.orders.push(o);
    g.ordersCount += 1;
    g.boardsQty += boardsQty;
    g.boardsCost += boardsCost;
    g.cncCost += cncCost;
    g.totalCost += totalCost;
    if (hasInvoice) g.invoiceCount += 1;

    const prevNameEntry = g.nameCounts.get(normName);
    if (prevNameEntry) {
      prevNameEntry.count += 1;
      prevNameEntry.display = displayName;
    } else {
      g.nameCounts.set(normName, { display: displayName, count: 1 });
    }

    const phoneTrim = (o.phone || '').trim();
    const emailTrim = (o.email || '').trim();
    const taxTrim = (o.taxId || '').trim();

    if (!g.latestPhone && phoneTrim) g.latestPhone = phoneTrim;
    if (!g.latestEmail && emailTrim) g.latestEmail = emailTrim;
    if (!g.latestTaxId && taxTrim) g.latestTaxId = taxTrim;

    if (!g.lastDate || (orderDate && orderDate >= g.lastDate)) {
      if (orderDate) g.lastDate = orderDate;
      g.latestName = displayName;
      if (phoneTrim) g.latestPhone = phoneTrim;
      if (emailTrim) g.latestEmail = emailTrim;
      if (taxTrim) g.latestTaxId = taxTrim;
    }
  }

  const allClients: ClientStat[] = Array.from(groups.entries()).map(([root, g]) => {
    const primaryNorm = normalizeClientName(g.latestName);
    const altNames: string[] = [];
    for (const [norm, info] of g.nameCounts.entries()) {
      if (norm !== primaryNorm) altNames.push(info.display);
    }
    return {
      id: `grp_${root}_${primaryNorm}`,
      name: g.latestName,
      altNames,
      phone: g.latestPhone,
      email: g.latestEmail,
      taxId: g.latestTaxId,
      ordersCount: g.ordersCount,
      boardsQty: g.boardsQty,
      boardsCost: g.boardsCost,
      cncCost: g.cncCost,
      totalCost: g.totalCost,
      invoiceCount: g.invoiceCount,
      lastDate: g.lastDate,
    };
  });

  // Strictly rank highest CNC amount first.
  allClients.sort((a, b) => {
    if (b.cncCost !== a.cncCost) return b.cncCost - a.cncCost;
    if (b.totalCost !== a.totalCost) return b.totalCost - a.totalCost;
    return b.ordersCount - a.ordersCount;
  });

  const sliced = allClients.slice(0, 10);

  const t10 = sliced.reduce(
    (acc, c) => {
      acc.orders += c.ordersCount;
      acc.boardsQty += c.boardsQty;
      acc.boardsCost += c.boardsCost;
      acc.cnc += c.cncCost;
      acc.total += c.totalCost;
      acc.invoices += c.invoiceCount;
      return acc;
    },
    { orders: 0, boardsQty: 0, boardsCost: 0, cnc: 0, total: 0, invoices: 0 }
  );

  return {
    year,
    updatedAtText: formatTimeNow(),
    sourceCount: n,
    sourceCncSum: yearCnc,
    top10: sliced,
    uniqueClientsCount: allClients.length,
    top10Totals: t10,
    yearTotals: {
      orders: yearOrders,
      boardsQty: yearBoardsQty,
      boardsCost: yearBoardsCost,
      cnc: yearCnc,
      total: yearTotal,
      invoices: yearInvoices,
    },
    maxCnc: sliced.length > 0 ? Math.max(0, sliced[0].cncCost) : 0,
  };
}

export const TopClientsView: React.FC<TopClientsViewProps> = ({
  currentYear,
  completedOrders,
  archivedOrdersCount,
  checkingCrossYear,
  crossYearChecked,
  onCheckCrossYear,
}) => {
  const [snapshot, setSnapshot] = useState<TopClientsSnapshot>(() =>
    buildTopClientsSnapshot(completedOrders, currentYear)
  );
  const completedOrdersRef = useRef(completedOrders);
  completedOrdersRef.current = completedOrders;
  const prevCrossYearCheckedRef = useRef(crossYearChecked);

  const currentOrdersCount = completedOrders.length;
  const currentCncSum = useMemo(
    () => completedOrders.reduce((s, o) => s + (Number(o.cncCost) || 0), 0),
    [completedOrders]
  );

  // Only refresh automatically when switching the selected year, when the
  // initial empty snapshot receives the year's orders, or right after a
  // manual cross-year check completes. Ongoing background updates wait for
  // the user to press "განახლება".
  useEffect(() => {
    const yearChanged = snapshot.year !== currentYear;
    const filledAfterEmpty =
      snapshot.year === currentYear && snapshot.sourceCount === 0 && currentOrdersCount > 0;
    const crossYearJustLoaded =
      crossYearChecked && !prevCrossYearCheckedRef.current;

    prevCrossYearCheckedRef.current = crossYearChecked;

    if (yearChanged || filledAfterEmpty || crossYearJustLoaded) {
      setSnapshot(buildTopClientsSnapshot(completedOrdersRef.current, currentYear));
    }
  }, [currentYear, currentOrdersCount, crossYearChecked, snapshot.year, snapshot.sourceCount]);

  const hasPendingChanges =
    snapshot.year === currentYear &&
    (currentOrdersCount !== snapshot.sourceCount ||
      Math.abs(currentCncSum - snapshot.sourceCncSum) > 0.005);

  const handleManualRefresh = () => {
    setSnapshot(buildTopClientsSnapshot(completedOrdersRef.current, currentYear));
  };

  const { top10, uniqueClientsCount, top10Totals, yearTotals, maxCnc } = snapshot;
  const top10CncSharePct = yearTotals.cnc > 0 ? (top10Totals.cnc / yearTotals.cnc) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* Manual Refresh & Cross-Year Bar (0 extra Firestore reads on refresh) */}
      <Card className="p-3 border border-border bg-muted flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="text-xs text-muted-foreground">
          <span>
            დათვლილია <strong className="text-foreground">{snapshot.year} წლის</strong>{' '}
            შესრულებული შეკვეთები CNC თანხით · განახლდა{' '}
            <span className="font-mono tabular-nums text-foreground">
              {snapshot.updatedAtText}
            </span>
          </span>
          {hasPendingChanges && (
            <span className="ml-2 font-medium" style={{ color: 'var(--status-warn)' }}>
              · არის ცვლილებები — დააჭირეთ განახლებას
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!crossYearChecked && (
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
          )}
          <Button
            type="button"
            variant={hasPendingChanges ? 'default' : 'outline'}
            size="sm"
            onClick={handleManualRefresh}
            className={`h-8 px-3 text-xs font-medium gap-1.5 ${hasPendingChanges ? '' : 'bg-card'}`}
          >
            <RefreshCw className="size-3.5" />
            <span>განახლება</span>
          </Button>
        </div>
      </Card>

      {archivedOrdersCount > 0 && (
        <div className="text-xs text-muted-foreground px-1">
          შენიშვნა: ამ წელში არქივირებულია {archivedOrdersCount} შეკვეთა (არქივში ინახება მხოლოდ
          თვეების ჯამი). ტოპ 10 ითვლება ბაზაში დარჩენილი შესრულებული შეკვეთებით.
        </div>
      )}

      {/* Yearly Top 10 Metrics Strip */}
      <Card className="border border-border py-0 overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              სულ დამკვეთი ({snapshot.year})
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-xl font-semibold tabular-nums text-foreground">
                {uniqueClientsCount}
              </span>
              {uniqueClientsCount > 10 && (
                <span className="text-[11px] text-muted-foreground">
                  ნაჩვენებია ტოპ 10
                </span>
              )}
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              ტოპ 10 — შეკვეთები
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-xl font-semibold tabular-nums text-foreground">
                {top10Totals.orders}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                / {yearTotals.orders} სულ
              </span>
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              ტოპ 10 — ფილების ჯამი
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span
                className="text-xl font-semibold tabular-nums"
                style={{ color: 'var(--status-info)' }}
              >
                {formatQty(top10Totals.boardsQty)}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                / {formatQty(yearTotals.boardsQty)} ც
              </span>
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-muted-foreground">
              ტოპ 10 — CNC ჯამი
            </div>
            <div className="flex items-baseline gap-2 mt-1 flex-wrap">
              <span
                className="text-xl font-semibold tabular-nums"
                style={{ color: 'var(--status-success)' }}
              >
                {formatGel(top10Totals.cnc)}
              </span>
              {yearTotals.cnc > 0 && (
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  ({top10CncSharePct.toFixed(1)}%)
                </span>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Top 10 Clients Table (strictly ranked by CNC amount) */}
      <Card className="overflow-hidden border border-border py-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted hover:bg-muted border-b border-border">
                <TableHead className="py-2.5 px-3 w-11 text-center text-xs font-medium text-muted-foreground">
                  #
                </TableHead>
                <TableHead className="py-2.5 px-3 text-xs font-medium text-foreground min-w-[220px]">
                  დამკვეთი
                </TableHead>
                <TableHead className="py-2.5 px-3 text-center text-xs font-medium text-muted-foreground">
                  შეკვეთები
                </TableHead>
                <TableHead className="py-2.5 px-3 text-center text-xs font-medium text-muted-foreground">
                  ფილები (ც)
                </TableHead>
                <TableHead className="py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                  ფილების თანხა
                </TableHead>
                <TableHead className="py-2.5 px-3 text-right text-xs font-medium text-foreground">
                  CNC ჯამი ↓
                </TableHead>
                <TableHead className="py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                  სულ თანხა
                </TableHead>
                <TableHead className="py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                  CNC წილი
                </TableHead>
                <TableHead className="py-2.5 px-3 text-center text-xs font-medium text-muted-foreground">
                  ინვოისი
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {top10.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={9}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    {snapshot.year} წელს შესრულებული შეკვეთები ჯერ არ არის
                  </TableCell>
                </TableRow>
              ) : (
                top10.map((client, idx) => {
                  const rank = idx + 1;
                  const sharePct =
                    yearTotals.cnc > 0 ? (client.cncCost / yearTotals.cnc) * 100 : 0;
                  const barPct =
                    maxCnc > 0 ? Math.max(4, Math.min(100, (client.cncCost / maxCnc) * 100)) : 0;
                  const isTopThree = rank <= 3;

                  return (
                    <TableRow
                      key={client.id}
                      className={`border-b border-border ${rank === 1 ? 'surface-primary-subtle' : ''}`}
                    >
                      <TableCell className="py-2.5 px-3 text-center text-xs font-bold tabular-nums">
                        {isTopThree ? (
                          <span className="inline-flex items-center justify-center gap-0.5 text-foreground">
                            {rank === 1 && (
                              <Award
                                className="size-3.5 shrink-0"
                                style={{ color: 'var(--status-warn)' }}
                              />
                            )}
                            {rank}
                          </span>
                        ) : (
                          <span className="text-muted-foreground font-medium">{rank}</span>
                        )}
                      </TableCell>

                      <TableCell className="py-2.5 px-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-foreground break-words">
                            {client.name}
                          </div>
                          {client.altNames.length > 0 && (
                            <div className="text-[11px] text-muted-foreground mt-0.5 break-words">
                              ასევე: {client.altNames.join(', ')}
                            </div>
                          )}
                          {(client.phone || client.email || client.taxId) && (
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                              {client.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="size-2.5 shrink-0" />
                                  {client.phone}
                                </span>
                              )}
                              {client.email && (
                                <span className="inline-flex items-center gap-1 break-all">
                                  <Mail className="size-2.5 shrink-0" />
                                  {client.email}
                                </span>
                              )}
                              {client.taxId && <span>ს/კ: {client.taxId}</span>}
                            </div>
                          )}
                          <div className="mt-1.5 h-1.5 w-full max-w-[220px] rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${barPct}%`,
                                backgroundColor: 'var(--status-success)',
                              }}
                            />
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-2.5 px-3 text-center text-sm font-medium tabular-nums">
                        {client.ordersCount}
                      </TableCell>

                      <TableCell
                        className="py-2.5 px-3 text-center text-sm font-semibold tabular-nums"
                        style={{ color: 'var(--status-info)' }}
                      >
                        {formatQty(client.boardsQty)}
                      </TableCell>

                      <TableCell className="py-2.5 px-3 text-right text-sm text-muted-foreground tabular-nums">
                        {formatGel(client.boardsCost)}
                      </TableCell>

                      <TableCell
                        className="py-2.5 px-3 text-right text-sm font-bold tabular-nums"
                        style={{ color: 'var(--status-success)' }}
                      >
                        {formatGel(client.cncCost)}
                      </TableCell>

                      <TableCell className="py-2.5 px-3 text-right text-sm font-medium text-foreground tabular-nums">
                        {formatGel(client.totalCost)}
                      </TableCell>

                      <TableCell className="py-2.5 px-3 text-right text-xs font-medium text-muted-foreground tabular-nums">
                        {sharePct.toFixed(1)}%
                      </TableCell>

                      <TableCell className="py-2.5 px-3 text-center text-xs tabular-nums text-muted-foreground">
                        {client.invoiceCount > 0 ? client.invoiceCount : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
            {top10.length > 0 && (
              <TableFooter className="bg-muted border-t border-border">
                <TableRow className="hover:bg-muted border-b border-border">
                  <TableCell colSpan={2} className="py-2.5 px-3 text-xs font-semibold text-foreground">
                    სულ (ტოპ {top10.length})
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-center text-xs font-semibold tabular-nums">
                    {top10Totals.orders}
                  </TableCell>
                  <TableCell
                    className="py-2.5 px-3 text-center text-xs font-bold tabular-nums"
                    style={{ color: 'var(--status-info)' }}
                  >
                    {formatQty(top10Totals.boardsQty)}
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right text-xs font-semibold tabular-nums">
                    {formatGel(top10Totals.boardsCost)}
                  </TableCell>
                  <TableCell
                    className="py-2.5 px-3 text-right text-xs font-bold tabular-nums"
                    style={{ color: 'var(--status-success)' }}
                  >
                    {formatGel(top10Totals.cnc)}
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right text-xs font-semibold text-foreground tabular-nums">
                    {formatGel(top10Totals.total)}
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-right text-xs font-semibold tabular-nums">
                    {top10CncSharePct.toFixed(1)}%
                  </TableCell>
                  <TableCell className="py-2.5 px-3 text-center text-xs font-semibold tabular-nums">
                    {top10Totals.invoices > 0 ? top10Totals.invoices : '—'}
                  </TableCell>
                </TableRow>
                {uniqueClientsCount > top10.length && (
                  <TableRow className="hover:bg-muted">
                    <TableCell colSpan={2} className="py-2 px-3 text-xs text-muted-foreground">
                      მთელი წელი ({uniqueClientsCount} დამკვეთი)
                    </TableCell>
                    <TableCell className="py-2 px-3 text-center text-xs text-muted-foreground tabular-nums">
                      {yearTotals.orders}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-center text-xs text-muted-foreground tabular-nums">
                      {formatQty(yearTotals.boardsQty)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right text-xs text-muted-foreground tabular-nums">
                      {formatGel(yearTotals.boardsCost)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right text-xs font-medium text-muted-foreground tabular-nums">
                      {formatGel(yearTotals.cnc)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right text-xs text-muted-foreground tabular-nums">
                      {formatGel(yearTotals.total)}
                    </TableCell>
                    <TableCell className="py-2 px-3 text-right text-xs text-muted-foreground tabular-nums">
                      100.0%
                    </TableCell>
                    <TableCell className="py-2 px-3 text-center text-xs text-muted-foreground tabular-nums">
                      {yearTotals.invoices > 0 ? yearTotals.invoices : '—'}
                    </TableCell>
                  </TableRow>
                )}
              </TableFooter>
            )}
          </Table>
        </div>
      </Card>
    </div>
  );
};
