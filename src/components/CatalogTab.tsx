import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check, Copy, Database, MoreHorizontal, Pencil, Phone, Plus, Search, Trash2 } from 'lucide-react';
import type { CatalogCategory, CatalogItemDoc } from '../types';
import { CATALOG_CATEGORIES, clampNum, clampStr } from '../types';
import { formatGel } from '../utils/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface CatalogTabProps {
  catalog: CatalogItemDoc[];
  canEdit: boolean;
  onSaveItem: (
    data: { name: string; category: CatalogCategory; price: number },
    existing: CatalogItemDoc | null
  ) => Promise<void>;
  onDeleteItem: (item: CatalogItemDoc) => Promise<void>;
  onSeedCatalog: () => Promise<void>;
  seedingBusy: boolean;
}

interface BankAccountItem {
  id: 'bog' | 'tbc' | 'procredit';
  name: string;
  iban: string;
}

const COMPANY_NAME = 'შპს „ჯეო დეკორ“';
const COMPANY_TAX_ID = '401947934';

const BANK_ACCOUNTS: BankAccountItem[] = [
  {
    id: 'bog',
    name: 'საქართველოს ბანკი',
    iban: 'GE20BG0000000609581721',
  },
  {
    id: 'tbc',
    name: 'თიბისი ბანკი',
    iban: 'GE33TB7103836020100004',
  },
  {
    id: 'procredit',
    name: 'პროკრედიტ ბანკი',
    iban: 'GE86PC0393600100003820',
  },
];

interface DepartmentContact {
  id: 'accounting' | 'cut' | 'cnc';
  label: string;
  phones: string[];
}

const DEPARTMENT_CONTACTS: DepartmentContact[] = [
  {
    id: 'accounting',
    label: 'ბუღალტერია',
    phones: ['579 343 400', '551 740 947'],
  },
  {
    id: 'cut',
    label: 'განშლის ოპერატორი',
    phones: ['511 334 126'],
  },
  {
    id: 'cnc',
    label: 'CNC მომსახურება',
    phones: ['599 334 103'],
  },
];

