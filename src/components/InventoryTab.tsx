import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  FileSpreadsheet,
  Minus,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  clampNum,
  clampStr,
  type InventoryItemDoc,
  type RequisitionItemDoc,
  type ToolType,
} from '../types';
import { getNowFormatted } from '../utils/format';
import { parseInventoryExcelFile, type ParsedInventoryRow } from '../utils/excelImport';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

interface ToolPayload {
  type: ToolType;
  toolId: string;
  code: string;
  name: string;
  specs: string;
  qty: number;
  minQty: number;
}

interface InventoryTabProps {
  inventory: InventoryItemDoc[];
  requisitions: RequisitionItemDoc[];
  onAdjustQty: (item: InventoryItemDoc, newQty: number) => Promise<void>;
  onAddTool: (data: ToolPayload) => Promise<void>;
  onUpdateTool: (existing: InventoryItemDoc, data: ToolPayload) => Promise<void>;
  onDeleteTool: (item: InventoryItemDoc) => Promise<void>;
  onAddRequisition: (tool: InventoryItemDoc, qty: number) => Promise<void>;
  onUpdateRequisitionQty: (req: RequisitionItemDoc, qty: number) => Promise<void>;
  onDeleteRequisition: (req: RequisitionItemDoc) => Promise<void>;
  onClearRequisitions: () => Promise<void>;
  onImportExcelInventory: (
    rows: ParsedInventoryRow[],
    mode: 'merge' | 'replace'
  ) => Promise<void>;
  onToast: (text: string, type?: 'info' | 'success' | 'warning') => void;
  seedingBusy: boolean;
}

