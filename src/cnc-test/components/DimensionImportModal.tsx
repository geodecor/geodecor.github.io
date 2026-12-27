import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { auth } from '../../firebase';
import { FIELD_LIMITS, StickerInstance } from '../types/cnc';
import { DimensionUnit } from '../lib/dimensionStats';
import {
  convertRowToMm,
  formatRowAsDimensionNote,
  ImportedDimensionRow,
  importedRowToPart,
  parseFreeTextDimensions,
  parseSpreadsheetFile,
  prepareFileForOcr,
} from '../lib/dimensionImport';

type ImportSourceTab = 'file' | 'image' | 'text';
type ImportTarget = 'notes' | 'parts';
type ImportMode = 'append' | 'replace';

interface DimensionImportModalProps {
  open: boolean;
  onClose: () => void;
  defaultUnit: DimensionUnit;
  existingNotesCount: number;
  existingPartsCount: number;
  stickers: StickerInstance[];
  onImportNotes: (notes: string[], mode: ImportMode, detectedUnit?: DimensionUnit) => void;
  onImportParts: (
    parts: ReturnType<typeof importedRowToPart>[],
    mode: ImportMode,
  ) => void;
  onDefaultUnitChange?: (unit: DimensionUnit) => void;
  initialTab?: ImportSourceTab;
}

const UNIT_LABELS: Record<DimensionUnit, string> = {
  mm: 'მმ',
  cm: 'სმ',
  m: 'მ',
};

function calcRowAreaSqm(row: ImportedDimensionRow): number {
  const wMm = convertRowToMm(row.length, row.unit);
  const hMm = convertRowToMm(row.width, row.unit);
  const qty = Math.max(1, Math.round(Number(row.qty) || 1));
  if (wMm <= 0 || hMm <= 0) return 0;
  return (wMm / 1000) * (hMm / 1000) * qty;
}

