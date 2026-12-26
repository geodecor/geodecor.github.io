import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveX,
  CheckCircle2,
  Copy,
  ExternalLink,
  EyeOff,
  FileSpreadsheet,
  Inbox,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { isOrderSpam, type OrderDoc, type OrderFilterKey } from '../types';
import { formatDateGeo, formatGel } from '../utils/format';
import {
  parseOrdersExcelFile,
  parseOrdersTsvText,
  partitionExcelOrderRows,
  type ParsedOrderRow,
} from '../utils/excelImport';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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

function normalizePhoneTargets(raw: string): {
  display: string;
  telHref: string;
  waHref: string;
  viberHref: string;
} {
  const trimmed = raw.trim();
  const hasLeadingPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');

  if (!hasLeadingPlus) {
    if (digits.length === 10 && digits.startsWith('0')) {
      digits = `995${digits.slice(1)}`;
    } else if (digits.length === 9 && (digits.startsWith('5') || digits.startsWith('32'))) {
      digits = `995${digits}`;
    }
  }

  const e164 = digits ? `+${digits}` : trimmed;
  return {
    display: trimmed,
    telHref: `tel:${e164}`,
    waHref: `https://wa.me/${digits}`,
    viberHref: `viber://chat?number=${encodeURIComponent(e164)}`,
  };
}

interface HoverClickMenuProps {
  menuId: string;
  activeMenuId: string | null;
  onActiveMenuChange: React.Dispatch<React.SetStateAction<string | null>>;
  trigger: React.ReactNode;
  children: (closeMenu: () => void) => React.ReactNode;
}

const HoverClickContactMenu: React.FC<HoverClickMenuProps> = ({
  menuId,
  activeMenuId,
  onActiveMenuChange,
  trigger,
  children,
}) => {
  const open = activeMenuId === menuId;
  const hoveringRef = useRef(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  const handleTriggerEnter = () => {
    clearTimers();
    hoveringRef.current = true;
    if (open) return;
    const delay = activeMenuId && activeMenuId !== menuId ? 240 : 70;
    openTimerRef.current = window.setTimeout(() => {
      if (hoveringRef.current) {
        onActiveMenuChange(menuId);
      }
    }, delay);
  };

  const handleContentEnter = () => {
    clearTimers();
    hoveringRef.current = true;
  };

  const handleLeave = () => {
    hoveringRef.current = false;
    clearTimers();
    closeTimerRef.current = window.setTimeout(() => {
      if (!hoveringRef.current) {
        onActiveMenuChange((prev) => (prev === menuId ? null : prev));
      }
    }, 150);
  };

  const closeImmediately = () => {
    clearTimers();
    hoveringRef.current = false;
    onActiveMenuChange(null);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next && hoveringRef.current) return;
        if (!next) {
          clearTimers();
          if (activeMenuId === menuId) onActiveMenuChange(null);
        } else {
          onActiveMenuChange(menuId);
        }
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            onMouseEnter={handleTriggerEnter}
            onMouseLeave={handleLeave}
            onClick={() => {
              clearTimers();
              onActiveMenuChange(menuId);
            }}
            className="text-left cursor-pointer hover:underline hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
          />
        }
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={0}
        onMouseEnter={handleContentEnter}
        onMouseLeave={handleLeave}
        className="w-52 p-0 pt-1 bg-transparent shadow-none ring-0 border-0 gap-0"
      >
        <div className="rounded-lg bg-popover p-1.5 text-sm text-popover-foreground shadow-xl ring-1 ring-foreground/10 flex flex-col gap-0.5">
          {children(closeImmediately)}
        </div>
      </PopoverContent>
    </Popover>
  );
};

interface OrdersTabProps {
  currentYear: string;
  orders: OrderDoc[];
  allActiveOrders: OrderDoc[];
  filter: OrderFilterKey;
  onFilterChange: (filter: OrderFilterKey) => void;
  isAdmin: boolean;
  hasLocalStorageBackup: boolean;
  highlightedOrderNumber: number | null;
  onOpenNewOrder: () => void;
  onEditOrder: (order: OrderDoc) => void;
  onActivateDraft?: (order: OrderDoc) => void;
  onQuickToggleStatus: (order: OrderDoc, field: 'confirmed' | 'completed') => void;
  onDeleteOrder: (order: OrderDoc) => void;
  onBulkDeleteOrders: (orders: OrderDoc[]) => void;
  onRestoreFromSpam: (order: OrderDoc) => void;
  onClearSpam: (spamOrders: OrderDoc[]) => void;
  onImportLocalStorage: () => void;
  onImportExcelOrders: (rows: ParsedOrderRow[], mode: 'add' | 'prepend' | 'replace') => Promise<void>;
  onRollbackImportedOrders?: (targetIds: string[]) => Promise<void>;
  onToast: (text: string, type?: 'info' | 'success' | 'warning') => void;
  seedingBusy: boolean;
  hasMoreOrders?: boolean;
  ordersPageLimit?: number;
  onLoadMoreOrders?: () => void;
}