export const InventoryTab: React.FC<InventoryTabProps> = ({
  inventory,
  requisitions,
  onAdjustQty,
  onAddTool,
  onUpdateTool,
  onDeleteTool,
  onAddRequisition,
  onUpdateRequisitionQty,
  onDeleteRequisition,
  onClearRequisitions,
  onImportExcelInventory,
  onToast,
  seedingBusy,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTool, setEditingTool] = useState<InventoryItemDoc | null>(null);
  const [toolToDelete, setToolToDelete] = useState<InventoryItemDoc | null>(null);
  const [confirmClearReq, setConfirmClearReq] = useState(false);

  const [type, setType] = useState<ToolType>('bit');
  const [toolId, setToolId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [specs, setSpecs] = useState('');
  const [qty, setQty] = useState('5');
  const [minQty, setMinQty] = useState('3');
  const [saving, setSaving] = useState(false);

  // Excel upload modal state
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelRows, setExcelRows] = useState<ParsedInventoryRow[]>([]);
  const [excelMode, setExcelMode] = useState<'merge' | 'replace'>('replace');
  const [excelParsing, setExcelParsing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedToolId, setSelectedToolId] = useState('');
  const [reqQty, setReqQty] = useState('2');

  useEffect(() => {
    if (inventory.length === 0) {
      if (selectedToolId) setSelectedToolId('');
      return;
    }
    if (!inventory.some((i) => i.id === selectedToolId)) {
      setSelectedToolId(inventory[0].id);
    }
  }, [inventory, selectedToolId]);

  const selectedTool = useMemo(
    () => inventory.find((i) => i.id === selectedToolId) || null,
    [inventory, selectedToolId]
  );

  const inventoryLabelMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of inventory) {
      map[item.id] = item.type === 'collet' ? `ცანგა · ${item.name}` : item.name;
    }
    return map;
  }, [inventory]);

  const totalRequisitionQty = useMemo(
    () => requisitions.reduce((sum, r) => sum + (Number(r.qty) || 0), 0),
    [requisitions]
  );

  const filteredInventory = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inventory;
    return inventory.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        i.toolId.toLowerCase().includes(q) ||
        i.specs.toLowerCase().includes(q)
    );
  }, [inventory, search]);

  const bits = useMemo(
    () => filteredInventory.filter((i) => i.type === 'bit'),
    [filteredInventory]
  );
  const collets = useMemo(
    () => filteredInventory.filter((i) => i.type === 'collet'),
    [filteredInventory]
  );

  const openToolModal = (existing: InventoryItemDoc | null = null) => {
    setEditingTool(existing);
    if (existing) {
      setType(existing.type);
      setToolId(existing.toolId);
      setCode(existing.code);
      setName(existing.name);
      setSpecs(existing.specs);
      setQty(String(existing.qty));
      setMinQty(String(existing.minQty));
    } else {
      setType('bit');
      setToolId('');
      setCode('');
      setName('');
      setSpecs('');
      setQty('5');
      setMinQty('3');
    }
    setModalOpen(true);
  };

  const handleSaveTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = clampStr(name, 200);
    if (!cleanName) return;

    const payload: ToolPayload = {
      type,
      toolId: clampStr(toolId, 40),
      code: clampStr(code, 60),
      name: cleanName,
      specs: clampStr(specs, 300),
      qty: clampNum(Number(qty), 0, 100000),
      minQty: clampNum(Number(minQty), 0, 100000),
    };

    setSaving(true);
    try {
      if (editingTool) {
        await onUpdateTool(editingTool, payload);
      } else {
        await onAddTool(payload);
      }
      setModalOpen(false);
      setEditingTool(null);
    } catch (err) {
      console.error('Save tool failed:', err);
      onToast(
        editingTool ? 'ინსტრუმენტის განახლება ვერ მოხერხდა' : 'ინსტრუმენტის დამატება ვერ მოხერხდა',
        'warning'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setExcelParsing(true);
    setExcelFileName(file.name);
    try {
      const parsed = await parseInventoryExcelFile(file);
      if (parsed.length === 0) {
        setExcelRows([]);
        onToast(
          'ფაილში სვეტები ვერ მოიძებნა (საჭიროა „ფრეზები“ / „რაოდენობა“ ან „ცანგები“)',
          'warning'
        );
      } else {
        setExcelRows(parsed);
      }
    } catch (err) {
      console.error('Excel parse failed:', err);
      setExcelRows([]);
      onToast('Excel ფაილის წაკითხვა ვერ მოხერხდა', 'warning');
    } finally {
      setExcelParsing(false);
    }
  };

  const handleConfirmExcelImport = async () => {
    if (excelRows.length === 0 || seedingBusy) return;
    try {
      await onImportExcelInventory(excelRows, excelMode);
      setExcelModalOpen(false);
      setExcelRows([]);
      setExcelFileName('');
    } catch (err) {
      console.error('Excel import failed:', err);
      onToast('მონაცემების ბაზაში გადატანა ვერ მოხერხდა', 'warning');
    }
  };

  const handleCopyRequisition = async () => {
    if (requisitions.length === 0) {
      onToast('გამოსაწერი სია ცარიელია!', 'warning');
      return;
    }
    const text = [
      `GEODECOR CNC — გამოსაწერი ფრეზებისა და ცანგების სია (${getNowFormatted()}):`,
      '--------------------------------------------------',
      ...requisitions.map(
        (r, i) =>
          `${i + 1}. ${r.name} | COD: ${r.code || '—'} | ID: ${r.toolId || '—'} — ${r.qty} ცალი`
      ),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      onToast('გამოსაწერი სია დაკოპირდა!', 'success');
    } catch {
      onToast('კოპირება ვერ მოხერხდა ბრაუზერის შეზღუდვის გამო', 'warning');
    }
  };

  const handlePrintRequisition = () => {
    if (requisitions.length === 0) {
      onToast('გამოსაწერი სია ცარიელია!', 'warning');
      return;
    }
    window.print();
  };

  const renderTable = (items: InventoryItemDoc[], emptyText: string) => (
    <Card className="overflow-hidden border border-border py-0">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50 border-b border-border">
              <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                დასახელება
              </TableHead>
              <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                COD / ID
              </TableHead>
              <TableHead className="py-2.5 px-4 text-center text-xs font-medium text-muted-foreground">
                სტატუსი
              </TableHead>
              <TableHead className="py-2.5 px-4 text-center text-xs font-medium text-muted-foreground">
                რაოდენობა
              </TableHead>
              <TableHead className="py-2.5 px-4 text-xs font-medium text-muted-foreground">
                ბოლო ცვლილება
              </TableHead>
              <TableHead className="w-[56px] py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                <span className="sr-only">მოქმედება</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                  {emptyText}
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <InventoryRow
                  key={item.id}
                  item={item}
                  onAdjustQty={onAdjustQty}
                  onEdit={() => openToolModal(item)}
                  onRequestDelete={() => setToolToDelete(item)}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
  );

  const excelPreviewBits = useMemo(
    () => excelRows.filter((r) => r.type === 'bit').length,
    [excelRows]
  );
  const excelPreviewCollets = useMemo(
    () => excelRows.filter((r) => r.type === 'collet').length,
    [excelRows]
  );

  return (
    <section className="space-y-6">
      <div className="space-y-6 print:hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            მარაგი — ფრეზები და ცანგები
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            ინსტრუმენტების ნაშთების მართვა და გამოსაწერი სიის მომზადება
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setExcelRows([]);
              setExcelFileName('');
              setExcelMode(inventory.length > 0 ? 'merge' : 'replace');
              setExcelModalOpen(true);
            }}
            className="h-9 px-3.5 text-sm font-medium gap-1.5"
          >
            <FileSpreadsheet className="size-4" />
            <span>Excel-დან იმპორტი</span>
          </Button>
          <Button
            type="button"
            onClick={() => openToolModal(null)}
            className="h-9 px-4 text-sm font-medium gap-1.5"
          >
            <Plus className="size-4" />
            <span>ინსტრუმენტის დამატება</span>
          </Button>
        </div>
      </div>

      {inventory.length === 0 ? (
        <Card className="p-10 text-center border border-border space-y-3">
          <p className="text-sm font-semibold text-foreground">მარაგის სია ცარიელია</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            დაამატეთ ფრეზები და ცანგები ხელით ან ატვირთეთ `.xlsx` ფაილი.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button
              type="button"
              onClick={() => openToolModal(null)}
              className="h-9 px-4 text-sm font-medium gap-1.5"
            >
              <Plus className="size-4" />
              <span>ინსტრუმენტის დამატება</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExcelRows([]);
                setExcelFileName('');
                setExcelMode('replace');
                setExcelModalOpen(true);
              }}
              className="h-9 px-4 text-sm font-medium gap-1.5"
            >
              <Upload className="size-4" />
              <span>Excel ფაილის ატვირთვა</span>
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <div className="relative max-w-sm">
            <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ძიება ფრეზის სახელით, COD-ით ან ID-ით..."
              className="h-9 pl-8.5 pr-3 text-sm bg-card"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-foreground">ფრეზები</h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {bits.length} სახეობა
              </span>
            </div>
            {renderTable(bits, 'ფრეზები არ მოიძებნა')}
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-foreground">ცანგები</h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {collets.length} ზომა
              </span>
            </div>
            {renderTable(collets, 'ცანგები არ მოიძებნა')}
          </div>
        </>
      )}

      {/* Requisition List */}
      <Card className="p-5 border border-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3.5">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              გამოსაწერი ფრეზებისა და ცანგების სია
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              აირჩიეთ სახელით — COD და ID ავტომატურად ივსება
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={requisitions.length === 0}
              onClick={() => setConfirmClearReq(true)}
              className="h-8 px-3 text-xs"
            >
              გასუფთავება
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={requisitions.length === 0}
              onClick={handlePrintRequisition}
              className="h-8 px-3 text-xs font-medium gap-1.5"
            >
              <Printer className="size-3.5" />
              <span>ბეჭდვა</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleCopyRequisition()}
              className="h-8 px-3 text-xs font-medium gap-1.5"
            >
              <Copy className="size-3.5" />
              <span>სიის კოპირება</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-5 space-y-1">
            <Label className="text-xs font-medium text-muted-foreground">დასახელება</Label>
            <Select
              value={selectedToolId}
              items={inventoryLabelMap}
              disabled={inventory.length === 0}
              onValueChange={(v) => setSelectedToolId(v ?? '')}
            >
              <SelectTrigger className="h-9 w-full bg-card text-sm">
                <SelectValue placeholder="აირჩიეთ ინსტრუმენტი">
                  {(val) => inventoryLabelMap[String(val ?? '')] || 'აირჩიეთ ინსტრუმენტი'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {inventory.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.type === 'collet' ? `ცანგა · ${item.name}` : item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="sm:col-span-2 space-y-1">
            <Label className="text-xs font-medium text-muted-foreground">COD</Label>
            <Input
              type="text"
              readOnly
              value={selectedTool?.code || '—'}
              className="h-9 text-xs bg-muted tabular-nums"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <Label className="text-xs font-medium text-muted-foreground">ID</Label>
            <Input
              type="text"
              readOnly
              value={selectedTool?.toolId || '—'}
              className="h-9 text-xs bg-muted tabular-nums"
            />
          </div>

          <div className="sm:col-span-1 space-y-1">
            <Label className="text-xs font-medium text-muted-foreground">ცალი</Label>
            <Input
              type="number"
              min={1}
              max={10000}
              value={reqQty}
              onMouseDown={(e) => {
                e.currentTarget.focus();
                e.currentTarget.select();
              }}
              onFocus={(e) => e.currentTarget.select()}
              onMouseUp={(e) => e.preventDefault()}
              onChange={(e) => setReqQty(e.target.value)}
              className="h-9 text-sm text-center tabular-nums"
            />
          </div>

          <div className="sm:col-span-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!selectedTool}
              onClick={() => {
                if (!selectedTool) return;
                void onAddRequisition(selectedTool, clampNum(Number(reqQty), 1, 10000));
              }}
              className="w-full h-9 text-xs font-medium gap-1.5"
            >
              <Plus className="size-3.5" />
              <span>დამატება</span>
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50 border-b border-border">
                <TableHead className="py-2.5 px-3.5 text-xs font-medium text-muted-foreground">
                  დასახელება
                </TableHead>
                <TableHead className="py-2.5 px-3.5 text-xs font-medium text-muted-foreground">
                  COD
                </TableHead>
                <TableHead className="py-2.5 px-3.5 text-xs font-medium text-muted-foreground">
                  ID
                </TableHead>
                <TableHead className="py-2.5 px-3.5 text-center text-xs font-medium text-muted-foreground">
                  რაოდენობა
                </TableHead>
                <TableHead className="w-[56px] py-2.5 px-3 text-right text-xs font-medium text-muted-foreground">
                  <span className="sr-only">წაშლა</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requisitions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">
                    სია ცარიელია — აირჩიეთ ფრეზი ან ცანგა ზემოთ და დააჭირეთ „დამატება“-ს
                  </TableCell>
                </TableRow>
              ) : (
                requisitions.map((row) => (
                  <RequisitionRow
                    key={row.id}
                    row={row}
                    onUpdateQty={onUpdateRequisitionQty}
                    onDelete={onDeleteRequisition}
                  />
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Add / Edit Inventory Tool Dialog */}
      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          setModalOpen(open);
          if (!open) setEditingTool(null);
        }}
      >
        <DialogContent className="sm:max-w-lg p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
            <DialogTitle className="text-base font-semibold">
              {editingTool ? 'ინსტრუმენტის რედაქტირება' : 'ახალი ფრეზის / ცანგის დამატება'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTool}>
            <div className="px-6 py-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">კატეგორია *</Label>
                  <Select
                    value={type}
                    items={{ bit: 'ფრეზი', collet: 'ცანგა' }}
                    onValueChange={(v) => {
                      const nextType = (v as ToolType) || 'bit';
                      setType(nextType);
                      if (!editingTool) {
                        setMinQty(nextType === 'collet' ? '0' : '3');
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 w-full bg-card text-sm">
                      <SelectValue>
                        {(val) => (val === 'collet' ? 'ცანგა' : 'ფრეზი')}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bit">ფრეზი</SelectItem>
                      <SelectItem value="collet">ცანგა</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">COD</Label>
                  <Input
                    type="text"
                    maxLength={60}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="3AST3.20"
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">ID</Label>
                  <Input
                    type="text"
                    maxLength={40}
                    value={toolId}
                    onChange={(e) => setToolId(e.target.value)}
                    placeholder="SU538"
                    className="h-9 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">
                  {type === 'collet' ? 'ცანგის ზომა / დასახელება *' : 'ინსტრუმენტის დასახელება *'}
                </Label>
                <Input
                  type="text"
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={type === 'collet' ? 'მაგ: 13x14' : 'მაგ: 5005-2'}
                  className="h-9 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">მახასიათებლები</Label>
                <Input
                  type="text"
                  maxLength={300}
                  value={specs}
                  onChange={(e) => setSpecs(e.target.value)}
                  placeholder="სურვილისამებრ — შენიშვნა ან ზომა"
                  className="h-9 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    რაოდენობა *
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    required
                    value={qty}
                    onMouseDown={(e) => {
                      e.currentTarget.focus();
                      e.currentTarget.select();
                    }}
                    onFocus={(e) => e.currentTarget.select()}
                    onMouseUp={(e) => e.preventDefault()}
                    onChange={(e) => setQty(e.target.value)}
                    className="h-9 text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-muted-foreground">
                    მინიმალური ზღვარი
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    required
                    value={minQty}
                    onMouseDown={(e) => {
                      e.currentTarget.focus();
                      e.currentTarget.select();
                    }}
                    onFocus={(e) => e.currentTarget.select()}
                    onMouseUp={(e) => e.preventDefault()}
                    onChange={(e) => setMinQty(e.target.value)}
                    className="h-9 text-sm tabular-nums"
                  />
                </div>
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
                {saving ? 'ინახება...' : editingTool ? 'შენახვა' : 'დამატება'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Excel Upload / Import Dialog */}
      <Dialog open={excelModalOpen} onOpenChange={setExcelModalOpen}>
        <DialogContent className="sm:max-w-2xl p-0 gap-0">
          <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
            <DialogTitle className="text-base font-semibold">
              Excel ფაილიდან მარაგის იმპორტი
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              მხარდაჭერილია `.xlsx`, `.xls` და `.csv` ფაილები (ავტომატურად კითხულობს „ფრეზები /
              რაოდენობა / COD / ID“ და „ცანგები / ცანგის ზომები“ ცხრილებს).
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-5 space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleExcelFileChange(e)}
              className="hidden"
            />

            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-5 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-center sm:text-left">
                <div className="text-sm font-medium text-foreground">
                  {excelFileName ? excelFileName : 'აირჩიეთ Excel ფაილი კომპიუტერიდან'}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {excelParsing
                    ? 'იკითხება ფაილი...'
                    : excelRows.length > 0
                      ? `ნაპოვნია ${excelPreviewBits} ფრეზი და ${excelPreviewCollets} ცანგა`
                      : 'ატვირთვამდე შეგიძლიათ გადაამოწმოთ წაკითხული ცხრილი'}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={excelParsing || seedingBusy}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-4 text-xs font-medium gap-1.5 shrink-0"
              >
                <Upload className="size-3.5" />
                <span>{excelFileName ? 'სხვა ფაილის არჩევა' : 'ფაილის არჩევა'}</span>
              </Button>
            </div>

            {excelRows.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="excel-import-mode"
                      checked={excelMode === 'merge'}
                      onChange={() => setExcelMode('merge')}
                    />
                    <span>არსებულს დაემატოს / განახლდეს რაოდენობები</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="excel-import-mode"
                      checked={excelMode === 'replace'}
                      onChange={() => setExcelMode('replace')}
                    />
                    <span className="text-destructive font-medium">
                      მთლიანი მარაგის ჩანაცვლება ამ ფაილით
                    </span>
                  </label>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 hover:bg-muted/50 border-b border-border">
                        <TableHead className="py-2 px-3 text-xs">ტიპი</TableHead>
                        <TableHead className="py-2 px-3 text-xs">დასახელება</TableHead>
                        <TableHead className="py-2 px-3 text-xs text-center">რაოდენობა</TableHead>
                        <TableHead className="py-2 px-3 text-xs">COD</TableHead>
                        <TableHead className="py-2 px-3 text-xs">ID</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {excelRows.map((row, idx) => (
                        <TableRow key={`${row.type}-${row.name}-${idx}`} className="border-b border-border">
                          <TableCell className="py-1.5 px-3 text-xs text-muted-foreground">
                            {row.type === 'bit' ? 'ფრეზი' : 'ცანგა'}
                          </TableCell>
                          <TableCell className="py-1.5 px-3 text-xs font-medium text-foreground">
                            {row.name}
                          </TableCell>
                          <TableCell className="py-1.5 px-3 text-xs text-center tabular-nums font-semibold">
                            {row.qty}
                          </TableCell>
                          <TableCell className="py-1.5 px-3 text-xs text-muted-foreground tabular-nums">
                            {row.code || '—'}
                          </TableCell>
                          <TableCell className="py-1.5 px-3 text-xs text-muted-foreground tabular-nums">
                            {row.toolId || '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 px-6 py-3.5 border-t border-border bg-muted/40">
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
              disabled={excelRows.length === 0 || seedingBusy || excelParsing}
              onClick={() => void handleConfirmExcelImport()}
              className="h-9 px-5 text-sm font-medium"
            >
              {seedingBusy ? 'იტვირთება...' : `ბაზაში გადატანა (${excelRows.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Tool Confirm */}
      <AlertDialog
        open={!!toolToDelete}
        onOpenChange={(open) => {
          if (!open) setToolToDelete(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">ინსტრუმენტის წაშლა</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              დარწმუნებული ხართ, რომ გსურთ მარაგიდან წაშალოთ{' '}
              <strong className="text-foreground">{toolToDelete?.name}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (toolToDelete) void onDeleteTool(toolToDelete);
                setToolToDelete(null);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              დიახ, წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Clear Requisition Confirm */}
      <AlertDialog open={confirmClearReq} onOpenChange={setConfirmClearReq}>
        <AlertDialogContent className="sm:max-w-md p-5">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">სიის გასუფთავება</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              წაიშლება გამოსაწერი სიის ყველა ჩანაწერი ({requisitions.length}). გსურთ გაგრძელება?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 gap-2">
            <AlertDialogCancel className="h-9 px-4 text-sm">გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                void onClearRequisitions();
                setConfirmClearReq(false);
              }}
              className="h-9 px-4 text-sm font-medium"
            >
              გასუფთავება
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </div>

      {/* Black & White Print-Only Requisition Table */}
      <div className="hidden print:block bg-white text-black">
        <div className="border-b-2 border-black pb-3 mb-4 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-black tracking-tight">
              GEODECOR CNC — გამოსაწერი ფრეზებისა და ცანგების სია
            </h1>
            <p className="text-xs text-black mt-1">თარიღი: {getNowFormatted()}</p>
          </div>
          <div className="text-right text-xs text-black tabular-nums">
            <div>პოზიცია: {requisitions.length}</div>
            <div className="font-semibold">სულ რაოდენობა: {totalRequisitionQty} ცალი</div>
          </div>
        </div>

        <table className="w-full border-collapse border border-black text-black bg-white text-xs">
          <thead>
            <tr className="bg-neutral-100">
              <th className="border border-black py-2 px-2.5 text-center font-bold w-10">№</th>
              <th className="border border-black py-2 px-3 text-left font-bold">დასახელება</th>
              <th className="border border-black py-2 px-3 text-left font-bold">COD</th>
              <th className="border border-black py-2 px-3 text-left font-bold">ID</th>
              <th className="border border-black py-2 px-3 text-center font-bold w-24">
                რაოდენობა
              </th>
            </tr>
          </thead>
          <tbody>
            {requisitions.map((row, idx) => (
              <tr key={row.id}>
                <td className="border border-black py-2 px-2.5 text-center tabular-nums">
                  {idx + 1}
                </td>
                <td className="border border-black py-2 px-3 font-semibold">{row.name}</td>
                <td className="border border-black py-2 px-3 tabular-nums">{row.code || '—'}</td>
                <td className="border border-black py-2 px-3 tabular-nums">
                  {row.toolId || '—'}
                </td>
                <td className="border border-black py-2 px-3 text-center font-bold tabular-nums">
                  {row.qty} ცალი
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-neutral-100 font-bold">
              <td colSpan={4} className="border border-black py-2 px-3 text-right">
                სულ გამოსაწერი:
              </td>
              <td className="border border-black py-2 px-3 text-center tabular-nums">
                {totalRequisitionQty} ცალი
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
};

const InventoryRow: React.FC<{
  item: InventoryItemDoc;
  onAdjustQty: (item: InventoryItemDoc, newQty: number) => Promise<void>;
  onEdit: () => void;
  onRequestDelete: () => void;
}> = ({ item, onAdjustQty, onEdit, onRequestDelete }) => {
  const [draft, setDraft] = useState(String(item.qty));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(String(item.qty));
  }, [item.qty]);

  const adjustSafely = async (nextQty: number) => {
    const clean = clampNum(nextQty, 0, 100000);
    if (busy || clean === item.qty) return;
    setBusy(true);
    try {
      await onAdjustQty(item, clean);
    } finally {
      setBusy(false);
    }
  };

  const commit = () => {
    const next = clampNum(Number(draft), 0, 100000);
    if (next !== item.qty) void adjustSafely(next);
  };

  const isLow = item.minQty > 0 && item.qty <= item.minQty;
  const statusText = item.qty === 0 ? 'ამოწურულია' : isLow ? 'დაბალი ნაშთი' : 'მარაგშია';
  const statusColor =
    item.qty === 0
      ? 'var(--status-danger)'
      : isLow
        ? 'var(--status-warn)'
        : 'var(--status-success)';

  return (
    <TableRow className="border-b border-border hover:bg-muted/35">
      <TableCell className="py-2.5 px-4 align-top whitespace-normal">
        <div className="text-sm font-medium text-foreground">{item.name}</div>
        {item.specs && <div className="text-xs text-muted-foreground mt-0.5">{item.specs}</div>}
      </TableCell>
      <TableCell className="py-2.5 px-4 align-top">
        <div className="text-xs font-semibold text-foreground tabular-nums">
          {item.code || '—'}
        </div>
        <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
          {item.toolId || '—'}
        </div>
      </TableCell>
      <TableCell className="py-2.5 px-4 align-top text-center">
        <span className="text-xs font-semibold" style={{ color: statusColor }}>
          {statusText}
        </span>
      </TableCell>
      <TableCell className="py-2.5 px-4 align-top text-center">
        <div className="inline-flex items-center gap-1 rounded-md border border-border bg-card p-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy || item.qty <= 0}
            onClick={() => void adjustSafely(Math.max(0, item.qty - 1))}
            className="size-7"
            aria-label="შემცირება"
          >
            <Minus className="size-3.5" />
          </Button>
          <input
            type="number"
            min={0}
            disabled={busy}
            value={draft}
            onMouseDown={(e) => {
              e.currentTarget.focus();
              e.currentTarget.select();
            }}
            onFocus={(e) => e.currentTarget.select()}
            onMouseUp={(e) => e.preventDefault()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
            }}
            className="w-12 bg-transparent text-center text-sm font-semibold text-foreground outline-none tabular-nums"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy}
            onClick={() => void adjustSafely(item.qty + 1)}
            className="size-7"
            aria-label="გაზრდა"
          >
            <Plus className="size-3.5" />
          </Button>
        </div>
      </TableCell>
      <TableCell className="py-2.5 px-4 align-top text-xs text-muted-foreground tabular-nums">
        <div>{item.updatedAtText}</div>
        <div className="text-[11px] opacity-80 mt-0.5">{item.updatedBy}</div>
      </TableCell>
      <TableCell className="py-2.5 px-3 align-top text-right">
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
            <DropdownMenuItem onClick={onEdit} className="cursor-pointer gap-2 text-xs font-medium">
              <Pencil className="size-3.5" />
              <span>რედაქტირება</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={onRequestDelete}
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
};

const RequisitionRow: React.FC<{
  row: RequisitionItemDoc;
  onUpdateQty: (req: RequisitionItemDoc, qty: number) => Promise<void>;
  onDelete: (req: RequisitionItemDoc) => Promise<void>;
}> = ({ row, onUpdateQty, onDelete }) => {
  const [draft, setDraft] = useState(String(row.qty));

  useEffect(() => {
    setDraft(String(row.qty));
  }, [row.qty]);

  const commit = () => {
    const next = clampNum(Number(draft), 1, 10000);
    if (next !== row.qty) void onUpdateQty(row, next);
  };

  return (
    <TableRow className="border-b border-border">
      <TableCell className="py-2.5 px-3.5 text-sm font-medium text-foreground">{row.name}</TableCell>
      <TableCell className="py-2.5 px-3.5 text-xs font-medium tabular-nums">
        {row.code || '—'}
      </TableCell>
      <TableCell className="py-2.5 px-3.5 text-xs text-muted-foreground tabular-nums">
        {row.toolId || '—'}
      </TableCell>
      <TableCell className="py-2.5 px-3.5 text-center">
        <Input
          type="number"
          min={1}
          value={draft}
          onMouseDown={(e) => {
            e.currentTarget.focus();
            e.currentTarget.select();
          }}
          onFocus={(e) => e.currentTarget.select()}
          onMouseUp={(e) => e.preventDefault()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
          className="w-16 h-8 mx-auto text-center text-xs font-semibold tabular-nums"
        />
      </TableCell>
      <TableCell className="py-2.5 px-3 text-right">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => void onDelete(row)}
          title="წაშლა"
          className="size-8 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </TableCell>
    </TableRow>
  );
};
