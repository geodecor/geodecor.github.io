import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Check,
  CheckCircle2,
  ChevronsUpDown,
  EyeOff,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { CatalogCategory, CatalogItemDoc, OrderDoc, OrderItem } from '../types';
import { CATALOG_CATEGORIES, clampNum, clampStr } from '../types';
import { getSafeDateForYear, getTodayIso } from '../utils/format';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

export interface OrderFormPayload {
  year: string;
  clientName: string;
  phone: string;
  email: string;
  items: OrderItem[];
  cncCost: number;
  totalCost: number;
  manualTotal: boolean;
  createdDate: string;
  confirmed: boolean;
  confirmedDate: string;
  completed: boolean;
  completedDate: string;
  needsInvoice: boolean;
  taxId: string;
  note: string;
}

interface OrderModalProps {
  open: boolean;
  editingOrder: OrderDoc | null;
  currentYear: string;
  availableYears?: string[];
  canChangeYear?: boolean;
  catalog: CatalogItemDoc[];
  allOrders: OrderDoc[];
  onClose: () => void;
  onSave: (payload: OrderFormPayload, existingOrder: OrderDoc | null) => Promise<void>;
  onActivateDraft?: (order: OrderDoc) => Promise<void>;
}

interface BoardComboboxProps {
  value: string;
  isCustom: boolean;
  groupedCatalog: Array<{ category: CatalogCategory; items: CatalogItemDoc[] }>;
  hasCatalog: boolean;
  onSelectCatalog: (item: CatalogItemDoc) => void;
  onSetCustomName: (name: string) => void;
}