const BankLogo: React.FC<{ id: BankAccountItem['id'] }> = ({ id }) => {
  if (id === 'bog') {
    return (
      <div
        className="size-6 rounded flex items-center justify-center shrink-0"
        style={{ backgroundColor: '#FFF1E8', border: '1px solid rgba(243, 91, 4, 0.22)' }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="size-4" fill="none">
          <path
            d="M7 22.5c0-3.2 2.1-5.8 5.4-6.4l3.6-.7c1.6-.3 2.7-1.5 3-3l.3-1.4c.3-1.3 1.4-2.1 2.7-2.1h1.5c.8 0 1.3.7 1.1 1.4l-.4 1.3c-.2.7-.1 1.4.4 2l.7.8c.4.5.3 1.2-.2 1.6l-1.5 1.1c-.9.6-1.5 1.6-1.7 2.7l-.4 2.7h-2.3l.3-2.5c.1-.8-.5-1.5-1.3-1.5h-4.6c-.9 0-1.6.7-1.6 1.6v2.4H9.4l-.1-1.9c-.1-.5-.5-.9-1-.9H7v2.8Z"
            fill="#F35B04"
          />
          <circle cx="21.8" cy="11.2" r="1" fill="#FFF1E8" />
          <path
            d="M7 18.2c-1.4-.4-2.3-1.7-2.1-3.1.2-1.1 1-2 2-2.2"
            stroke="#F35B04"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }
  if (id === 'tbc') {
    return (
      <div
        className="size-6 rounded flex items-center justify-center shrink-0"
        style={{ backgroundColor: '#E6F6FD', border: '1px solid rgba(0, 163, 224, 0.24)' }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="size-4" fill="none">
          <path
            d="M16 5.5 26 22.8l-5.2 2.9L16 17.5l-4.8 8.2L6 22.8 16 5.5Z"
            fill="#00A3E0"
          />
          <path d="M16 5.5 19.6 11.8 16 17.5l-3.6-5.7L16 5.5Z" fill="#007BB5" />
          <circle cx="16" cy="20.8" r="2.1" fill="#E6F6FD" />
        </svg>
      </div>
    );
  }
  return (
    <div
      className="size-6 rounded flex items-center justify-center shrink-0"
      style={{ backgroundColor: '#FEF2F2', border: '1px solid rgba(224, 58, 36, 0.2)' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" className="size-4" fill="none">
        <path
          d="M16 5a11 11 0 1 0 10.6 8.2"
          stroke="#1D4E89"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M11 9.5a8 8 0 0 1 12.2 10"
          stroke="#E03A24"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M13.5 11.8a5.2 5.2 0 0 1 7.6 6.7"
          stroke="#F59E0B"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="16" cy="16" r="2.2" fill="#E03A24" />
      </svg>
    </div>
  );
};

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export const CatalogTab: React.FC<CatalogTabProps> = ({
  catalog,
  canEdit,
  onSaveItem,
  onDeleteItem,
  onSeedCatalog,
  seedingBusy,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogItemDoc | null>(null);
  const [itemToDelete, setItemToDelete] = useState<CatalogItemDoc | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<CatalogCategory>('MDF');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyValue = async (key: string, value: string, label: string) => {
    const ok = await copyTextSafe(value);
    if (!ok) {
      toast.error('კოპირება ვერ მოხერხდა');
      return;
    }
    setCopiedKey(key);
    toast.success(`${label} დაკოპირდა`);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleCopyAllAccounts = async () => {
    const formatted = [
      COMPANY_NAME,
      `ს/კ: ${COMPANY_TAX_ID}`,
      ...BANK_ACCOUNTS.map((b) => `${b.name}: ${b.iban}`),
    ].join('\n');
    await handleCopyValue('all', formatted, 'ყველა რეკვიზიტი');
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return catalog.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [catalog, search, categoryFilter]);

  const openModal = (item: CatalogItemDoc | null = null) => {
    setEditing(item);
    setName(item ? item.name : '');
    setCategory(item ? item.category : 'MDF');
    setPrice(item ? String(item.price) : '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = clampStr(name, 200);
    if (!cleanName) return;
    const duplicate = catalog.some(
      (c) =>
        c.id !== editing?.id && c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      toast.warning('ასეთი დასახელების ფილა უკვე არსებობს კატალოგში');
      return;
    }
    setSaving(true);
    try {
      await onSaveItem(
        {
          name: cleanName,
          category,
          price: clampNum(Number(price), 0, 1000000),
        },
        editing
      );
      setModalOpen(false);
    } catch (err) {
      console.error('Catalog save failed:', err);
      toast.error('კატალოგში შენახვა ვერ მოხერხდა');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* Compact Company Bank Accounts & Contacts Card */}
      <Card className="px-3 py-2.5 sm:px-3.5 sm:py-2.5 border border-border bg-card gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <h2 className="text-xs font-semibold text-foreground">
              საბანკო რეკვიზიტები და კონტაქტები
            </h2>
            <span className="text-[11px] text-muted-foreground">{COMPANY_NAME}</span>
            <button
              type="button"
              onClick={() => void handleCopyValue('tax', COMPANY_TAX_ID, 'საიდენტიფიკაციო კოდი')}
              title="ს/კ კოპირება"
              className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 hover:bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-foreground tabular-nums transition-colors cursor-pointer leading-none"
            >
              <span>ს/კ: {COMPANY_TAX_ID}</span>
              {copiedKey === 'tax' ? (
                <Check className="size-2.5 shrink-0" style={{ color: 'var(--status-success)' }} />
              ) : (
                <Copy className="size-2.5 shrink-0 text-muted-foreground" />
              )}
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCopyAllAccounts()}
            className="h-6 px-2 text-[10.5px] font-medium gap-1 shrink-0"
          >
            {copiedKey === 'all' ? (
              <>
                <Check className="size-2.5" style={{ color: 'var(--status-success)' }} />
                <span>დაკოპირდა</span>
              </>
            ) : (
              <>
                <Copy className="size-2.5" />
                <span>ყველას კოპირება</span>
              </>
            )}
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4 gap-y-1 pt-1 border-t border-border/70">
          {/* Left column: 3 bank accounts */}
          <div className="space-y-1 lg:pr-4 lg:border-r lg:border-border/70 min-w-0">
            {BANK_ACCOUNTS.map((bank) => {
              const isCopied = copiedKey === bank.id;
              return (
                <div
                  key={bank.id}
                  className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5 hover:bg-muted/55 transition-colors min-w-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <BankLogo id={bank.id} />
                    <span className="text-[11px] font-medium text-foreground truncate shrink-0">
                      {bank.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyValue(bank.id, bank.iban, bank.name)}
                      title="დააჭირეთ ანგარიშის ნომრის დასაკოპირებლად"
                      className="text-[10.5px] font-mono text-muted-foreground hover:text-foreground tabular-nums tracking-tight whitespace-nowrap cursor-pointer transition-colors"
                    >
                      {bank.iban}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyValue(bank.id, bank.iban, bank.name)}
                      title={`${bank.name} — კოპირება`}
                      aria-label={`${bank.name} — ანგარიშის კოპირება`}
                      className="size-5 rounded border border-border bg-background hover:bg-muted flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      {isCopied ? (
                        <Check className="size-3" style={{ color: 'var(--status-success)' }} />
                      ) : (
                        <Copy className="size-3 text-muted-foreground" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right column: department mobile numbers */}
          <div className="space-y-1 min-w-0 pt-1 lg:pt-0 border-t border-border/70 lg:border-t-0">
            {DEPARTMENT_CONTACTS.map((dept) => (
              <div
                key={dept.id}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-0.5 rounded px-1.5 py-0.5 hover:bg-muted/55 transition-colors min-w-0 min-h-[28px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="size-5 rounded flex items-center justify-center shrink-0 bg-muted border border-border/80"
                    aria-hidden="true"
                  >
                    <Phone className="size-2.5 text-muted-foreground" />
                  </div>
                  <span className="text-[11px] font-medium text-foreground truncate">
                    {dept.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  {dept.phones.map((phone) => {
                    const cleanDigits = phone.replace(/\s+/g, '');
                    const key = `phone-${dept.id}-${cleanDigits}`;
                    const isCopied = copiedKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => void handleCopyValue(key, cleanDigits, phone)}
                        title={`${dept.label} — ${phone} (კოპირება)`}
                        className="inline-flex items-center gap-1 rounded border border-border bg-background hover:bg-muted px-1.5 py-0.5 text-[10.5px] font-mono text-foreground tabular-nums tracking-tight whitespace-nowrap cursor-pointer transition-colors leading-none"
                      >
                        <span>{phone}</span>
                        {isCopied ? (
                          <Check className="size-2.5 shrink-0" style={{ color: 'var(--status-success)' }} />
                        ) : (
                          <Copy className="size-2.5 shrink-0 text-muted-foreground" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            ფასების კატალოგი
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            ფილების ფასები ავტომატურად გამოიყენება შეკვეთების დამატებისას.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            onClick={() => openModal(null)}
            className="h-9 px-4 text-sm font-medium gap-1.5"
          >
            <Plus className="size-4" />
            <span>ახალი ფილის დამატება</span>
          </Button>
        )}
      </div>

      {/* Search & Category */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ძიება ფილის დასახელებით ან ზომით..."
            className="h-9 pl-8.5 pr-3 text-sm bg-card"
          />
        </div>
        <Select
          value={categoryFilter}
          onValueChange={(v) => setCategoryFilter(v ?? 'all')}
        >
          <SelectTrigger className="h-9 w-full sm:w-52 bg-card text-sm">
            <SelectValue placeholder="ყველა კატეგორია" />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">ყველა კატეგორია</SelectItem>
            {CATALOG_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {catalog.length === 0 ? (
        <Card className="p-10 text-center border border-border space-y-3">
          <p className="text-sm font-semibold text-foreground">ფასების კატალოგი ცარიელია</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            დაამატეთ თქვენი ფილები ან ჩატვირთეთ 22 სტანდარტული MDF ფილის სია, რომ შეკვეთების
            დამატებისას ფასები ავტომატურად შეივსოს.
          </p>
          {canEdit && (
            <Button
              type="button"
              disabled={seedingBusy}
              onClick={() => void onSeedCatalog()}
              className="h-9 px-4 text-sm font-medium gap-1.5"
            >
              <Database className="size-4" />
              <span>სტანდარტული 22 MDF ფილის ჩატვირთვა</span>
            </Button>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden border border-border py-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50 border-b border-border">
                  <TableHead className="w-[56px] py-2.5 px-4 text-xs font-medium text-muted-foreground">
                    #
                  </TableHead>
                  <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                    ფილა (სახელი / ზომა)
                  </TableHead>
                  <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                    კატეგორია
                  </TableHead>
                  <TableHead className="py-2.5 px-4 text-right text-xs font-medium text-muted-foreground">
                    ერთეულის ფასი (₾)
                  </TableHead>
                  {canEdit && (
                    <TableHead className="w-[56px] py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                      <span className="sr-only">მოქმედება</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((item, idx) => (
                  <TableRow key={item.id} className="border-b border-border hover:bg-muted/35">
                    <TableCell className="py-2.5 px-4 text-xs text-muted-foreground tabular-nums">
                      {idx + 1}
                    </TableCell>
                    <TableCell className="py-2.5 px-4 text-sm font-medium text-foreground">
                      {item.name}
                    </TableCell>
                    <TableCell className="py-2.5 px-4 text-xs text-muted-foreground">
                      {item.category}
                    </TableCell>
                    <TableCell
                      className="py-2.5 px-4 text-right text-sm font-semibold tabular-nums"
                      style={{ color: 'var(--status-success)' }}
                    >
                      {formatGel(item.price)}
                    </TableCell>
                    {canEdit && (
                      <TableCell className="py-2.5 px-3 text-right">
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
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem
                              onClick={() => openModal(item)}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <Pencil className="size-3.5" />
                              <span>რედაქტირება</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setItemToDelete(item)}
                              className="cursor-pointer gap-2 text-xs font-medium"
                            >
                              <Trash2 className="size-3.5" />
                              <span>წაშლა</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {/* Add / Edit Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
            <DialogTitle className="text-base font-semibold">
              {editing ? 'ფილის ფასის რედაქტირება' : 'ახალი ფილის დამატება'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="px-6 py-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cat-name" className="text-xs font-medium text-muted-foreground">
                  დასახელება და ზომა *
                </Label>
                <Input
                  id="cat-name"
                  type="text"
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="მაგ: 18მმ გოლი (2800x2100)"
                  className="h-9 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">კატეგორია</Label>
                <Select
                  value={category}
                  onValueChange={(v) => setCategory((v as CatalogCategory) || 'MDF')}
                >
                  <SelectTrigger className="h-9 w-full bg-card text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATALOG_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-price" className="text-xs font-medium text-muted-foreground">
                  ერთეულის ფასი (₾) *
                </Label>
                <Input
                  id="cat-price"
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0.00"
                  className="h-9 text-sm tabular-nums"
                />
              </div>
            </div>
            <DialogFooter className="mx-0 mb-0 px-6 py-3.5 border-t border-border bg-muted/40">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="h-9 px-4 text-sm"
              >
                გაუქმება
              </Button>
              <Button type="submit" disabled={saving} className="h-9 px-5 text-sm font-medium">
                {saving ? 'ინახება...' : 'შენახვა'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Safe Delete Confirmation */}
      <AlertDialog
        open={!!itemToDelete}
        onOpenChange={(open) => {
          if (!open) setItemToDelete(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">ფილის წაშლა კატალოგიდან</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              დარწმუნებული ხართ, რომ გსურთ წაშალოთ{' '}
              <strong className="text-foreground">{itemToDelete?.name}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (itemToDelete) void onDeleteItem(itemToDelete);
                setItemToDelete(null);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              დიახ, წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