export const OrdersTab: React.FC<OrdersTabProps> = ({
  currentYear,
  orders,
  allActiveOrders,
  filter,
  onFilterChange,
  isAdmin,
  hasLocalStorageBackup,
  highlightedOrderNumber,
  onOpenNewOrder,
  onEditOrder,
  onActivateDraft,
  onQuickToggleStatus,
  onDeleteOrder,
  onBulkDeleteOrders,
  onRestoreFromSpam,
  onClearSpam,
  onImportLocalStorage,
  onImportExcelOrders,
  onRollbackImportedOrders,
  onToast,
  seedingBusy,
  hasMoreOrders = false,
  ordersPageLimit = 300,
  onLoadMoreOrders,
}) => {
  const [search, setSearch] = useState('');
  const [orderToDelete, setOrderToDelete] = useState<OrderDoc | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmClearSpam, setConfirmClearSpam] = useState(false);
  const [activeContactMenu, setActiveContactMenu] = useState<string | null>(null);

  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelRows, setExcelRows] = useState<ParsedOrderRow[]>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelPasteText, setExcelPasteText] = useState('');
  const [excelPasteError, setExcelPasteError] = useState('');
  const [excelParsing, setExcelParsing] = useState(false);
  const [excelMode, setExcelMode] = useState<'add' | 'prepend' | 'replace'>('add');
  const [confirmRollback, setConfirmRollback] = useState<{
    ids: string[];
    label: string;
    detail: string;
    remainingCount: number;
  } | null>(null);
  const [expandedBatchKey, setExpandedBatchKey] = useState<string | null>(null);
  const [manualRollbackOpen, setManualRollbackOpen] = useState(false);
  const [rollbackFromNum, setRollbackFromNum] = useState('');
  const [rollbackToNum, setRollbackToNum] = useState('');
  const [rollbackBeforeDate, setRollbackBeforeDate] = useState('');
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const allActiveOrdersRef = useRef(allActiveOrders);
  allActiveOrdersRef.current = allActiveOrders;

  const selectSmartExcelMode = (parsed: ParsedOrderRow[]) => {
    const parsedDates = parsed
      .map((r) => r.createdDate)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const existingDates = allActiveOrdersRef.current
      .filter((o) => o.year === currentYear && /^\d{4}-\d{2}-\d{2}$/.test(o.createdDate))
      .map((o) => o.createdDate)
      .sort();
    if (
      parsedDates.length > 0 &&
      existingDates.length > 0 &&
      parsedDates[0] < existingDates[0]
    ) {
      setExcelMode('prepend');
    } else {
      setExcelMode('add');
    }
  };

  const parsePastedText = (rawText: string, showToastOnFail: boolean) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setExcelPasteError('');
      if (showToastOnFail) {
        onToast('ჯერ ჩასვით Excel-იდან ან Sheets-იდან კოპირებული ცხრილი', 'info');
      }
      return;
    }
    const parsed = parseOrdersTsvText(trimmed, currentYear);
    if (parsed.length === 0) {
      setExcelRows([]);
      setExcelFileName('');
      const msg = 'ჩასმულ ტექსტში შეკვეთების სტრიქონები ვერ ამოიცნო — დააკოპირეთ უშუალოდ Excel/Sheets ცხრილიდან';
      setExcelPasteError(msg);
      if (showToastOnFail) {
        onToast('ჩასმულ ტექსტში შეკვეთების სტრიქონები ვერ ამოიცნო', 'warning');
      }
      return;
    }
    setExcelPasteError('');
    setExcelFileName('ჩასმული ცხრილი (Ctrl+V)');
    setExcelRows(parsed);
    selectSmartExcelMode(parsed);
  };

  useEffect(() => {
    if (!excelModalOpen) return;
    if (!excelPasteText.trim()) {
      setExcelPasteError('');
      return;
    }
    const timer = window.setTimeout(() => {
      parsePastedText(excelPasteText, false);
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excelPasteText, currentYear, excelModalOpen]);

  const handleExcelFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setExcelParsing(true);
    setExcelFileName(file.name);
    setExcelPasteText('');
    setExcelPasteError('');
    try {
      const parsed = await parseOrdersExcelFile(file, currentYear);
      if (parsed.length === 0) {
        setExcelRows([]);
        onToast(
          'ფაილში შეკვეთების სვეტები ვერ მოიძებნა (საჭიროა „სახელი გვარი“, „ფილა“, „სულ ჯამი“)',
          'warning'
        );
      } else {
        setExcelRows(parsed);
        selectSmartExcelMode(parsed);
      }
    } catch (err) {
      console.error('Orders Excel parse failed:', err);
      setExcelRows([]);
      onToast('Excel ფაილის წაკითხვა ვერ მოხერხდა', 'warning');
    } finally {
      setExcelParsing(false);
    }
  };

  const handleParsePastedOrders = () => {
    parsePastedText(excelPasteText, true);
  };

  const excelDedup = useMemo(
    () => partitionExcelOrderRows(excelRows, allActiveOrders, currentYear),
    [excelRows, allActiveOrders, currentYear]
  );

  const excelSummary = useMemo(() => {
    const GEO_MONTHS = [
      'იანვარი',
      'თებერვალი',
      'მარტი',
      'აპრილი',
      'მაისი',
      'ივნისი',
      'ივლისი',
      'აგვისტო',
      'სექტემბერი',
      'ოქტომბერი',
      'ნოემბერი',
      'დეკემბერი',
    ];
    const rowsToCount = excelMode === 'replace' ? excelRows : excelDedup.newRows;
    const monthCounts = new Map<string, number>();
    let totalCnc = 0;
    let invoiceCount = 0;
    let completedCount = 0;

    for (const r of rowsToCount) {
      const m = r.createdDate.match(/^\d{4}-(\d{2})-/);
      const label = m ? GEO_MONTHS[Math.max(0, Math.min(11, Number(m[1]) - 1))] : r.year;
      monthCounts.set(label, (monthCounts.get(label) || 0) + 1);
      totalCnc += Number(r.cncCost) || 0;
      if (r.needsInvoice) invoiceCount += 1;
      if (r.completed) completedCount += 1;
    }

    return {
      monthText: Array.from(monthCounts.entries())
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · '),
      totalCnc: Number(totalCnc.toFixed(2)),
      invoiceCount,
      completedCount,
    };
  }, [excelMode, excelRows, excelDedup.newRows]);

  const importRollbackInfo = useMemo(() => {
    const yearActive = allActiveOrders.filter((o) => o.year === currentYear && !o.deletedAt);
    const isExcelId = (id: string) =>
      typeof id === 'string' && (id.startsWith('ord_xls') || id.includes('_ord_xls_'));
    const imported = yearActive
      .filter((o) => isExcelId(o.id))
      .map((o) => ({
        order: o,
        ms: o.createdAt?.toMillis?.() ?? 0,
      }))
      .sort((a, b) => b.ms - a.ms);

    const batches: Array<{
      key: string;
      orders: OrderDoc[];
      createdMs: number;
      minNum: number;
      maxNum: number;
      minDate: string;
      maxDate: string;
      totalCnc: number;
    }> = [];

    const GROUP_WINDOW_MS = 10 * 60 * 1000;
    for (const entry of imported) {
      const last = batches[batches.length - 1];
      if (last && entry.ms > 0 && last.createdMs > 0 && Math.abs(last.createdMs - entry.ms) <= GROUP_WINDOW_MS) {
        last.orders.push(entry.order);
      } else {
        batches.push({
          key: `${entry.order.id}-${entry.ms}`,
          orders: [entry.order],
          createdMs: entry.ms,
          minNum: 0,
          maxNum: 0,
          minDate: '',
          maxDate: '',
          totalCnc: 0,
        });
      }
    }

    for (const b of batches) {
      b.orders.sort((a, z) => (Number(a.orderNumber) || 0) - (Number(z.orderNumber) || 0));
      const nums = b.orders
        .map((o) => Number(o.orderNumber))
        .filter((n) => Number.isFinite(n) && n >= 1)
        .sort((a, z) => a - z);
      const dates = b.orders
        .map((o) => o.createdDate)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      b.minNum = nums[0] ?? 0;
      b.maxNum = nums[nums.length - 1] ?? 0;
      b.minDate = dates[0] ?? '';
      b.maxDate = dates[dates.length - 1] ?? '';
      b.totalCnc = Number(b.orders.reduce((s, o) => s + (Number(o.cncCost) || 0), 0).toFixed(2));
    }

    const nums = yearActive
      .map((o) => Number(o.orderNumber))
      .filter((n) => Number.isFinite(n) && n >= 1)
      .sort((a, z) => a - z);
    const hasNumberGap =
      yearActive.length > 0 &&
      (nums.length !== yearActive.length || nums[0] !== 1 || nums[nums.length - 1] !== yearActive.length);

    return {
      batches: batches.slice(0, 5),
      yearActive,
      yearActiveCount: yearActive.length,
      hasNumberGap,
    };
  }, [allActiveOrders, currentYear]);

  const manualRollbackMatch = useMemo(() => {
    const fromVal = rollbackFromNum.trim() ? Number(rollbackFromNum.trim()) : null;
    const toVal = rollbackToNum.trim() ? Number(rollbackToNum.trim()) : null;
    const cutoff = /^\d{4}-\d{2}-\d{2}$/.test(rollbackBeforeDate.trim())
      ? rollbackBeforeDate.trim()
      : '';
    const hasFilter =
      (fromVal !== null && Number.isFinite(fromVal)) ||
      (toVal !== null && Number.isFinite(toVal)) ||
      cutoff !== '';
    if (!hasFilter) {
      return { hasFilter: false, orders: [] as OrderDoc[], minNum: 0, maxNum: 0, minDate: '', maxDate: '', totalCnc: 0 };
    }
    const matched = importRollbackInfo.yearActive
      .filter((o) => {
        const num = Number(o.orderNumber);
        if (fromVal !== null && Number.isFinite(fromVal) && (!Number.isFinite(num) || num < fromVal)) {
          return false;
        }
        if (toVal !== null && Number.isFinite(toVal) && (!Number.isFinite(num) || num > toVal)) {
          return false;
        }
        if (cutoff && (!/^\d{4}-\d{2}-\d{2}$/.test(o.createdDate) || o.createdDate >= cutoff)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (Number(a.orderNumber) || 0) - (Number(b.orderNumber) || 0));

    const nums = matched
      .map((o) => Number(o.orderNumber))
      .filter((n) => Number.isFinite(n) && n >= 1)
      .sort((a, z) => a - z);
    const dates = matched
      .map((o) => o.createdDate)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const totalCnc = Number(matched.reduce((s, o) => s + (Number(o.cncCost) || 0), 0).toFixed(2));
    return {
      hasFilter: true,
      orders: matched,
      minNum: nums[0] ?? 0,
      maxNum: nums[nums.length - 1] ?? 0,
      minDate: dates[0] ?? '',
      maxDate: dates[dates.length - 1] ?? '',
      totalCnc,
    };
  }, [importRollbackInfo.yearActive, rollbackFromNum, rollbackToNum, rollbackBeforeDate]);

  const handleConfirmExcelImport = async () => {
    if (excelRows.length === 0 || seedingBusy) return;
    if ((excelMode === 'add' || excelMode === 'prepend') && excelDedup.newRows.length === 0) {
      onToast('მონაცემებში ყველა შეკვეთა უკვე ბაზაშია', 'info');
      return;
    }
    try {
      await onImportExcelOrders(excelRows, excelMode);
      setExcelModalOpen(false);
      setExcelRows([]);
      setExcelFileName('');
      setExcelPasteText('');
      setExcelPasteError('');
    } catch (err) {
      console.error('Orders Excel import failed:', err);
      onToast('შეკვეთების იმპორტი ვერ მოხერხდა', 'warning');
    }
  };

  const { counts, spamOrders } = useMemo(() => {
    let activeAll = 0;
    let unconfirmed = 0;
    let awaitingCut = 0;
    let completed = 0;
    const spamList: OrderDoc[] = [];
    for (const o of orders) {
      if (isOrderSpam(o)) {
        spamList.push(o);
        continue;
      }
      activeAll += 1;
      if (!o.confirmed) unconfirmed += 1;
      if (o.confirmed && !o.completed) awaitingCut += 1;
      if (o.completed) completed += 1;
    }
    return {
      counts: { activeAll, unconfirmed, awaitingCut, completed, spam: spamList.length },
      spamOrders: spamList,
    };
  }, [orders]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return orders.filter((o) => {
      const spam = isOrderSpam(o);
      if (filter === 'spam') {
        if (!spam) return false;
      } else {
        if (spam) return false;
        if (filter === 'unconfirmed' && o.confirmed) return false;
        if (filter === 'awaiting_cut' && !(o.confirmed && !o.completed)) return false;
        if (filter === 'completed' && !o.completed) return false;
      }

      if (q) {
        const boardsText = (o.items || []).map((i) => i.name).join(' ').toLowerCase();
        const match =
          String(o.orderNumber).includes(q) ||
          o.clientName.toLowerCase().includes(q) ||
          o.phone.toLowerCase().includes(q) ||
          o.email.toLowerCase().includes(q) ||
          (o.taxId || '').toLowerCase().includes(q) ||
          o.note.toLowerCase().includes(q) ||
          boardsText.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [orders, filter, search]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [currentYear, filter]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(orders.map((o) => o.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [orders]);

  const selectedVisibleOrders = useMemo(
    () => filtered.filter((o) => selectedIds.has(o.id)),
    [filtered, selectedIds]
  );
  const allVisibleSelected =
    filtered.length > 0 && selectedVisibleOrders.length === filtered.length;
  const someVisibleSelected =
    selectedVisibleOrders.length > 0 && !allVisibleSelected;

  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        for (const o of filtered) next.add(o.id);
      } else {
        for (const o of filtered) next.delete(o.id);
      }
      return next;
    });
  };

  const toggleSelectOrder = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  return (
    <section className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">შეკვეთები</h1>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {currentYear} წელი · სულ {counts.activeAll}
            {counts.spam > 0 ? ` · სპამი ${counts.spam}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && hasLocalStorageBackup && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={seedingBusy}
              onClick={onImportLocalStorage}
              className="h-9 px-3.5 text-xs font-medium gap-1.5"
            >
              <Upload className="size-3.5" />
              <span>ძველი ბაზიდან გადმოტანა</span>
            </Button>
          )}
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExcelRows([]);
                setExcelFileName('');
                setExcelMode(allActiveOrders.length > 0 ? 'add' : 'replace');
                setExcelModalOpen(true);
              }}
              className="h-9 px-3.5 text-sm font-medium gap-1.5"
            >
              <FileSpreadsheet className="size-4" />
              <span>Excel-დან იმპორტი</span>
            </Button>
          )}
          <Button
            type="button"
            onClick={onOpenNewOrder}
            className="h-9 px-4 text-sm font-medium gap-1.5"
          >
            <Plus className="size-4" />
            <span>ახალი შეკვეთა</span>
          </Button>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-muted border border-border">
          {(
            [
              { key: 'all', label: 'ყველა', count: counts.activeAll },
              { key: 'unconfirmed', label: 'დაუდასტურებელი', count: counts.unconfirmed },
              { key: 'awaiting_cut', label: 'ელოდება დაჭრას', count: counts.awaitingCut },
              { key: 'completed', label: 'შესრულებული', count: counts.completed },
              { key: 'spam', label: 'სპამი', count: counts.spam },
            ] as { key: OrderFilterKey; label: string; count: number }[]
          ).map((item) => {
            const active = filter === item.key;
            const isSpamTab = item.key === 'spam';
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onFilterChange(item.key)}
                className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-card text-foreground shadow-xs border border-border font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {isSpamTab && <ArchiveX className="size-3.5 opacity-80" />}
                <span>{item.label}</span>
                <span
                  className={`text-[11px] tabular-nums ${
                    active ? 'text-primary font-semibold' : 'opacity-70'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ძიება სახელით, ნომრით, ფილით, ს/კ..."
            className="h-9 pl-8.5 pr-3 text-sm bg-card"
          />
        </div>
      </div>

      {/* Spam Info Banner */}
      {filter === 'spam' && (
        <Card className="p-3.5 border border-border bg-muted flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5">
            <ArchiveX className="size-4 text-muted-foreground shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-xs text-muted-foreground">
              სპამში ავტომატურად გადადის შეკვეთები, რომლებიც არც დადასტურებულა და არც
              შესრულებულა და ბოლო 3 კვირის განმავლობაში განახლება არ მომხდარა. 3 თვის
              გასვლის შემდეგ განუახლებელი შეკვეთები ავტომატურად გადავა ნაგავში, სადაც კიდევ
              30 დღე შეინახება (ჯამში 4 თვე), შემდეგ კი სამუდამოდ წაიშლება.
            </p>
          </div>
          {isAdmin && spamOrders.length > 0 && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setConfirmClearSpam(true)}
              className="h-8 px-3 text-xs font-medium gap-1.5 shrink-0"
            >
              <Trash2 className="size-3.5" />
              <span>სპამის გასუფთავება ({spamOrders.length})</span>
            </Button>
          )}
        </Card>
      )}

      {/* Bulk Selection Bar */}
      {selectedVisibleOrders.length > 0 && (
        <Card className="p-3 border surface-destructive-soft flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs font-medium text-foreground tabular-nums">
            მონიშნულია <strong>{selectedVisibleOrders.length}</strong> შეკვეთა
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedIds(new Set())}
              className="h-8 px-3 text-xs"
            >
              მონიშვნის მოხსნა
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setConfirmBulkDelete(true)}
              className="h-8 px-3 text-xs font-medium gap-1.5"
            >
              <Trash2 className="size-3.5" />
              <span>წაშლა ({selectedVisibleOrders.length})</span>
            </Button>
          </div>
        </Card>
      )}

      {/* Orders Table */}
      {filtered.length > 0 ? (
        <Card className="overflow-hidden border border-border py-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted hover:bg-muted border-b border-border">
                  <TableHead className="w-[40px] py-2.5 pl-3 pr-1">
                    <div className="flex items-center justify-center">
                      <Checkbox
                        checked={allVisibleSelected}
                        indeterminate={someVisibleSelected}
                        onCheckedChange={(checked) => toggleSelectAllVisible(Boolean(checked))}
                        aria-label="ყველა ხილული შეკვეთის მონიშვნა"
                      />
                    </div>
                  </TableHead>
                  <TableHead className="w-[56px] py-2.5 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                    #
                  </TableHead>
                  <TableHead className="py-2.5 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                    დამკვეთი
                  </TableHead>
                  <TableHead className="py-2.5 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                    ფილა და რაოდენობა
                  </TableHead>
                  <TableHead className="py-2.5 px-3 text-right text-xs font-medium text-muted-foreground whitespace-nowrap">
                    თანხა (₾)
                  </TableHead>
                  <TableHead className="py-2.5 px-3 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                    ინვოისი
                  </TableHead>
                  <TableHead className="w-[104px] py-2.5 px-3 text-center text-xs font-medium text-muted-foreground whitespace-nowrap">
                    დადასტურება
                  </TableHead>
                  <TableHead className="w-[104px] py-2.5 px-3 text-center text-xs font-medium text-muted-foreground whitespace-nowrap">
                    შესრულება
                  </TableHead>
                  <TableHead className="min-w-[130px] py-2.5 px-3 text-xs font-medium text-muted-foreground whitespace-nowrap">
                    შენიშვნა
                  </TableHead>
                  <TableHead className="w-[46px] py-2.5 px-2 text-right text-xs font-medium text-muted-foreground">
                    <span className="sr-only">მოქმედება</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((order) => {
                  const isHighlighted = highlightedOrderNumber === order.orderNumber;
                  const isSelected = selectedIds.has(order.id);

                  return (
                    <TableRow
                      key={order.id}
                      id={`order-row-${order.orderNumber}`}
                      className={`border-b border-border transition-colors hover:bg-muted ${
                        isSelected ? 'surface-primary-subtle' : ''
                      } ${isHighlighted ? 'highlight-row' : ''}`}
                    >
                      {/* Row Selection Checkbox */}
                      <TableCell className="py-2.5 pl-3 pr-1 align-top">
                        <div className="flex items-center justify-center pt-0.5">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) =>
                              toggleSelectOrder(order.id, Boolean(checked))
                            }
                            aria-label={`შეკვეთა #${order.orderNumber} მონიშვნა`}
                          />
                        </div>
                      </TableCell>

                      {/* Order Number */}
                      <TableCell className="py-2.5 px-3 align-top text-xs font-semibold text-muted-foreground tabular-nums whitespace-nowrap">
                        {order.isAdminDraft ? (
                          isAdmin && onActivateDraft ? (
                            <button
                              type="button"
                              onClick={() => onActivateDraft(order)}
                              title="დააჭირეთ შეკვეთის გასააქტიურებლად — გამოჩნდება ოპერატორთან და ბუღალტერთან"
                              className="group/activate inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:border-emerald-500/50 hover:bg-emerald-500/15 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                            >
                              <EyeOff className="size-3 shrink-0 group-hover/activate:hidden" />
                              <CheckCircle2 className="size-3 shrink-0 hidden group-hover/activate:inline" />
                              <span>მალული</span>
                            </button>
                          ) : (
                            <span
                              title="მხოლოდ ადმინთან ჩანს — გააქტიურებამდე ოპერატორი და ბუღალტერი ვერ ხედავენ"
                              className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                            >
                              <EyeOff className="size-3 shrink-0" />
                              <span>მალული</span>
                            </span>
                          )
                        ) : (
                          <>#{order.orderNumber}</>
                        )}
                      </TableCell>

                      {/* Client: Name -> Phone -> Email on next line */}
                      <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                        <div className="text-[13px] font-semibold text-foreground leading-snug">
                          {order.clientName}
                        </div>
                        {order.isAdminDraft && (
                          <div className="mt-0.5 text-[10.5px] font-medium text-amber-600 dark:text-amber-400">
                            მხოლოდ ადმინი · არააქტიური
                          </div>
                        )}
                        {order.phone && (() => {
                          const phoneLinks = normalizePhoneTargets(order.phone);
                          return (
                            <div className="mt-0.5">
                              <HoverClickContactMenu
                                menuId={`phone-${order.id}`}
                                activeMenuId={activeContactMenu}
                                onActiveMenuChange={setActiveContactMenu}
                                trigger={
                                  <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums">
                                    <Phone className="size-3 shrink-0 opacity-75" />
                                    <span>{order.phone}</span>
                                  </span>
                                }
                              >
                                {(closeMenu) => (
                                  <>
                                    <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground border-b border-border mb-1 truncate tabular-nums">
                                      {phoneLinks.display}
                                    </div>
                                    <a
                                      href={phoneLinks.telHref}
                                      onClick={closeMenu}
                                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
                                    >
                                      <PhoneCall
                                        className="size-3.5 shrink-0"
                                        style={{ color: 'var(--status-info)' }}
                                      />
                                      <span>დარეკვა</span>
                                    </a>
                                    <a
                                      href={phoneLinks.waHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={closeMenu}
                                      className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
                                    >
                                      <span className="flex items-center gap-2">
                                        <MessageCircle
                                          className="size-3.5 shrink-0"
                                          style={{ color: 'var(--status-success)' }}
                                        />
                                        <span>WhatsApp</span>
                                      </span>
                                      <ExternalLink className="size-3 text-muted-foreground" />
                                    </a>
                                    <a
                                      href={phoneLinks.viberHref}
                                      onClick={closeMenu}
                                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
                                    >
                                      <Send className="size-3.5 shrink-0 text-violet-500" />
                                      <span>Viber</span>
                                    </a>
                                  </>
                                )}
                              </HoverClickContactMenu>
                            </div>
                          );
                        })()}
                        {order.email && (() => {
                          const cleanEmail = order.email.trim();
                          const subject = encodeURIComponent(
                            `GEODECOR CNC · შეკვეთა #${order.orderNumber}`
                          );
                          const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanEmail)}&su=${subject}`;
                          const mailtoUrl = `mailto:${cleanEmail}?subject=${subject}`;
                          return (
                            <div className="mt-0.5">
                              <HoverClickContactMenu
                                menuId={`email-${order.id}`}
                                activeMenuId={activeContactMenu}
                                onActiveMenuChange={setActiveContactMenu}
                                trigger={
                                  <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground/85 whitespace-nowrap">
                                    <Mail className="size-3 shrink-0 opacity-75" />
                                    <span>{order.email}</span>
                                  </span>
                                }
                              >
                                {(closeMenu) => (
                                  <>
                                    <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground border-b border-border mb-1 truncate">
                                      {cleanEmail}
                                    </div>
                                    <a
                                      href={gmailUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={closeMenu}
                                      className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
                                    >
                                      <span className="flex items-center gap-2">
                                        <Mail
                                          className="size-3.5 shrink-0"
                                          style={{ color: 'var(--status-danger)' }}
                                        />
                                        <span>Gmail-ში მიწერა</span>
                                      </span>
                                      <ExternalLink className="size-3 text-muted-foreground" />
                                    </a>
                                    <a
                                      href={mailtoUrl}
                                      onClick={closeMenu}
                                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
                                    >
                                      <Send
                                        className="size-3.5 shrink-0"
                                        style={{ color: 'var(--status-info)' }}
                                      />
                                      <span>ფოსტით მიწერა</span>
                                    </a>
                                  </>
                                )}
                              </HoverClickContactMenu>
                            </div>
                          );
                        })()}
                      </TableCell>

                      {/* Boards + Quantities */}
                      <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                        <div className="space-y-0.5">
                          {(order.items || []).map((item, idx) => (
                            <div
                              key={idx}
                              className="flex items-baseline justify-between gap-3 text-[13px] leading-snug"
                            >
                              <span className="text-foreground">{item.name}</span>
                              <span
                                className="text-xs font-semibold tabular-nums shrink-0"
                                style={{ color: 'var(--status-info)' }}
                              >
                                × {item.qty}
                              </span>
                            </div>
                          ))}
                        </div>
                      </TableCell>

                      {/* Amount: CNC on top, Total below, Received Date at bottom */}
                      <TableCell className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                        <div className="text-[13px] leading-[18px] font-semibold text-foreground tabular-nums">
                          CNC: {formatGel(order.cncCost)}
                        </div>
                        <div
                          className="text-xs leading-4 font-medium mt-0.5 tabular-nums"
                          style={{ color: 'var(--status-success)' }}
                        >
                          სულ: {formatGel(order.totalCost)}
                        </div>
                        <div
                          title="შეკვეთის მიღების თარიღი"
                          className="text-[11px] leading-4 text-muted-foreground tabular-nums mt-0.5"
                        >
                          {order.createdDate ? formatDateGeo(order.createdDate) : '—'}
                        </div>
                      </TableCell>

                      {/* Invoice & Tax ID */}
                      <TableCell className="py-2.5 px-3 align-top whitespace-nowrap">
                        {order.needsInvoice ? (
                          <div className="space-y-0.5">
                            <div
                              className="text-xs font-semibold leading-tight"
                              style={{ color: 'var(--status-info)' }}
                            >
                              საჭიროა
                            </div>
                            {order.taxId?.trim() ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const cleanTax = order.taxId?.trim() || '';
                                  if (!cleanTax) return;
                                  void navigator.clipboard
                                    ?.writeText(cleanTax)
                                    .then(() => {
                                      onToast('საიდენტიფიკაციო კოდი დაკოპირდა', 'success');
                                    })
                                    .catch(() => {});
                                }}
                                title="კოდის დაკოპირება"
                                className="group inline-flex items-center gap-1 text-[11.5px] font-medium text-foreground/90 hover:text-primary tabular-nums cursor-pointer text-left transition-colors whitespace-nowrap"
                              >
                                <span>ს/კ: {order.taxId.trim()}</span>
                                <Copy className="size-3 opacity-45 group-hover:opacity-100 shrink-0" />
                              </button>
                            ) : (
                              <div className="text-[11px] text-muted-foreground">
                                ს/კ არ წერია
                              </div>
                            )}
                          </div>
                        ) : order.taxId?.trim() ? (
                          <div className="space-y-0.5">
                            <div className="text-xs text-muted-foreground">არ სჭირდება</div>
                            <button
                              type="button"
                              onClick={() => {
                                const cleanTax = order.taxId?.trim() || '';
                                if (!cleanTax) return;
                                void navigator.clipboard
                                  ?.writeText(cleanTax)
                                  .then(() => {
                                    onToast('საიდენტიფიკაციო კოდი დაკოპირდა', 'success');
                                  })
                                  .catch(() => {});
                              }}
                              title="კოდის დაკოპირება"
                              className="group inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-primary tabular-nums cursor-pointer text-left transition-colors whitespace-nowrap"
                            >
                              <span>ს/კ: {order.taxId.trim()}</span>
                              <Copy className="size-3 opacity-45 group-hover:opacity-100 shrink-0" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>

                      {/* Confirmed Switch + Date */}
                      <TableCell className="py-2.5 px-3 align-top text-center whitespace-nowrap">
                        <div className="flex flex-col items-center justify-end min-h-[54px] gap-1.5">
                          <Switch
                            checked={order.confirmed}
                            onCheckedChange={() => onQuickToggleStatus(order, 'confirmed')}
                            aria-label={`შეკვეთა #${order.orderNumber} დადასტურება`}
                            className="data-checked:bg-[var(--status-warn)]"
                          />
                          <span className="text-[11px] leading-4 text-muted-foreground tabular-nums">
                            {order.confirmedDate ? formatDateGeo(order.confirmedDate) : '—'}
                          </span>
                        </div>
                      </TableCell>

                      {/* Completed Switch + Date */}
                      <TableCell className="py-2.5 px-3 align-top text-center whitespace-nowrap">
                        <div className="flex flex-col items-center justify-end min-h-[54px] gap-1.5">
                          <Switch
                            checked={order.completed}
                            onCheckedChange={() => onQuickToggleStatus(order, 'completed')}
                            aria-label={`შეკვეთა #${order.orderNumber} შესრულება`}
                            className="data-checked:bg-[var(--status-success)]"
                          />
                          <span className="text-[11px] leading-4 text-muted-foreground tabular-nums">
                            {order.completedDate ? formatDateGeo(order.completedDate) : '—'}
                          </span>
                        </div>
                      </TableCell>

                      {/* Note */}
                      <TableCell className="py-2.5 px-3 align-top whitespace-normal max-w-[190px]">
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-snug">
                          {order.note || '—'}
                        </p>
                      </TableCell>

                      {/* Actions (...) Menu */}
                      <TableCell className="py-2.5 px-2 align-top text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8 text-muted-foreground hover:text-foreground"
                                aria-label="მოქმედებები"
                              />
                            }
                          >
                            <MoreHorizontal className="size-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            {isOrderSpam(order) && (
                              <>
                                <DropdownMenuItem
                                  onClick={() => onRestoreFromSpam(order)}
                                  className="cursor-pointer gap-2 text-xs font-medium"
                                >
                                  <RotateCcw className="size-3.5" />
                                  <span>სპამიდან დაბრუნება</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                              </>
                            )}
                            {isAdmin && order.isAdminDraft && onActivateDraft && (
                              <>
                                <DropdownMenuItem
                                  onClick={() => onActivateDraft(order)}
                                  className="cursor-pointer gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 focus:text-emerald-700 dark:focus:text-emerald-300"
                                >
                                  <CheckCircle2 className="size-3.5" />
                                  <span>გააქტიურება</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                              </>
                            )}
                            <DropdownMenuItem
                              onClick={() => onEditOrder(order)}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <Pencil className="size-3.5" />
                              <span>რედაქტირება</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setOrderToDelete(order)}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <Trash2 className="size-3.5" />
                              <span>წაშლა</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      ) : (
        <Card className="p-10 text-center border border-border">
          <div className="size-10 rounded-lg bg-muted text-muted-foreground flex items-center justify-center mx-auto mb-3">
            {filter === 'spam' ? <ArchiveX className="size-5" /> : <Inbox className="size-5" />}
          </div>
          <h3 className="text-sm font-semibold text-foreground">
            {filter === 'spam'
              ? 'სპამში შეკვეთები არ არის'
              : orders.length === 0
                ? `${currentYear} წელს შეკვეთები ჯერ არ არის`
                : 'ამ ფილტრით შეკვეთები არ მოიძებნა'}
          </h3>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
            {filter === 'spam'
              ? 'ყველა 3 კვირაზე ძველი განუახლებელი და დაუდასტურებელი შეკვეთა აქ გამოჩნდება.'
              : 'დააჭირეთ ღილაკს „ახალი შეკვეთა“ პირველი ჩანაწერის დასამატებლად, ან შეცვალეთ ძიების ფილტრი.'}
          </p>
          {filter !== 'spam' && (
            <div className="mt-4">
              <Button type="button" onClick={onOpenNewOrder} className="h-9 px-4 text-sm font-medium gap-1.5">
                <Plus className="size-4" />
                <span>ახალი შეკვეთა</span>
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* Progressive Orders Loader (saves Firestore reads when a year has >300 orders) */}
      {hasMoreOrders && onLoadMoreOrders && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 rounded-lg border border-border bg-muted px-4 py-2.5">
          <span className="text-xs text-muted-foreground tabular-nums">
            ლიმიტების დაზოგვის მიზნით ჩატვირთულია ბოლო <strong>{ordersPageLimit}</strong> შეკვეთა.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onLoadMoreOrders}
            className="h-8 px-3.5 text-xs font-medium bg-card shrink-0"
          >
            მეტის ჩატვირთვა (+300)
          </Button>
        </div>
      )}

      {/* Excel Orders File Import Dialog */}
      <Dialog
        open={excelModalOpen}
        onOpenChange={(next) => {
          if (!next) setExcelModalOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-[720px] max-h-[90vh] overflow-y-auto p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
            <DialogTitle className="text-base font-semibold">
              შეკვეთების იმპორტი Excel / ცხრილიდან
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              ატვირთეთ `.xlsx`, `.xls`, `.csv` ფაილი ან პირდაპირ ჩასვით Excel / Google Sheets-იდან კოპირებული რიგები.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-5 space-y-4">
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleExcelFileSelect(e)}
              className="hidden"
            />

            <div className="rounded-lg border border-dashed border-border bg-muted p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-9 rounded-lg surface-primary-soft flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-foreground truncate">
                    {excelFileName || 'ფაილი არ არის არჩეული'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {excelParsing
                      ? 'მიმდინარეობს ფაილის წაკითხვა...'
                      : excelRows.length > 0
                        ? excelMode !== 'replace'
                          ? `ამოცნობილია ${excelRows.length} შეკვეთა · ახალი: ${excelDedup.newRows.length}${
                              excelDedup.duplicateCount > 0
                                ? ` · უკვე ბაზაშია: ${excelDedup.duplicateCount}`
                                : ''
                            }`
                          : `ამოცნობილია ${excelRows.length} შეკვეთა`
                        : 'აირჩიეთ Excel ფაილი ან ქვემოთ ჩასვით კოპირებული ტექსტი'}
                  </div>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={excelParsing}
                onClick={() => excelInputRef.current?.click()}
                className="h-8 px-3.5 text-xs font-medium gap-1.5 shrink-0"
              >
                <Upload className="size-3.5" />
                <span>{excelFileName ? 'სხვა ფაილი' : 'ფაილის არჩევა'}</span>
              </Button>
            </div>

            <div className="rounded-lg border border-border bg-background p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="excel-paste-textarea"
                  className="text-xs font-medium text-foreground"
                >
                  კოპირებული ცხრილის ჩასმა (Ctrl+V)
                </label>
                <div className="flex items-center gap-1.5">
                  {(excelPasteText || excelRows.length > 0) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setExcelPasteText('');
                        setExcelPasteError('');
                        setExcelRows([]);
                        setExcelFileName('');
                      }}
                      className="h-7 px-2 text-[11px] text-muted-foreground"
                    >
                      გასუფთავება
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!excelPasteText.trim() || excelParsing}
                    onClick={handleParsePastedOrders}
                    className="h-7 px-3 text-[11px] font-medium"
                  >
                    წაკითხვა
                  </Button>
                </div>
              </div>
              <textarea
                id="excel-paste-textarea"
                value={excelPasteText}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setExcelPasteText(nextVal);
                  if (!nextVal.trim() && excelFileName === 'ჩასმული ცხრილი (Ctrl+V)') {
                    setExcelRows([]);
                    setExcelFileName('');
                  }
                }}
                rows={4}
                placeholder="ჩასვით Excel-იდან ან Google Sheets-იდან დაკოპირებული სტრიქონები (ავტომატურად წაიკითხება)..."
                className="w-full rounded-md border border-input bg-muted/40 px-2.5 py-2 text-[11px] font-mono text-foreground placeholder:text-muted-foreground placeholder:font-sans focus:outline-none focus:ring-1 focus:ring-ring resize-y"
              />
              {excelPasteError && (
                <p className="text-[11px] text-destructive">{excelPasteError}</p>
              )}
            </div>

            {excelRows.length > 0 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label
                    className={`rounded-lg border p-2.5 cursor-pointer text-xs transition-colors ${
                      excelMode === 'prepend'
                        ? 'border-primary surface-primary-subtle'
                        : 'border-border hover:bg-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="excel-orders-mode"
                      value="prepend"
                      checked={excelMode === 'prepend'}
                      onChange={() => setExcelMode('prepend')}
                      className="sr-only"
                    />
                    <span className="font-semibold text-foreground block">
                      ბოლოში დამატება (გადანომვრით)
                    </span>
                    <span className="text-[11px] text-muted-foreground mt-0.5 block leading-snug">
                      ძველი თვეები ჩაემატება ბოლოში თარიღით (#1–#{excelDedup.newRows.length}), არსებულები კი ზემოთ გადაინომრება.
                    </span>
                  </label>

                  <label
                    className={`rounded-lg border p-2.5 cursor-pointer text-xs transition-colors ${
                      excelMode === 'add'
                        ? 'border-primary surface-primary-subtle'
                        : 'border-border hover:bg-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="excel-orders-mode"
                      value="add"
                      checked={excelMode === 'add'}
                      onChange={() => setExcelMode('add')}
                      className="sr-only"
                    />
                    <span className="font-semibold text-foreground block">
                      თავში დამატება (ახალი)
                    </span>
                    <span className="text-[11px] text-muted-foreground mt-0.5 block leading-snug">
                      დუბლიკატები გამოტოვდება ({excelDedup.duplicateCount}), დაემატება ახლები ({excelDedup.newRows.length}) სიის თავში.
                    </span>
                  </label>

                  <label
                    className={`rounded-lg border p-2.5 cursor-pointer text-xs transition-colors ${
                      excelMode === 'replace'
                        ? 'border-primary surface-primary-subtle'
                        : 'border-border hover:bg-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="excel-orders-mode"
                      value="replace"
                      checked={excelMode === 'replace'}
                      onChange={() => setExcelMode('replace')}
                      className="sr-only"
                    />
                    <span className="font-semibold text-foreground block">
                      შესაბამისი წლის ჩანაცვლება
                    </span>
                    <span className="text-[11px] text-muted-foreground mt-0.5 block leading-snug">
                      წაიშლება შესაბამისი წლის ძველი შეკვეთები და ჩაიწერება ეს სია.
                    </span>
                  </label>
                </div>

                <div className="rounded-md border border-border bg-muted/50 px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px]">
                  <span className="text-foreground font-medium">
                    {excelSummary.monthText || 'თვეების მიხედვით: —'}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    CNC ჯამი: <strong className="text-foreground">{formatGel(excelSummary.totalCnc)}</strong>
                    {' · '}შესრულებული: {excelSummary.completedCount}
                    {excelSummary.invoiceCount > 0 ? ` · ინვოისი: ${excelSummary.invoiceCount}` : ''}
                  </span>
                </div>

                <div className="max-h-60 overflow-y-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted hover:bg-muted border-b border-border">
                        <TableHead className="py-2 px-3 text-xs">დამკვეთი</TableHead>
                        <TableHead className="py-2 px-3 text-xs">ფილა და რაოდენობა</TableHead>
                        <TableHead className="py-2 px-3 text-xs text-right">CNC / სულ</TableHead>
                        <TableHead className="py-2 px-3 text-xs text-right">თარიღი</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {excelRows.slice(0, 200).map((row, idx) => {
                        const isDuplicate =
                          excelMode !== 'replace' && excelDedup.duplicateIndexes.has(idx);
                        return (
                          <TableRow
                            key={`${row.clientName}-${idx}`}
                            className={`border-b border-border ${isDuplicate ? 'opacity-50' : ''}`}
                          >
                            <TableCell className="py-1.5 px-3 text-xs font-medium text-foreground">
                              <span>{row.clientName}</span>
                              {(row.completed || row.needsInvoice) && (
                                <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                                  {row.completed ? '✓' : ''}
                                  {row.completed && row.needsInvoice ? ' ' : ''}
                                  {row.needsInvoice ? 'ინვ' : ''}
                                </span>
                              )}
                              {isDuplicate && (
                                <span className="block text-[10px] font-normal text-muted-foreground">
                                  უკვე ბაზაშია (გამოტოვდება)
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="py-1.5 px-3 text-xs text-muted-foreground">
                              {row.items.map((it) => `${it.name}${it.qty > 0 ? ` × ${it.qty}` : ''}`).join(', ')}
                            </TableCell>
                            <TableCell className="py-1.5 px-3 text-xs text-right tabular-nums">
                              {formatGel(row.cncCost)} / {formatGel(row.totalCost)}
                            </TableCell>
                            <TableCell className="py-1.5 px-3 text-xs text-right text-muted-foreground tabular-nums">
                              {formatDateGeo(row.createdDate)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}

            {isAdmin &&
              onRollbackImportedOrders &&
              excelRows.length === 0 &&
              importRollbackInfo.yearActiveCount > 0 && (
                <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      იმპორტირებული ძველი შეკვეთების წაშლა და გადანომვრა ({currentYear})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={seedingBusy}
                        onClick={() => setManualRollbackOpen((prev) => !prev)}
                        className="h-7 px-2.5 text-[11px] font-medium bg-card"
                      >
                        {manualRollbackOpen ? 'ხელით არჩევის დამალვა' : 'ხელით არჩევა (# / თარიღით)'}
                      </Button>
                      {importRollbackInfo.hasNumberGap && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={seedingBusy}
                          onClick={() =>
                            setConfirmRollback({
                              ids: [],
                              label: 'მხოლოდ ნომრების გასწორება',
                              detail: `არსებული ${importRollbackInfo.yearActiveCount} შეკვეთა გადაინომრება #1–#${importRollbackInfo.yearActiveCount}-ზე (არაფერი წაიშლება).`,
                              remainingCount: importRollbackInfo.yearActiveCount,
                            })
                          }
                          className="h-7 px-2.5 text-[11px] font-medium bg-card"
                        >
                          ნომრების გასწორება (#1-დან)
                        </Button>
                      )}
                    </div>
                  </div>

                  {importRollbackInfo.batches.length > 0 && (
                    <div className="space-y-1.5">
                      {importRollbackInfo.batches.map((b) => {
                        const timeLabel = b.createdMs
                          ? new Date(b.createdMs).toLocaleString('ka-GE', {
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'ძველი იმპორტი';
                        const numLabel =
                          b.minNum > 0 ? `#${b.minNum}–#${b.maxNum}` : '';
                        const dateLabel =
                          b.minDate && b.maxDate
                            ? `${formatDateGeo(b.minDate)} – ${formatDateGeo(b.maxDate)}`
                            : '';
                        const remainingCount = Math.max(
                          0,
                          importRollbackInfo.yearActiveCount - b.orders.length
                        );
                        const isExpanded = expandedBatchKey === b.key;
                        return (
                          <div
                            key={b.key}
                            className="rounded-md border border-border bg-card px-2.5 py-2 space-y-1.5"
                          >
                            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                              <div className="min-w-0 text-[11px]">
                                <div className="font-semibold text-foreground tabular-nums">
                                  {b.orders.length} შეკვეთა
                                  {numLabel ? ` · ${numLabel}` : ''}
                                  {' · '}CNC: {formatGel(b.totalCnc)}
                                </div>
                                <div className="text-muted-foreground tabular-nums">
                                  {dateLabel ? `${dateLabel} · ` : ''}
                                  დაემატა: {timeLabel}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    setExpandedBatchKey((prev) => (prev === b.key ? null : b.key))
                                  }
                                  className="h-7 px-2 text-[11px] font-medium"
                                >
                                  {isExpanded ? 'დამალვა' : 'სიის ნახვა'}
                                </Button>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  disabled={seedingBusy}
                                  onClick={() =>
                                    setConfirmRollback({
                                      ids: b.orders.map((o) => o.id),
                                      label: `${b.orders.length} შეკვეთის წაშლა და გადანომვრა`,
                                      detail: `სამუდამოდ წაიშლება ${b.orders.length} იმპორტირებული შეკვეთა (${numLabel || dateLabel}), ხოლო დარჩენილი ${remainingCount} შეკვეთა გადაინომრება #1–#${remainingCount}-ზე.`,
                                      remainingCount,
                                    })
                                  }
                                  className="h-7 px-2.5 text-[11px] font-medium gap-1"
                                >
                                  <Trash2 className="size-3" />
                                  <span>წაშლა და გადანომვრა</span>
                                </Button>
                              </div>
                            </div>
                            {isExpanded && (
                              <div className="max-h-36 overflow-y-auto rounded border border-border bg-muted/40 divide-y divide-border text-[11px]">
                                {b.orders.slice(0, 40).map((ord) => (
                                  <div
                                    key={ord.id}
                                    className="px-2 py-1 flex items-center justify-between gap-2 tabular-nums"
                                  >
                                    <span className="truncate text-foreground">
                                      <strong className="mr-1.5">#{ord.orderNumber}</strong>
                                      {ord.clientName}
                                    </span>
                                    <span className="shrink-0 text-muted-foreground">
                                      {formatDateGeo(ord.createdDate)} · {formatGel(ord.cncCost)}
                                    </span>
                                  </div>
                                ))}
                                {b.orders.length > 40 && (
                                  <div className="px-2 py-1 text-center text-muted-foreground">
                                    ... და კიდევ {b.orders.length - 40} შეკვეთა
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {importRollbackInfo.batches.length === 0 && !manualRollbackOpen && (
                    <p className="text-[11px] text-muted-foreground">
                      ავტომატურად იმპორტირებული პაკეტი არ მოიძებნა. ძველი თვეების შეკვეთების წასაშლელად დააჭირეთ „ხელით არჩევა (# / თარიღით)“.
                    </p>
                  )}

                  {manualRollbackOpen && (
                    <div className="rounded-md border border-border bg-card p-2.5 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <label className="text-[10px] font-medium text-muted-foreground block">
                            №-დან (მაგ. 1)
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={rollbackFromNum}
                            onChange={(e) => setRollbackFromNum(e.target.value)}
                            placeholder="1"
                            className="h-8 text-xs tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-medium text-muted-foreground block">
                            №-მდე (მაგ. 120)
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={rollbackToNum}
                            onChange={(e) => setRollbackToNum(e.target.value)}
                            placeholder=""
                            className="h-8 text-xs tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-medium text-muted-foreground block">
                            თარიღამდე (არ ჩათვლით)
                          </label>
                          <Input
                            type="date"
                            value={rollbackBeforeDate}
                            onChange={(e) => setRollbackBeforeDate(e.target.value)}
                            className="h-8 text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      {manualRollbackMatch.hasFilter && (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="text-foreground font-medium tabular-nums">
                              მოიძებნა: {manualRollbackMatch.orders.length} შეკვეთა
                              {manualRollbackMatch.minNum > 0
                                ? ` · #${manualRollbackMatch.minNum}–#${manualRollbackMatch.maxNum}`
                                : ''}
                              {manualRollbackMatch.minDate
                                ? ` · ${formatDateGeo(manualRollbackMatch.minDate)}–${formatDateGeo(manualRollbackMatch.maxDate)}`
                                : ''}
                              {manualRollbackMatch.orders.length > 0
                                ? ` · CNC: ${formatGel(manualRollbackMatch.totalCnc)}`
                                : ''}
                            </span>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={seedingBusy || manualRollbackMatch.orders.length === 0}
                              onClick={() => {
                                const count = manualRollbackMatch.orders.length;
                                const remainingCount = Math.max(
                                  0,
                                  importRollbackInfo.yearActiveCount - count
                                );
                                const numLabel =
                                  manualRollbackMatch.minNum > 0
                                    ? `#${manualRollbackMatch.minNum}–#${manualRollbackMatch.maxNum}`
                                    : '';
                                setConfirmRollback({
                                  ids: manualRollbackMatch.orders.map((o) => o.id),
                                  label: `${count} შეკვეთის წაშლა და გადანომვრა`,
                                  detail: `სამუდამოდ წაიშლება არჩეული ${count} შეკვეთა (${numLabel}), ხოლო დარჩენილი ${remainingCount} შეკვეთა გადაინომრება #1–#${remainingCount}-ზე.`,
                                  remainingCount,
                                });
                              }}
                              className="h-7 px-2.5 text-[11px] font-medium gap-1"
                            >
                              <Trash2 className="size-3" />
                              <span>არჩეულის წაშლა ({manualRollbackMatch.orders.length})</span>
                            </Button>
                          </div>

                          {manualRollbackMatch.orders.length > 0 && (
                            <div className="max-h-36 overflow-y-auto rounded border border-border bg-muted/40 divide-y divide-border text-[11px]">
                              {manualRollbackMatch.orders.slice(0, 40).map((ord) => (
                                <div
                                  key={ord.id}
                                  className="px-2 py-1 flex items-center justify-between gap-2 tabular-nums"
                                >
                                  <span className="truncate text-foreground">
                                    <strong className="mr-1.5">#{ord.orderNumber}</strong>
                                    {ord.clientName}
                                  </span>
                                  <span className="shrink-0 text-muted-foreground">
                                    {formatDateGeo(ord.createdDate)} · {formatGel(ord.cncCost)}
                                  </span>
                                </div>
                              ))}
                              {manualRollbackMatch.orders.length > 40 && (
                                <div className="px-2 py-1 text-center text-muted-foreground">
                                  ... და კიდევ {manualRollbackMatch.orders.length - 40} შეკვეთა
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
          </div>

          <DialogFooter className="mx-0 mb-0 px-6 py-3.5 border-t border-border bg-muted">
            <Button
              type="button"
              variant="outline"
              onClick={() => setExcelModalOpen(false)}
              className="h-9 px-4 text-sm"
            >
              დახურვა
            </Button>
            <Button
              type="button"
              disabled={
                excelRows.length === 0 ||
                seedingBusy ||
                excelParsing ||
                (excelMode !== 'replace' && excelDedup.newRows.length === 0)
              }
              onClick={() => void handleConfirmExcelImport()}
              className="h-9 px-5 text-sm font-medium"
            >
              {seedingBusy
                ? 'იტვირთება...'
                : excelMode === 'prepend'
                  ? `ბოლოში დამატება (${excelDedup.newRows.length})`
                  : excelMode === 'add'
                    ? `დამატება (${excelDedup.newRows.length} ახალი)`
                    : `ბაზაში გადატანა (${excelRows.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Import Rollback & Renumber Dialog */}
      <AlertDialog
        open={!!confirmRollback}
        onOpenChange={(open) => {
          if (!open) setConfirmRollback(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              {confirmRollback?.label}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              {confirmRollback?.detail}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmRollback && confirmRollback.ids.length > 0 ? 'destructive' : 'default'}
              onClick={() => {
                const target = confirmRollback;
                setConfirmRollback(null);
                if (target && onRollbackImportedOrders) {
                  void onRollbackImportedOrders(target.ids).then(() => {
                    setExcelModalOpen(false);
                    setExpandedBatchKey(null);
                    setManualRollbackOpen(false);
                    setRollbackFromNum('');
                    setRollbackToNum('');
                    setRollbackBeforeDate('');
                  });
                }
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              {confirmRollback && confirmRollback.ids.length > 0
                ? 'წაშლა და გადანომვრა'
                : 'ნომრების გასწორება'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Safe Delete Confirmation Dialog */}
      <AlertDialog
        open={!!orderToDelete}
        onOpenChange={(open) => {
          if (!open) setOrderToDelete(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">შეკვეთის წაშლა</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              დარწმუნებული ხართ, რომ გსურთ წაშალოთ შეკვეთა{' '}
              <strong className="text-foreground">
                #{orderToDelete?.orderNumber} — {orderToDelete?.clientName}
              </strong>
              ? შეკვეთა გადავა ნაგავში და შეინახება 30 დღის განმავლობაში.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = orderToDelete;
                setOrderToDelete(null);
                if (target) onDeleteOrder(target);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              ნაგავში გადატანა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Bulk Delete Confirmation Dialog */}
      <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              მონიშნული შეკვეთების წაშლა
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              დარწმუნებული ხართ, რომ გსურთ წაშალოთ მონიშნული{' '}
              <strong className="text-foreground">{selectedVisibleOrders.length}</strong>{' '}
              შეკვეთა? შეკვეთები გადავა ნაგავში და შეინახება 30 დღის განმავლობაში.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const targets = selectedVisibleOrders;
                setConfirmBulkDelete(false);
                setSelectedIds(new Set());
                if (targets.length > 0) onBulkDeleteOrders(targets);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              ნაგავში გადატანა ({selectedVisibleOrders.length})
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Clear Spam Confirmation Dialog */}
      <AlertDialog open={confirmClearSpam} onOpenChange={setConfirmClearSpam}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">
              სპამ შეკვეთების გასუფთავება
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              სპამში არსებული ყველა შეკვეთა ({spamOrders.length}) გადავა ნაგავში 30 დღის ვადით{' '}
              ({currentYear} წლის სიიდან). გსურთ გაგრძელება?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const targets = spamOrders;
                setConfirmClearSpam(false);
                if (targets.length > 0) onClearSpam(targets);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              ნაგავში გადატანა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