const BoardCombobox: React.FC<BoardComboboxProps> = ({
  value,
  isCustom,
  groupedCatalog,
  hasCatalog,
  onSelectCatalog,
  onSetCustomName,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [inlineCustomMode, setInlineCustomMode] = useState(false);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groupedCatalog;
    return groupedCatalog
      .map((g) => ({
        category: g.category,
        items: g.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [groupedCatalog, query]);

  const exactMatchExists = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return groupedCatalog.some((g) => g.items.some((i) => i.name.toLowerCase() === q));
  }, [groupedCatalog, query]);

  if (inlineCustomMode || !hasCatalog) {
    return (
      <div className="flex items-center gap-1.5">
        <Input
          type="text"
          required
          maxLength={200}
          value={value}
          onChange={(e) => onSetCustomName(e.target.value)}
          placeholder="ჩაწერეთ ფილის დასახელება..."
          className="h-9 text-sm bg-card flex-1"
          autoFocus={inlineCustomMode}
        />
        {hasCatalog && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              setInlineCustomMode(false);
              setOpen(true);
            }}
            title="კატალოგიდან არჩევა"
            className="size-9 shrink-0"
          >
            <List className="size-3.5" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-9 w-full justify-between font-normal text-sm px-3 bg-card hover:bg-card"
          />
        }
      >
        <span className="truncate flex items-center gap-1.5 text-left">
          <span className={value ? 'text-foreground truncate' : 'text-muted-foreground'}>
            {value || 'აირჩიეთ ფილა კატალოგიდან...'}
          </span>
        </span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground shrink-0 ml-2" />
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-(--anchor-width) min-w-[310px] p-0 gap-0 overflow-hidden"
      >
        {/* Search / Custom Input */}
        <div className="flex items-center border-b border-border px-2.5">
          <Search className="size-3.5 text-muted-foreground shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                e.preventDefault();
                const firstItem = filteredGroups[0]?.items[0];
                if (firstItem && firstItem.name.toLowerCase() === query.trim().toLowerCase()) {
                  onSelectCatalog(firstItem);
                } else {
                  onSetCustomName(query.trim());
                }
                setOpen(false);
                setQuery('');
              }
            }}
            placeholder="ძიება ან ახალი დასახელების ჩაწერა..."
            className="h-9 w-full bg-transparent px-2 text-xs text-foreground placeholder:text-muted-foreground outline-none"
          />
        </div>

        {/* Categorized Catalog List */}
        <div className="max-h-56 overflow-y-auto p-1">
          {filteredGroups.length === 0 ? (
            <div className="py-4 px-2 text-center text-xs text-muted-foreground">
              კატალოგში ვერ მოიძებნა
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div key={group.category} className="mb-1 last:mb-0">
                <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                  {group.category}
                </div>
                {group.items.map((item) => {
                  const selected = !isCustom && item.name === value;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectCatalog(item);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs text-left transition-colors ${
                        selected
                          ? 'bg-accent text-accent-foreground font-medium'
                          : 'text-foreground hover:bg-accent/70'
                      }`}
                    >
                      <span className="truncate">{item.name}</span>
                      {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Custom Entry Action */}
        <div className="border-t border-border p-1 bg-muted/40">
          {query.trim() && !exactMatchExists ? (
            <button
              type="button"
              onClick={() => {
                onSetCustomName(query.trim());
                setOpen(false);
                setQuery('');
              }}
              className="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-primary hover:bg-accent transition-colors text-left"
            >
              <Plus className="size-3.5 shrink-0" />
              <span className="truncate">ხელით გამოყენება: „{query.trim()}“</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setQuery('');
                setInlineCustomMode(true);
              }}
              className="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors text-left"
            >
              <Pencil className="size-3.5 shrink-0" />
              <span>სხვა ფილა (ხელით ჩაწერა)</span>
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};

interface OrderItemForm extends OrderItem {
  qtyText: string;
}

function sanitizeDecimalText(raw: string): string {
  // Accept both comma and dot decimal separators, strip currency symbols and spaces
  let cleaned = raw.replace(/,/g, '.').replace(/[^\d.]/g, '');
  const firstDot = cleaned.indexOf('.');
  if (firstDot !== -1) {
    cleaned = cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
  }
  return cleaned;
}

function parseDecimalInput(raw: string, min: number, max: number, maxDecimals?: number): number {
  const cleaned = sanitizeDecimalText(String(raw ?? '').trim());
  if (!cleaned || cleaned === '.') return min;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return min;
  const clamped = clampNum(num, min, max);
  if (typeof maxDecimals === 'number') {
    const factor = 10 ** maxDecimals;
    return Math.round(clamped * factor) / factor;
  }
  return clamped;
}

function extractReadableError(err: unknown): string {
  const fallback = 'შეკვეთის შენახვა ვერ მოხერხდა. შეამოწმეთ მონაცემები ან სტატუსი.';
  if (!err) return fallback;
  const rawMsg = err instanceof Error ? err.message : String(err);
  const directCode = (err as { code?: string })?.code;
  if (directCode) {
    return `შეკვეთის შენახვა ვერ მოხერხდა (${directCode}).`;
  }
  try {
    const parsed = JSON.parse(rawMsg) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.includes('permission-denied') || parsed.error.includes('Missing or insufficient permissions')) {
        return 'შეკვეთის შენახვა ვერ მოხერხდა — არ გაქვთ დაშვება (permission-denied).';
      }
      if (parsed.error.includes('offline') || parsed.error.includes('unavailable')) {
        return 'შეკვეთის შენახვა ვერ მოხერხდა — ინტერნეტ კავშირის ხარვეზი.';
      }
      return `შეკვეთის შენახვა ვერ მოხერხდა: ${parsed.error}`;
    }
  } catch {
    if (rawMsg && rawMsg.length < 180) {
      return `შეკვეთის შენახვა ვერ მოხერხდა: ${rawMsg}`;
    }
  }
  return fallback;
}

const handleSelectMouseDown = (e: React.MouseEvent<HTMLInputElement>) => {
  if (document.activeElement !== e.currentTarget) {
    e.currentTarget.dataset.selectAll = '1';
  }
};

const handleSelectFocus = (e: React.FocusEvent<HTMLInputElement>) => {
  try {
    e.currentTarget.select();
  } catch {
    // Some browsers disallow select() on certain input types
  }
};

const handleSelectMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
  if (e.currentTarget.dataset.selectAll === '1') {
    delete e.currentTarget.dataset.selectAll;
    e.preventDefault();
    try {
      e.currentTarget.select();
    } catch {
      // Some browsers disallow select() on certain input types
    }
  }
};

export const OrderModal: React.FC<OrderModalProps> = ({
  open,
  editingOrder,
  currentYear,
  availableYears = [],
  canChangeYear = false,
  catalog,
  allOrders,
  onClose,
  onSave,
  onActivateDraft,
}) => {
  const [orderYear, setOrderYear] = useState(currentYear);
  const [clientName, setClientName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [items, setItems] = useState<OrderItemForm[]>([]);
  const [cncCostInput, setCncCostInput] = useState<string>('0');
  const [manualTotal, setManualTotal] = useState(false);
  const [totalCostInput, setTotalCostInput] = useState<string>('0');
  const [createdDate, setCreatedDate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedDate, setConfirmedDate] = useState('');
  const [completed, setCompleted] = useState(false);
  const [completedDate, setCompletedDate] = useState('');
  const [needsInvoice, setNeedsInvoice] = useState(false);
  const [taxId, setTaxId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const initKeyRef = useRef<string | null>(null);

  const groupedCatalog = useMemo(() => {
    const groups: Array<{ category: CatalogCategory; items: CatalogItemDoc[] }> = [];
    for (const cat of CATALOG_CATEGORIES) {
      const list = catalog.filter((c) => c.category === cat);
      if (list.length > 0) groups.push({ category: cat, items: list });
    }
    const known = new Set<string>(CATALOG_CATEGORIES);
    const other = catalog.filter((c) => !known.has(c.category));
    if (other.length > 0) {
      groups.push({ category: 'სტანდარტული', items: other });
    }
    return groups;
  }, [catalog]);

  const defaultCatalogItem = useMemo(() => {
    return (
      catalog.find((c) => c.name.includes('18მმ გოლი (2800x2100)')) ||
      catalog[0] ||
      null
    );
  }, [catalog]);

  const yearOptions = useMemo(() => {
    const set = new Set<string>();
    for (const y of availableYears) {
      if (/^\d{4}$/.test(y)) set.add(y);
    }
    if (/^\d{4}$/.test(currentYear)) set.add(currentYear);
    if (editingOrder?.year && /^\d{4}$/.test(editingOrder.year)) set.add(editingOrder.year);
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [availableYears, currentYear, editingOrder]);

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null;
      return;
    }
    const nextKey = `${editingOrder?.id ?? 'new'}:${currentYear}`;
    if (initKeyRef.current === nextKey) return;
    initKeyRef.current = nextKey;

    if (editingOrder) {
      setOrderYear(editingOrder.year || currentYear);
      setClientName(editingOrder.clientName);
      setPhone(editingOrder.phone || '');
      setEmail(editingOrder.email || '');
      setItems(
        editingOrder.items?.length
          ? editingOrder.items.map((r) => ({
              ...r,
              qtyText: String(r.qty ?? 0),
            }))
          : [
              {
                name: defaultCatalogItem?.name || '',
                qty: 1,
                qtyText: '1',
                unitPrice: defaultCatalogItem?.price ?? 0,
                isCustom: !defaultCatalogItem,
              },
            ]
      );
      setCncCostInput(String(editingOrder.cncCost ?? 0));
      setManualTotal(!!editingOrder.manualTotal);
      setTotalCostInput(String(editingOrder.totalCost ?? 0));
      setCreatedDate(editingOrder.createdDate || getTodayIso());
      setConfirmed(!!editingOrder.confirmed);
      setConfirmedDate(editingOrder.confirmedDate || '');
      setCompleted(!!editingOrder.completed);
      setCompletedDate(editingOrder.completedDate || '');
      setNeedsInvoice(!!editingOrder.needsInvoice);
      setTaxId(editingOrder.taxId || '');
      setNote(editingOrder.note || '');
    } else {
      setOrderYear(currentYear);
      setClientName('');
      setPhone('');
      setEmail('');
      setItems([
        {
          name: defaultCatalogItem?.name || '',
          qty: 1,
          qtyText: '1',
          unitPrice: defaultCatalogItem?.price ?? 0,
          isCustom: !defaultCatalogItem,
        },
      ]);
      setCncCostInput('0');
      setManualTotal(false);
      setTotalCostInput('0');
      setCreatedDate(getSafeDateForYear(currentYear));
      setConfirmed(false);
      setConfirmedDate('');
      setCompleted(false);
      setCompletedDate('');
      setNeedsInvoice(false);
      setTaxId('');
      setNote('');
    }
  }, [open, editingOrder, currentYear, defaultCatalogItem]);

  const repeatClient = useMemo(() => {
    const clean = phone.replace(/\s+/g, '');
    if (clean.length < 5) return null;
    return (
      allOrders.find(
        (o) =>
          o.id !== editingOrder?.id &&
          (o.phone || '').replace(/\s+/g, '').includes(clean)
      ) || null
    );
  }, [phone, allOrders, editingOrder]);

  const addRow = () => {
    if (items.length >= 30) return;
    setItems((prev) => [
      ...prev,
      {
        name: defaultCatalogItem?.name || '',
        qty: 1,
        qtyText: '1',
        unitPrice: defaultCatalogItem?.price ?? 0,
        isCustom: !defaultCatalogItem,
      },
    ]);
  };

  const removeRow = (idx: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateRow = (idx: number, patch: Partial<OrderItemForm>) => {
    setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = clampStr(clientName, 150);
    if (!cleanName) {
      toast.error('გთხოვთ მიუთითოთ დამკვეთის სახელი / გვარი.');
      return;
    }

    const cleanEmail = clampStr(email, 150);
    const emailChanged = cleanEmail !== clampStr(editingOrder?.email ?? '', 150);
    if (cleanEmail && emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error('ელ-ფოსტის ფორმატი არასწორია.');
      return;
    }

    const cleanItems: OrderItem[] = items.slice(0, 30).map((r) => {
      const cleanQty = parseDecimalInput(r.qtyText, 0, 10000);
      return {
        name: clampStr(r.name, 200) || 'უსახელო ფილა',
        qty: cleanQty,
        unitPrice: clampNum(r.unitPrice, 0, 1000000),
        isCustom: !!r.isCustom,
      };
    });

    const cleanCnc = parseDecimalInput(cncCostInput, 0, 10000000, 2);
    const boardsSubtotal = cleanItems.reduce(
      (sum, item) => sum + item.qty * item.unitPrice,
      0
    );
    const computedTotal = Number((boardsSubtotal + cleanCnc).toFixed(2));
    const rawManualTotal = parseDecimalInput(totalCostInput, 0, 100000000, 2);
    const finalTotal = manualTotal
      ? rawManualTotal
      : clampNum(computedTotal, 0, 100000000);

    setSaving(true);
    try {
      await onSave(
        {
          year: editingOrder
            ? canChangeYear && /^\d{4}$/.test(orderYear)
              ? orderYear
              : editingOrder.year || currentYear
            : currentYear,
          clientName: cleanName,
          phone: clampStr(phone, 60),
          email: cleanEmail,
          items: cleanItems,
          cncCost: cleanCnc,
          totalCost: finalTotal,
          manualTotal: !!manualTotal,
          createdDate: editingOrder
            ? editingOrder.createdDate || getTodayIso()
            : getSafeDateForYear(currentYear),
          confirmed,
          confirmedDate:
            confirmed && /^\d{4}-\d{2}-\d{2}$/.test(confirmedDate) ? confirmedDate : '',
          completed,
          completedDate:
            completed && /^\d{4}-\d{2}-\d{2}$/.test(completedDate) ? completedDate : '',
          needsInvoice: !!needsInvoice,
          taxId: clampStr(taxId, 40),
          note: clampStr(note, 1000),
        },
        editingOrder
      );
      onClose();
    } catch (err) {
      console.error('Order save failed:', err);
      toast.error(extractReadableError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[580px] max-h-[90vh] overflow-y-auto p-0 gap-0">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div className="space-y-1">
              <DialogTitle className="text-base font-semibold text-foreground">
                {editingOrder
                  ? editingOrder.isAdminDraft
                    ? 'მალული შეკვეთის რედაქტირება (მხოლოდ ადმინი)'
                    : `შეკვეთა #${editingOrder.orderNumber}-ის რედაქტირება`
                  : `ახალი შეკვეთა (${currentYear})`}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                ფილების ფასები ავტომატურად იანგარიშება კატალოგიდან.
              </DialogDescription>
            </div>
            {editingOrder && canChangeYear && yearOptions.length > 1 && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground shrink-0">
                <span className="font-medium">წელი:</span>
                <select
                  value={orderYear}
                  onChange={(e) => setOrderYear(e.target.value)}
                  aria-label="შეკვეთის წელი"
                  className="h-8 rounded-md border border-input bg-card px-2 text-xs font-semibold text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate>
          <div className="px-6 py-5 space-y-5">
            {/* Section 1: Client */}
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="order-client-name" className="text-xs font-medium text-muted-foreground">
                  დამკვეთის სახელი / გვარი *
                </Label>
                <Input
                  id="order-client-name"
                  type="text"
                  required
                  maxLength={150}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="მაგ: გიორგი ბერიძე"
                  className="h-9 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="order-client-phone" className="text-xs font-medium text-muted-foreground">
                    ტელეფონი
                  </Label>
                  <Input
                    id="order-client-phone"
                    type="text"
                    maxLength={60}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="599 00 00 00"
                    className="h-9 text-sm tabular-nums"
                  />
                  {repeatClient &&
                    (repeatClient.clientName !== clientName ||
                      (!taxId && !!repeatClient.taxId)) && (
                      <button
                        type="button"
                        onClick={() => {
                          setClientName(repeatClient.clientName);
                          if (repeatClient.email) setEmail(repeatClient.email);
                          if (repeatClient.taxId) setTaxId(repeatClient.taxId);
                          if (typeof repeatClient.needsInvoice === 'boolean') {
                            setNeedsInvoice(repeatClient.needsInvoice);
                          }
                        }}
                        className="text-xs font-medium hover:underline text-left"
                        style={{ color: 'var(--status-success)' }}
                      >
                        არსებული დამკვეთი: {repeatClient.clientName} (შევსება)
                      </button>
                    )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="order-client-email" className="text-xs font-medium text-muted-foreground">
                    ელ-ფოსტა
                  </Label>
                  <Input
                    id="order-client-email"
                    type="email"
                    maxLength={150}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="client@mail.com"
                    className="h-9 text-sm"
                  />
                </div>
              </div>

              <div
                className={`rounded-lg border p-3 transition-colors ${
                  needsInvoice
                    ? 'surface-primary-subtle'
                    : 'border-border bg-muted'
                }`}
                style={needsInvoice ? { borderColor: 'var(--primary-soft-border)' } : undefined}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <Label
                        htmlFor="order-invoice-switch"
                        className="text-xs font-semibold cursor-pointer"
                        style={{ color: needsInvoice ? 'var(--status-info)' : 'var(--foreground)' }}
                      >
                        ინვოისია გასაგზავნი
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        გამოჩნდება ბუღალტრისთვის დადასტურებისას
                      </p>
                    </div>
                    <Switch
                      id="order-invoice-switch"
                      checked={needsInvoice}
                      onCheckedChange={setNeedsInvoice}
                      className="data-checked:bg-[var(--status-info)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="order-tax-id" className="text-xs font-medium text-muted-foreground">
                      საიდენტიფიკაციო კოდი
                    </Label>
                    <Input
                      id="order-tax-id"
                      type="text"
                      maxLength={40}
                      value={taxId}
                      onChange={(e) => setTaxId(e.target.value)}
                      placeholder="მაგ: 405000000 ან პ/ნ"
                      className="h-8 text-xs bg-card tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>

            <Separator />

            {/* Section 2: Boards & Quantities (no unit price, no subtotal) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-semibold text-foreground">
                  ფილები და მასალები
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addRow}
                  disabled={items.length >= 30}
                  className="h-7 px-2.5 text-xs font-medium gap-1"
                >
                  <Plus className="size-3.5" />
                  <span>ფილის დამატება</span>
                </Button>
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-12 gap-2 px-0.5 text-[11px] font-medium text-muted-foreground">
                  <span className="col-span-8">ფილის დასახელება</span>
                  <span className="col-span-3 text-center">რაოდენობა</span>
                  <span className="col-span-1" />
                </div>

                {items.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-8">
                      <BoardCombobox
                        value={row.name}
                        isCustom={row.isCustom}
                        groupedCatalog={groupedCatalog}
                        hasCatalog={catalog.length > 0}
                        onSelectCatalog={(item) =>
                          updateRow(idx, {
                            name: item.name,
                            unitPrice: item.price,
                            isCustom: false,
                          })
                        }
                        onSetCustomName={(customName) =>
                          updateRow(idx, {
                            name: customName,
                            isCustom: true,
                            unitPrice: 0,
                          })
                        }
                      />
                    </div>

                    <div className="col-span-3">
                      <Input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={row.qtyText}
                        onMouseDown={handleSelectMouseDown}
                        onFocus={handleSelectFocus}
                        onMouseUp={handleSelectMouseUp}
                        onChange={(e) => {
                          const sanitized = sanitizeDecimalText(e.target.value);
                          const parsed = parseDecimalInput(sanitized, 0, 10000);
                          updateRow(idx, { qtyText: sanitized, qty: parsed });
                        }}
                        onBlur={() => {
                          const clean = parseDecimalInput(row.qtyText, 0, 10000);
                          updateRow(idx, { qty: clean, qtyText: String(clean) });
                        }}
                        aria-label="რაოდენობა"
                        className="h-9 text-sm text-center tabular-nums"
                      />
                    </div>

                    <div className="col-span-1 flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={items.length <= 1}
                        onClick={() => removeRow(idx)}
                        className="size-8 text-muted-foreground hover:text-destructive disabled:opacity-30"
                        title="ფილის წაშლა"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <Separator />

            {/* Section 3: CNC Cost + Order Date */}
            {(() => {
              const liveBoards = items.reduce((sum, r) => {
                const q = parseDecimalInput(r.qtyText, 0, 10000);
                return sum + q * clampNum(r.unitPrice, 0, 1000000);
              }, 0);
              const liveCnc = parseDecimalInput(cncCostInput, 0, 10000000, 2);
              const liveFormulaTotal = Number((liveBoards + liveCnc).toFixed(2));
              return (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="order-cnc-cost" className="text-xs font-medium text-muted-foreground">
                        CNC სამუშაო (₾)
                      </Label>
                      <Input
                        id="order-cnc-cost"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={cncCostInput}
                        onMouseDown={handleSelectMouseDown}
                        onFocus={handleSelectFocus}
                        onMouseUp={handleSelectMouseUp}
                        onChange={(e) => setCncCostInput(sanitizeDecimalText(e.target.value))}
                        onBlur={() => {
                          const clean = parseDecimalInput(cncCostInput, 0, 10000000, 2);
                          setCncCostInput(String(clean));
                        }}
                        placeholder="0.00"
                        className="h-9 text-sm tabular-nums"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="order-created-date" className="text-xs font-medium text-muted-foreground">
                        მიღების თარიღი (ფიქსირებული)
                      </Label>
                      <Input
                        id="order-created-date"
                        type="date"
                        readOnly
                        disabled
                        value={createdDate}
                        className="h-9 text-sm tabular-nums bg-muted cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {!manualTotal && (
                    <div className="rounded-lg border border-border bg-muted px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        ფილები: <strong className="text-foreground tabular-nums">{liveBoards.toFixed(2)} ₾</strong>
                        {' · '}
                        CNC: <strong className="text-foreground tabular-nums">{liveCnc.toFixed(2)} ₾</strong>
                      </span>
                      <span className="font-semibold tabular-nums" style={{ color: 'var(--status-success)' }}>
                        სულ: {liveFormulaTotal.toFixed(2)} ₾
                      </span>
                    </div>
                  )}

                  {manualTotal && (
                    <div
                      className="rounded-lg border p-3 space-y-2"
                      style={{
                        backgroundColor: 'var(--status-warn-bg)',
                        borderColor: 'var(--status-warn-border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <Label htmlFor="order-manual-total" className="text-xs font-semibold text-foreground">
                          ხელით მითითებული ჯამი (₾)
                        </Label>
                        <button
                          type="button"
                          onClick={() => setManualTotal(false)}
                          className="text-[11px] font-medium hover:underline"
                          style={{ color: 'var(--status-info)' }}
                        >
                          ავტომატურზე დაბრუნება ({liveFormulaTotal.toFixed(2)} ₾)
                        </button>
                      </div>
                      <Input
                        id="order-manual-total"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={totalCostInput}
                        onMouseDown={handleSelectMouseDown}
                        onFocus={handleSelectFocus}
                        onMouseUp={handleSelectMouseUp}
                        onChange={(e) => setTotalCostInput(sanitizeDecimalText(e.target.value))}
                        onBlur={() => {
                          const clean = parseDecimalInput(totalCostInput, 0, 100000000, 2);
                          setTotalCostInput(String(clean));
                        }}
                        className="h-9 text-sm tabular-nums bg-card"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        ამ შეკვეთას შენახული აქვს ხელით ჯამი — CNC-ის შეცვლისას სრული ჯამი არ გადაიწერება, თუ არ დააბრუნებთ ავტომატურ გათვლაზე.
                      </p>
                    </div>
                  )}
                </>
              );
            })()}

            {/* Section 4: Status Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border bg-muted p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor="order-confirmed-switch"
                    className="text-xs font-semibold cursor-pointer"
                    style={{ color: confirmed ? 'var(--status-warn)' : 'var(--foreground)' }}
                  >
                    დადასტურებული
                  </Label>
                  <Switch
                    id="order-confirmed-switch"
                    checked={confirmed}
                    onCheckedChange={(checked) => {
                      setConfirmed(checked);
                      setConfirmedDate(checked ? confirmedDate || getTodayIso() : '');
                    }}
                    className="data-checked:bg-[var(--status-warn)]"
                  />
                </div>
                <Input
                  type="date"
                  value={confirmedDate}
                  disabled={!confirmed}
                  onChange={(e) => setConfirmedDate(e.target.value)}
                  className="h-8 text-xs bg-card tabular-nums"
                />
              </div>

              <div className="rounded-lg border border-border bg-muted p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor="order-completed-switch"
                    className="text-xs font-semibold cursor-pointer"
                    style={{ color: completed ? 'var(--status-success)' : 'var(--foreground)' }}
                  >
                    შესრულებული
                  </Label>
                  <Switch
                    id="order-completed-switch"
                    checked={completed}
                    onCheckedChange={(checked) => {
                      setCompleted(checked);
                      setCompletedDate(checked ? completedDate || getTodayIso() : '');
                    }}
                    className="data-checked:bg-[var(--status-success)]"
                  />
                </div>
                <Input
                  type="date"
                  value={completedDate}
                  disabled={!completed}
                  onChange={(e) => setCompletedDate(e.target.value)}
                  className="h-8 text-xs bg-card tabular-nums"
                />
              </div>
            </div>

            {/* Section 5: Note */}
            <div className="space-y-1.5">
              <Label htmlFor="order-note" className="text-xs font-medium text-muted-foreground">
                შენიშვნა
              </Label>
              <Textarea
                id="order-note"
                rows={2}
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="მაგ: ავანსი ჩარიცხულია, ზომები დაზუსტებულია..."
                className="text-sm resize-none"
              />
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 px-6 py-3.5 border-t border-border bg-muted flex flex-wrap items-center justify-between gap-2">
            {editingOrder?.isAdminDraft && onActivateDraft ? (
              <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 mr-auto">
                <EyeOff className="size-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  გააქტიურებამდე ბუღალტერი და ოპერატორი ვერ ხედავენ
                </span>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="h-9 px-4 text-sm"
              >
                გაუქმება
              </Button>
              {editingOrder?.isAdminDraft && onActivateDraft && (
                <Button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (!editingOrder) return;
                    setSaving(true);
                    try {
                      await onActivateDraft(editingOrder);
                      onClose();
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="h-9 px-4 text-sm font-semibold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <CheckCircle2 className="size-4" />
                  <span>გააქტიურება</span>
                </Button>
              )}
              <Button type="submit" disabled={saving} className="h-9 px-5 text-sm font-medium">
                {saving ? 'ინახება...' : 'შენახვა'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