export const DimensionImportModal: React.FC<DimensionImportModalProps> = ({
  open,
  onClose,
  defaultUnit,
  existingNotesCount,
  existingPartsCount,
  stickers,
  onImportNotes,
  onImportParts,
  onDefaultUnitChange,
  initialTab = 'file',
}) => {
  const [sourceTab, setSourceTab] = useState<ImportSourceTab>(initialTab);
  const [target, setTarget] = useState<ImportTarget>('notes');
  const [mode, setMode] = useState<ImportMode>('append');
  const [selectedRef, setSelectedRef] = useState<number | null>(null);
  const [unit, setUnit] = useState<DimensionUnit>(defaultUnit);
  const [rows, setRows] = useState<ImportedDimensionRow[]>([]);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [loadedFile, setLoadedFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSourceTab(initialTab);
    setUnit(defaultUnit);
    setError(null);
    setWarning(null);
  }, [open, initialTab, defaultUnit]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  // Allow pasting screenshots/images directly with Ctrl+V when the modal is open on the image tab
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            setSourceTab('image');
            void handleImageFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const handleSpreadsheetFile = async (file: File, sheetOverride?: string) => {
    setBusy(true);
    setError(null);
    setWarning(null);
    try {
      const result = await parseSpreadsheetFile(file, unit, sheetOverride);
      setLoadedFile(file);
      setSheetNames(result.sheetNames);
      setActiveSheet(result.activeSheet);
      setRows(result.rows);
      setUnit(result.detectedUnit);
      if (result.warnings.length > 0) {
        setWarning(result.warnings.join(' '));
      }
      // If file contains > 20 rows and fits parts table better, gently suggest parts target
      if (result.rows.length > FIELD_LIMITS.maxDimensionNotes && result.rows.length <= FIELD_LIMITS.maxParts) {
        setTarget('parts');
      }
    } catch {
      setError('ფაილის წაკითხვა ვერ მოხერხდა. შეამოწმეთ Excel/CSV/TXT ფორმატი.');
    } finally {
      setBusy(false);
    }
  };

  const handleImageFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setWarning(null);
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
      setImagePreviewUrl(null);
    }
    if (file.type.startsWith('image/')) {
      setImagePreviewUrl(URL.createObjectURL(file));
    }

    try {
      const user = auth.currentUser;
      if (!user) {
        setError('სურათიდან ამოსაკითხად გთხოვთ შეხვიდეთ ადმინის ანგარიშით.');
        return;
      }
      const idToken = await user.getIdToken();
      const { mimeType, base64Data } = await prepareFileForOcr(file);

      const response = await fetch('/api/extract-dimensions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          mimeType,
          base64Data,
          defaultUnit: unit,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        detectedUnit?: DimensionUnit;
        items?: Array<{
          length: number;
          width: number;
          qty: number;
          unit: DimensionUnit;
          label: string;
        }>;
        warnings?: string;
      };

      if (!response.ok) {
        setError(payload.error || 'სურათიდან ზომების ამოკითხვა ვერ მოხერხდა.');
        return;
      }

      const detectedUnit = payload.detectedUnit || unit;
      setUnit(detectedUnit);

      const nextRows: ImportedDimensionRow[] = (payload.items || []).map((item, idx) => ({
        id: `ocr_${Date.now().toString(36)}_${idx}`,
        selected: true,
        length: String(item.length),
        width: item.width > 0 ? String(item.width) : '',
        qty: String(Math.max(1, item.qty || 1)),
        unit: item.unit || detectedUnit,
        label: item.label || '',
      }));

      setRows(nextRows);
      if (payload.warnings) {
        setWarning(payload.warnings);
      } else if (nextRows.length === 0) {
        setWarning('სურათზე ზომები ვერ მოიძებნა. სცადეთ უფრო მკაფიო ფოტო.');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'სურათის დამუშავება ვერ მოხერხდა.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleParseText = () => {
    setError(null);
    setWarning(null);
    const parsed = parseFreeTextDimensions(pasteText, unit);
    setRows(parsed);
    if (parsed.length === 0) {
      setWarning('ჩასმულ ტექსტში ზომები ვერ მოიძებნა (მაგ.: 1200×600 = 4 ც.).');
    }
  };

  const handleUnitBulkChange = (nextUnit: DimensionUnit) => {
    setUnit(nextUnit);
    setRows((prev) => prev.map((r) => ({ ...r, unit: nextUnit })));
  };

  const updateRow = (id: string, patch: Partial<ImportedDimensionRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const addEmptyRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `man_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        selected: true,
        length: '',
        width: '',
        qty: '1',
        unit,
        label: '',
      },
    ]);
  };

  const selectedRows = useMemo(
    () => rows.filter((r) => r.selected && Number(r.length.replace(',', '.')) > 0),
    [rows],
  );

  const summary = useMemo(() => {
    let pieces = 0;
    let areaSqm = 0;
    selectedRows.forEach((r) => {
      pieces += Math.max(1, Math.round(Number(r.qty) || 1));
      areaSqm += calcRowAreaSqm(r);
    });
    return { count: selectedRows.length, pieces, areaSqm };
  }, [selectedRows]);

  const maxSlots = target === 'notes' ? FIELD_LIMITS.maxDimensionNotes : FIELD_LIMITS.maxParts;
  const currentCount = target === 'notes' ? existingNotesCount : existingPartsCount;
  const availableSlots = mode === 'replace' ? maxSlots : Math.max(0, maxSlots - currentCount);
  const willOverflow = selectedRows.length > availableSlots;

  const handleConfirmImport = () => {
    if (selectedRows.length === 0 || availableSlots === 0) return;
    const toApply = selectedRows.slice(0, availableSlots);

    if (target === 'notes') {
      const formatted = toApply.map((row) => formatRowAsDimensionNote(row, selectedRef));
      onImportNotes(formatted, mode, unit);
      if (onDefaultUnitChange) {
        onDefaultUnitChange(unit);
      }
    } else {
      const parts = toApply
        .map((row, idx) => importedRowToPart(row, idx))
        .filter((p): p is NonNullable<typeof p> => p !== null);
      if (parts.length === 0) {
        setError('დეტალების ცხრილში დასამატებლად საჭიროა სიგრძე და სიგანე.');
        return;
      }
      onImportParts(parts, mode);
    }
    onClose();
  };

  const allChecked = rows.length > 0 && rows.every((r) => r.selected);

  if (!open) return null;

  return createPortal(
    <div
      className="no-print fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ზომების იმპორტი"
        className="w-full max-w-3xl max-h-[92vh] bg-card text-foreground border border-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">
              ზომების იმპორტი
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Excel / CSV / TXT ფაილი, სურათი (ფოტო/სქრინშოტი) ან ჩასმული ტექსტი — შენახვამდე მხოლოდ ლოკალურად
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md cursor-pointer shrink-0"
            aria-label="დახურვა"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Tabs */}
        <div className="px-4 pt-3 pb-2 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-muted border border-border">
            <button
              type="button"
              onClick={() => {
                setSourceTab('file');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                sourceTab === 'file'
                  ? 'bg-card text-foreground shadow-sm border border-border/70'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel / ფაილი
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('image');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                sourceTab === 'image'
                  ? 'bg-card text-foreground shadow-sm border border-border/70'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              სურათი / PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('text');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                sourceTab === 'text'
                  ? 'bg-card text-foreground shadow-sm border border-border/70'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              ტექსტის ჩასმა
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-muted-foreground">ერთეული:</span>
            <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5">
              {(['mm', 'cm', 'm'] as DimensionUnit[]).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => handleUnitBulkChange(u)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    unit === u
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {UNIT_LABELS[u]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
          {/* Source Dropzone / Input */}
          {sourceTab === 'file' && (
            <div className="space-y-2">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleSpreadsheetFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border border-dashed rounded-lg px-4 py-5 text-center cursor-pointer transition-colors ${
                  isDragOver
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-primary bg-muted/30'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,.txt"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleSpreadsheetFile(file);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
                {busy ? (
                  <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    ფაილი მუშავდება...
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Upload className="w-5 h-5 mx-auto text-primary" />
                    <p className="text-xs font-medium text-foreground">
                      {loadedFile ? loadedFile.name : 'აირჩიეთ ან გადმოათრიეთ Excel / CSV / TXT ფაილი'}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      სვეტები: სიგრძე, სიგანე, რაოდენობა (ან ზომები ერთ სვეტში — 1200×600)
                    </p>
                  </div>
                )}
              </div>

              {sheetNames.length > 1 && loadedFile && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">ფურცელი:</span>
                  <select
                    value={activeSheet}
                    onChange={(e) => void handleSpreadsheetFile(loadedFile, e.target.value)}
                    className="px-2.5 py-1 bg-background border border-input rounded-md text-xs text-foreground"
                  >
                    {sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {sourceTab === 'image' && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImageFile(file);
                }}
                onClick={() => !busy && imageInputRef.current?.click()}
                className={`${imagePreviewUrl ? 'sm:col-span-8' : 'sm:col-span-12'} border border-dashed rounded-lg px-4 py-5 text-center cursor-pointer transition-colors flex flex-col items-center justify-center ${
                  isDragOver
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-primary bg-muted/30'
                }`}
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImageFile(file);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
                {busy ? (
                  <div className="inline-flex items-center gap-2 text-xs text-foreground font-medium">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    სურათიდან ზომები იკითხება...
                  </div>
                ) : (
                  <div className="space-y-1">
                    <ImageIcon className="w-5 h-5 mx-auto text-primary" />
                    <p className="text-xs font-medium text-foreground">
                      ატვირთეთ ფოტო / სქრინშოტი / PDF ან ჩასვით Ctrl+V-ით
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      მუშაობს ხელით დაწერილ ჩანაწერებზე, WhatsApp ფოტოებზე და ცხრილებზე
                    </p>
                  </div>
                )}
              </div>

              {imagePreviewUrl && (
                <div className="sm:col-span-4 border border-border rounded-lg bg-muted/30 overflow-hidden flex items-center justify-center max-h-36">
                  <img
                    src={imagePreviewUrl}
                    alt="ატვირთული სურათი"
                    className="max-h-36 w-full object-contain"
                  />
                </div>
              )}
            </div>
          )}

          {sourceTab === 'text' && (
            <div className="space-y-2">
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'მაგალითად:\n1200×600 - 4 ც.\n2000x800 კარი = 2\n720×450 3'}
                className="w-full px-3 py-2 text-xs font-mono bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-lg focus:outline-none focus:border-primary"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleParseText}
                  disabled={!pasteText.trim()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  ზომების ამოცნობა
                </button>
              </div>
            </div>
          )}

          {/* Error / Warning */}
          {error && (
            <div
              className="px-3 py-2 rounded-lg border text-xs flex items-start gap-2"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {warning && (
            <div
              className="px-3 py-2 rounded-lg border text-xs flex items-start gap-2"
              style={{
                backgroundColor: 'var(--status-warn-bg)',
                borderColor: 'var(--status-warn-border)',
                color: 'var(--status-warn)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          )}

          {/* Preview Table */}
          {rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground">
                    ამოცნობილი ზომები ({summary.count}/{rows.length})
                  </span>
                  <span className="text-muted-foreground font-mono tabular-nums text-[11px]">
                    {summary.pieces} ც. · {summary.areaSqm.toFixed(2)} მ²
                  </span>
                </div>
                <button
                  type="button"
                  onClick={addEmptyRow}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  ხაზის დამატება
                </button>
              </div>

              <div className="border border-border rounded-lg overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-muted/95 backdrop-blur-sm border-b border-border text-muted-foreground z-10">
                    <tr>
                      <th className="py-1.5 px-2 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          onChange={(e) =>
                            setRows((prev) => prev.map((r) => ({ ...r, selected: e.target.checked })))
                          }
                          aria-label="ყველას მონიშვნა"
                          className="cursor-pointer"
                        />
                      </th>
                      <th className="py-1.5 px-2 min-w-[110px]">დასახელება</th>
                      <th className="py-1.5 px-2 w-20 text-right">სიგრძე</th>
                      <th className="py-1.5 px-2 w-20 text-right">სიგანე</th>
                      <th className="py-1.5 px-2 w-16 text-right">რაოდ.</th>
                      <th className="py-1.5 px-2 w-16">ერთ.</th>
                      <th className="py-1.5 px-2 w-16 text-right">მ²</th>
                      <th className="py-1.5 px-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {rows.map((row) => {
                      const rowArea = calcRowAreaSqm(row);
                      return (
                        <tr key={row.id} className={row.selected ? '' : 'opacity-45'}>
                          <td className="px-2 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) => updateRow(row.id, { selected: e.target.checked })}
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="px-1.5 py-1">
                            <input
                              type="text"
                              value={row.label}
                              onChange={(e) => updateRow(row.id, { label: e.target.value })}
                              placeholder="სახელი / შენიშვნა"
                              className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-input focus:border-primary focus:bg-background rounded text-xs focus:outline-none"
                            />
                          </td>
                          <td className="px-1.5 py-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.length}
                              onChange={(e) => updateRow(row.id, { length: e.target.value })}
                              className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-input focus:border-primary focus:bg-background rounded text-xs font-mono tabular-nums text-right focus:outline-none"
                            />
                          </td>
                          <td className="px-1.5 py-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.width}
                              onChange={(e) => updateRow(row.id, { width: e.target.value })}
                              placeholder="—"
                              className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-input focus:border-primary focus:bg-background rounded text-xs font-mono tabular-nums text-right focus:outline-none"
                            />
                          </td>
                          <td className="px-1.5 py-1">
                            <input
                              type="number"
                              min={1}
                              max={10000}
                              value={row.qty}
                              onChange={(e) => updateRow(row.id, { qty: e.target.value })}
                              className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-input focus:border-primary focus:bg-background rounded text-xs font-mono tabular-nums text-right focus:outline-none"
                            />
                          </td>
                          <td className="px-1.5 py-1">
                            <select
                              value={row.unit}
                              onChange={(e) =>
                                updateRow(row.id, { unit: e.target.value as DimensionUnit })
                              }
                              className="w-full px-1 py-1 bg-transparent border border-transparent hover:border-input focus:border-primary focus:bg-background rounded text-[11px] focus:outline-none cursor-pointer"
                            >
                              <option value="mm">მმ</option>
                              <option value="cm">სმ</option>
                              <option value="m">მ</option>
                            </select>
                          </td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-[11px] text-muted-foreground">
                            {rowArea > 0 ? rowArea.toFixed(2) : '—'}
                          </td>
                          <td className="px-1.5 py-1 text-right">
                            <button
                              type="button"
                              onClick={() => removeRow(row.id)}
                              className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                              title="წაშლა"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Destination Options */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">სად დაემატოს:</span>
                  <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => setTarget('notes')}
                      className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        target === 'notes'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      A4 ზომებში ({availableSlots === 0 && target === 'notes' ? 'სავსეა' : `${existingNotesCount}/${FIELD_LIMITS.maxDimensionNotes}`})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTarget('parts')}
                      className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        target === 'parts'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      დეტალების ცხრილში ({existingPartsCount}/{FIELD_LIMITS.maxParts})
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">რეჟიმი:</span>
                  <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => setMode('append')}
                      className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        mode === 'append'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      დამატება
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('replace')}
                      className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        mode === 'replace'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      ჩანაცვლება
                    </button>
                  </div>
                </div>

                {target === 'notes' && stickers.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">ფიგურა:</span>
                    <select
                      value={selectedRef ?? ''}
                      onChange={(e) =>
                        setSelectedRef(e.target.value ? Number(e.target.value) : null)
                      }
                      className="px-2 py-1 bg-background border border-input rounded-md text-[11px] text-foreground cursor-pointer"
                    >
                      <option value="">ზოგადი</option>
                      {stickers.map((stk, i) => (
                        <option key={stk.id} value={i + 1}>
                          #{i + 1} · {stk.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {willOverflow && (
                <p
                  className="text-[11px] font-medium"
                  style={{ color: 'var(--status-warn)' }}
                >
                  არჩეულია {selectedRows.length} ხაზი, მაგრამ ადგილია მხოლოდ {availableSlots} ({target === 'notes' ? 'მაქს. 20 A4 ხაზი — შეგიძლიათ აირჩიოთ „დეტალების ცხრილი“ ან „ჩანაცვლება“' : 'მაქს. 25 დეტალი'}).
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-muted-foreground">
            {rows.length > 0
              ? `ბლანკში დაემატება: ${Math.min(selectedRows.length, availableSlots)} ხაზი`
              : 'აირჩიეთ ფაილი, სურათი ან ჩასვით ტექსტი'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded-md border border-border bg-card hover:bg-muted text-xs font-medium text-foreground cursor-pointer"
            >
              დახურვა
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={selectedRows.length === 0 || availableSlots === 0 || busy}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              ბლანკში გადატანა
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
