import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileUp,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildMainSiteOrderPayload,
  CncCatalogItem,
  CncPart,
  FIELD_LIMITS,
  formatGelCompact,
  MACHINING_LABELS,
  MachiningType,
  MainSiteOrderPayload,
  MainSiteSendResult,
  OrderDraft,
  OrderPriority,
  PRIORITY_LABELS,
  SHEET_SIZE_PRESETS,
  StickerInstance,
} from '../types/cnc';
import { calculatePartsAreaSqm, calculateSheetsAreaSqm } from '../lib/cadExport';
import { calculateDimensionStats, DimensionUnit } from '../lib/dimensionStats';
import { triggerOrderPrint } from '../lib/printSheet';
import {
  buildDefinitionFromCustom,
  buildStarterDrawingForBuiltIn,
  CustomStickerRecord,
  useCustomStickers,
} from '../lib/customStickerStore';
import { DimensionStatsPanel } from './DimensionStatsPanel';
import { DimensionImportModal } from './DimensionImportModal';
import { SheetNestingPanel } from './SheetNestingPanel';
import { DrawingCanvas } from './DrawingCanvas';
import { PrintableOrderSheet } from './PrintableOrderSheet';
import { StickerPicker } from './StickerPicker';
import {
  DOOR_STANDARD_FIELDS,
  ensureStandardStickerFields,
  STICKER_CATEGORIES,
  StickerCategory,
  StickerDefinition,
} from './StickerSvgs';

interface OrderFormViewProps {
  draft: OrderDraft;
  onChangeDraft: (next: OrderDraft) => void;
  onResetDraft: () => void;
  onSubmitOrder: (draft: OrderDraft, dimensionUnit?: DimensionUnit) => Promise<boolean>;
  isSubmitting: boolean;
  draftSavedLabel: string;
  catalogItems?: CncCatalogItem[];
  onSendToMainSite?: (payload: MainSiteOrderPayload) => Promise<MainSiteSendResult>;
}

export const OrderFormView: React.FC<OrderFormViewProps> = ({
  draft,
  onChangeDraft,
  onResetDraft,
  onSubmitOrder,
  isSubmitting,
  draftSavedLabel,
  catalogItems,
  onSendToMainSite,
}) => {
  const {
    customStickers,
    saveNewSticker,
    updateExistingSticker,
    deleteCustomOrOverride,
    overridesByBuiltInId,
    getVisualOverrideOrCustom,
  } = useCustomStickers();
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const [dimensionUnit, setDimensionUnit] = useState<DimensionUnit>('mm');
  const [sendingToMain, setSendingToMain] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [showExtras, setShowExtras] = useState(false);
  const [pricePerSqmInput, setPricePerSqmInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem('geodecor_cnc_price_per_sqm_v1') || '';
    } catch {
      return '';
    }
  });

  const [stickerName, setStickerName] = useState('');
  const [stickerCategory, setStickerCategory] = useState<StickerCategory>('facades');
  const [editingStickerTarget, setEditingStickerTarget] = useState<{
    id: string;
    isBuiltIn: boolean;
    name: string;
  } | null>(null);
  const [studioCanvasDims, setStudioCanvasDims] = useState<{
    widthMm: number;
    heightMm: number;
  } | null>(null);
  const [stickerFeedback, setStickerFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const stickerStudioRef = useRef<HTMLDivElement | null>(null);

  const update = <K extends keyof OrderDraft>(key: K, value: OrderDraft[K]) => {
    setValidationError(null);
    setSuccessMsg(null);
    onChangeDraft({ ...draft, [key]: value });
  };

  const partsAreaSqm = calculatePartsAreaSqm(draft.parts);
  const enteredDimStats = calculateDimensionStats(
    draft.dimensionNotes,
    draft.parts,
    dimensionUnit,
  );
  const sheetsAreaSqm = calculateSheetsAreaSqm(
    draft.sheetWidthMm,
    draft.sheetHeightMm,
    draft.sheetCount,
  );
  const parsedPricePerSqm = (() => {
    const normalized = pricePerSqmInput.replace(',', '.').trim();
    if (!normalized) return 0;
    const n = Number(normalized);
    return Number.isFinite(n) && n > 0 ? n : 0;
  })();
  const calculatedAreaTotal = parsedPricePerSqm > 0
    ? enteredDimStats.areaSqm * parsedPricePerSqm
    : 0;

  const handlePricePerSqmChange = (raw: string) => {
    setPricePerSqmInput(raw);
    try {
      if (raw.trim()) {
        window.localStorage.setItem('geodecor_cnc_price_per_sqm_v1', raw.trim());
      } else {
        window.localStorage.removeItem('geodecor_cnc_price_per_sqm_v1');
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleAddSticker = (def: StickerDefinition) => {
    if (draft.profileStickers.length >= FIELD_LIMITS.maxStickers) {
      setValidationError(`ერთ ფურცელზე მაქსიმუმ ${FIELD_LIMITS.maxStickers} ფორმა ემატება.`);
      return;
    }
    const defaultDims: Record<string, string> = {};
    def.fields.forEach((f) => {
      defaultDims[f.key] = '';
    });
    const nextItem: StickerInstance = {
      id: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      stickerId: def.id,
      label: def.name,
      note: '',
      dims: defaultDims,
      span: 'half',
    };
    update('profileStickers', [...draft.profileStickers, nextItem]);
  };

  const handleStartEditSticker = (
    def: StickerDefinition,
    isBuiltIn: boolean,
    existingCustom?: CustomStickerRecord,
  ) => {
    setShowExtras(true);
    setEditingStickerTarget({ id: def.id, isBuiltIn, name: def.name });
    setStickerName(def.name);
    setStickerCategory(def.category);
    setStickerFeedback(null);

    const saved = existingCustom || getVisualOverrideOrCustom(def.id);
    if (saved) {
      setStudioCanvasDims({ widthMm: saved.widthMm, heightMm: saved.heightMm });
      update(
        'drawingElements',
        saved.elements.map((el) => ({
          ...el,
          points: el.points.map((p) => ({ ...p })),
        })),
      );
    } else {
      const starter = buildStarterDrawingForBuiltIn(def.id, def.category);
      setStudioCanvasDims({ widthMm: starter.widthMm, heightMm: starter.heightMm });
      update('drawingElements', starter.elements);
    }

    window.setTimeout(() => {
      stickerStudioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  };

  const handleCancelStickerEdit = () => {
    setEditingStickerTarget(null);
    setStickerName('');
    setStickerCategory('facades');
    setStudioCanvasDims(null);
    setStickerFeedback(null);
  };

  const activeCanvasWidth = studioCanvasDims?.widthMm ?? draft.sheetWidthMm;
  const activeCanvasHeight = studioCanvasDims?.heightMm ?? draft.sheetHeightMm;

  const handleSaveNewCustomSticker = (alsoAddToSheet = false) => {
    if (draft.drawingElements.length === 0) {
      setStickerFeedback({
        type: 'error',
        text: 'ჯერ ნახაზზე დაამატეთ მინიმუმ ერთი ხაზი ან ფიგურა.',
      });
      return;
    }
    const cleanName = stickerName.trim() || 'ახალი ფორმა';
    const created = saveNewSticker({
      name: cleanName,
      category: stickerCategory,
      elements: draft.drawingElements,
      widthMm: activeCanvasWidth,
      heightMm: activeCanvasHeight,
    });
    setStickerFeedback({
      type: 'success',
      text: `სტიკერი „${created.name}“ შენახულია ბიბლიოთეკაში (ჩემი).`,
    });
    if (alsoAddToSheet) {
      handleAddSticker(buildDefinitionFromCustom(created));
    }
  };

  const handleUpdateTargetSticker = (alsoAddToSheet = false) => {
    if (!editingStickerTarget) return;
    if (draft.drawingElements.length === 0) {
      setStickerFeedback({
        type: 'error',
        text: 'ვიზუალის განსაახლებლად ნახაზზე მინიმუმ ერთი ფიგურა უნდა იყოს.',
      });
      return;
    }
    const updated = updateExistingSticker({
      targetId: editingStickerTarget.id,
      isBuiltIn: editingStickerTarget.isBuiltIn,
      name: stickerName.trim() || editingStickerTarget.name,
      category: stickerCategory,
      elements: draft.drawingElements,
      widthMm: activeCanvasWidth,
      heightMm: activeCanvasHeight,
    });
    setEditingStickerTarget({
      ...editingStickerTarget,
      name: updated.name || editingStickerTarget.name,
    });
    setStickerFeedback({
      type: 'success',
      text: editingStickerTarget.isBuiltIn
        ? `სტიკერის „${editingStickerTarget.name}“ ვიზუალი განახლდა.`
        : `სტიკერი „${updated.name}“ განახლდა.`,
    });
    if (alsoAddToSheet) {
      const def = editingStickerTarget.isBuiltIn
        ? {
            id: editingStickerTarget.id,
            name: editingStickerTarget.name,
            category: stickerCategory,
            viewBox: `0 0 ${activeCanvasWidth} ${activeCanvasHeight}`,
            aspectClass:
              stickerCategory === 'doors' || stickerCategory === 'glass_facades'
                ? 'h-28'
                : 'h-16',
            fields: ensureStandardStickerFields(
              stickerCategory === 'doors'
                ? [...DOOR_STANDARD_FIELDS]
                : stickerCategory === 'glass_facades'
                  ? [
                      { key: 'size', label: 'ზომა', placeholder: '2000×800', unit: 'მმ' },
                      { key: 'frame', label: 'ჩარჩო', placeholder: '70', unit: 'მმ' },
                      { key: 'qty', label: 'ცალი', placeholder: '1' },
                    ]
                  : [
                      { key: 'z0', label: 'სიღრმე', placeholder: '6', unit: 'მმ' },
                      { key: 'width', label: 'სიგანე', placeholder: '40', unit: 'მმ' },
                      { key: 'count', label: 'რაოდ.', placeholder: '1', unit: 'ც.' },
                    ],
              stickerCategory,
            ),
          }
        : buildDefinitionFromCustom(updated);
      handleAddSticker(def);
    }
  };

  const handleResetBuiltInSticker = () => {
    if (!editingStickerTarget?.isBuiltIn) return;
    deleteCustomOrOverride(editingStickerTarget.id);
    const starter = buildStarterDrawingForBuiltIn(editingStickerTarget.id, stickerCategory);
    setStudioCanvasDims({ widthMm: starter.widthMm, heightMm: starter.heightMm });
    update('drawingElements', starter.elements);
    setStickerFeedback({
      type: 'success',
      text: `„${editingStickerTarget.name}“ დაუბრუნდა საწყის ვიზუალს (შენახვამდე მხოლოდ თქვენთან).`,
    });
  };

  const addPartRow = () => {
    if (draft.parts.length >= FIELD_LIMITS.maxParts) return;
    const nextPart: CncPart = {
      id: `pt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      label: `დეტალი ${draft.parts.length + 1}`,
      widthMm: 600,
      heightMm: 400,
      qty: 1,
      note: '',
    };
    update('parts', [...draft.parts, nextPart]);
  };

  const updatePart = (id: string, patch: Partial<CncPart>) => {
    update(
      'parts',
      draft.parts.map((part) => (part.id === id ? { ...part, ...patch } : part)),
    );
  };

  const removePart = (id: string) => {
    update(
      'parts',
      draft.parts.filter((part) => part.id !== id),
    );
  };

  const handleReferenceFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    update('referenceFileName', file.name.slice(0, FIELD_LIMITS.referenceFileNameMax));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setSuccessMsg(null);

    if (draft.customerName.trim().length < FIELD_LIMITS.customerNameMin) {
      setValidationError('გთხოვთ, ფურცელზე შეიყვანოთ მომხმარებლის სახელი და გვარი.');
      return;
    }
    if (!draft.material.trim()) {
      setValidationError('გთხოვთ, მიუთითოთ მასალა.');
      return;
    }
    if (
      draft.thicknessMm < FIELD_LIMITS.minThickness ||
      draft.thicknessMm > FIELD_LIMITS.maxThickness
    ) {
      setValidationError('სისქე უნდა იყოს 1-დან 200 მმ-მდე.');
      return;
    }

    const ok = await onSubmitOrder(draft, dimensionUnit);
    if (ok) {
      setSuccessMsg(
        draft.editingOrderId
          ? `შეკვეთა ${draft.editingOrderNumber} წარმატებით განახლდა.`
          : 'შეკვეთა წარმატებით შეინახა.',
      );
    }
  };

  const getPrintSheetEl = () =>
    formRef.current?.querySelector('.print-sheet') as HTMLElement | null;

  const getPrintFileName = () =>
    draft.editingOrderNumber || draft.customerName.trim() || 'geodecor-cnc-order';

  const handlePrintClick = () => {
    setPrintNotice(null);
    triggerOrderPrint(getPrintSheetEl(), getPrintFileName(), (_kind, message) => {
      setPrintNotice(message);
    });
  };

  const handleSendToMainSiteClick = async () => {
    if (!onSendToMainSite || sendingToMain) return;
    setValidationError(null);
    setSuccessMsg(null);

    if (draft.customerName.trim().length < FIELD_LIMITS.customerNameMin) {
      setValidationError('მთავარ საიტზე გასაგზავნად მიუთითეთ მომხმარებლის სახელი და გვარი.');
      return;
    }

    const dimStats = calculateDimensionStats(draft.dimensionNotes, draft.parts, dimensionUnit);
    const totalAreaSqm = dimStats.areaSqm > 0 ? dimStats.areaSqm : 0;
    const payload = buildMainSiteOrderPayload(
      {
        customerName: draft.customerName,
        customerPhone: draft.customerPhone,
        customerEmail: draft.customerEmail,
        material: draft.material,
        sheetCount: draft.sheetCount,
        cncNote: draft.cncNote,
        dimensionNotes: draft.dimensionNotes,
        description: draft.description,
        profileStickers: draft.profileStickers,
        totalAreaSqm,
        orderId: draft.editingOrderId,
        orderNumber: draft.editingOrderNumber,
      },
      catalogItems,
    );

    setSendingToMain(true);
    try {
      const res = await onSendToMainSite(payload);
      if (res.ok) {
        setSuccessMsg(
          res.updated
            ? 'მთავარ საიტზე არსებული მალული შეკვეთა განახლდა (მხოლოდ ადმინთან ჩანს — გასააქტიურებლად გადადით შეკვეთებში).'
            : 'შეკვეთა დაემატა მთავარ საიტზე (მხოლოდ ადმინთან ჩანს — ოპერატორთან და ბუღალტერთან გამოსაჩენად გააქტიურეთ შეკვეთებში).',
        );
      } else {
        setValidationError(res.error || 'მთავარ საიტზე გაგზავნა ვერ მოხერხდა.');
      }
    } catch {
      setValidationError('მთავარ საიტზე გაგზავნა ვერ მოხერხდა.');
    } finally {
      setSendingToMain(false);
    }
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-6 print:space-y-0">
      {/* Action Toolbar (Hidden when printing!) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {draft.editingOrderNumber
              ? `შეკვეთის რედაქტირება · ${draft.editingOrderNumber}`
              : 'შეკვეთის ამოსაბეჭდი ფორმა (A4)'}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">{draft.profileStickers.length} ფორმა ფურცელზე</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {draft.sheetWidthMm} × {draft.sheetHeightMm} მმ
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-foreground font-medium">
              დეტალები: {enteredDimStats.areaSqm.toFixed(2)} მ²
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              ფილები: {sheetsAreaSqm.toFixed(2)} მ²
            </span>
            {draftSavedLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{draftSavedLabel}</span>
              </>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <label
              htmlFor="cnc-price-per-sqm"
              className="text-muted-foreground font-medium whitespace-nowrap"
            >
              1 მ² ფასი:
            </label>
            <div className="inline-flex items-center h-7 px-2 bg-card border border-border rounded-md focus-within:ring-1 focus-within:ring-primary focus-within:border-primary transition-colors">
              <input
                id="cnc-price-per-sqm"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={pricePerSqmInput}
                onChange={(e) => handlePricePerSqmChange(e.target.value)}
                placeholder="0"
                className="w-16 bg-transparent text-foreground font-mono tabular-nums text-xs outline-none placeholder:text-muted-foreground/60"
              />
              <span className="text-muted-foreground pl-1 select-none">₾</span>
            </div>
            {parsedPricePerSqm > 0 && (
              <span
                className="font-mono tabular-nums text-xs font-semibold text-foreground px-2 py-1 rounded-md bg-muted border border-border"
                title={`${enteredDimStats.areaSqm.toFixed(2)} მ² × ${formatGelCompact(parsedPricePerSqm)} ₾`}
              >
                ჯამი: {formatGelCompact(calculatedAreaTotal)} ₾
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center h-8 rounded-lg border border-border bg-card divide-x divide-border overflow-hidden">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap cursor-pointer"
              title="ზომების იმპორტი Excel, CSV, TXT ფაილიდან, სურათიდან ან ტექსტიდან"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-primary" />
              <span>იმპორტი</span>
            </button>
            <button
              type="button"
              onClick={handlePrintClick}
              className="inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap cursor-pointer"
              title="A4 ბლანკის ამობეჭდვა ან PDF-ად შენახვა"
            >
              <Printer className="w-3.5 h-3.5 text-muted-foreground" />
              <span>ამობეჭდვა</span>
            </button>
            <button
              type="button"
              onClick={onResetDraft}
              title="ფორმის გასუფთავება"
              aria-label="ფორმის გასუფთავება"
              className="inline-flex items-center justify-center h-full px-2.5 text-muted-foreground hover:text-destructive hover:bg-muted transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onSendToMainSite && (
              <button
                type="button"
                disabled={sendingToMain}
                onClick={handleSendToMainSiteClick}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg border transition-colors hover:opacity-90 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: 'var(--status-success-bg)',
                  borderColor: 'var(--status-success-border)',
                  color: 'var(--status-success)',
                }}
                title="გააგზავნე მთავარი საიტის შეკვეთებში (მხოლოდ ადმინთან გამოჩნდება გააქტიურებამდე)"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingToMain ? 'იგზავნება...' : 'გაგზავნა'}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 disabled:opacity-60 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'ინახება...' : 'შენახვა'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banners */}
      {validationError && (
        <div
          role="alert"
          className="no-print px-4 py-3 text-sm border rounded-lg"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger)',
          }}
        >
          {validationError}
        </div>
      )}
      {printNotice && (
        <div
          className="no-print px-4 py-2.5 text-xs border rounded-lg flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--primary-subtle)',
            borderColor: 'var(--primary-soft-border)',
            color: 'var(--nav-active-text)',
          }}
        >
          <span>{printNotice}</span>
          <button
            type="button"
            onClick={() => setPrintNotice(null)}
            className="hover:opacity-75 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div
          className="no-print px-4 py-3 text-sm border rounded-lg flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-success-bg)',
            borderColor: 'var(--status-success-border)',
            color: 'var(--status-success)',
          }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Split: Printable A4 Sheet (left/center) + Sticker Picker Library (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start print:block print:space-y-0">
        <div className="xl:col-span-8 space-y-4 print:w-full print:space-y-0">
          <PrintableOrderSheet
            draft={draft}
            onChange={onChangeDraft}
            catalogItems={catalogItems}
            dimensionUnit={dimensionUnit}
            onOpenImport={() => setImportModalOpen(true)}
          />

          {/* Live Dimension Statistics outside A4 (hidden on print!) */}
          <DimensionStatsPanel
            dimensionNotes={draft.dimensionNotes}
            parts={draft.parts}
            sheetWidthMm={draft.sheetWidthMm}
            sheetHeightMm={draft.sheetHeightMm}
            sheetCount={draft.sheetCount}
            unit={dimensionUnit}
            onUnitChange={setDimensionUnit}
          />

          {/* Auto Sheet Nesting / Cut Layout (hidden on print!) */}
          <SheetNestingPanel
            dimensionNotes={draft.dimensionNotes}
            parts={draft.parts}
            sheetWidthMm={draft.sheetWidthMm}
            sheetHeightMm={draft.sheetHeightMm}
            sheetCount={draft.sheetCount}
            materialName={draft.material}
            unit={dimensionUnit}
            onUnitChange={setDimensionUnit}
            onApplySheetCount={(nextCount) =>
              onChangeDraft({ ...draft, sheetCount: nextCount })
            }
            onSheetDimsChange={(widthMm, heightMm) =>
              onChangeDraft({ ...draft, sheetWidthMm: widthMm, sheetHeightMm: heightMm })
            }
          />

          {/* Optional Collapsible Advanced Section (Hidden on print!) */}
          <div className="no-print bg-card border border-border rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowExtras((prev) => !prev)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
            >
              <span>
                დამატებითი პარამეტრები, დეტალების ცხრილი და თავისუფალი ნახაზი
                {draft.parts.length > 0 || draft.drawingElements.length > 0
                  ? ` (${draft.parts.length} დეტალი · ${draft.drawingElements.length} ხაზი)`
                  : ''}
              </span>
              {showExtras ? (
                <ChevronUp className="w-4 h-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              )}
            </button>

            {showExtras && (
              <div className="p-5 border-t border-border space-y-6">
                {/* Extra metadata fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label className="block text-muted-foreground font-medium mb-1">ელ. ფოსტა</label>
                    <input
                      type="email"
                      value={draft.customerEmail}
                      onChange={(e) => update('customerEmail', e.target.value)}
                      placeholder="client@example.ge"
                      className="w-full px-3 py-2 bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-muted-foreground font-medium mb-1">დამუშავება</label>
                    <select
                      value={draft.machiningType}
                      onChange={(e) => update('machiningType', e.target.value as MachiningType)}
                      className="w-full px-3 py-2 bg-background text-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                    >
                      {(Object.keys(MACHINING_LABELS) as MachiningType[]).map((k) => (
                        <option key={k} value={k} className="bg-popover text-popover-foreground">
                          {MACHINING_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-muted-foreground font-medium mb-1">პრიორიტეტი</label>
                    <select
                      value={draft.priority}
                      onChange={(e) => update('priority', e.target.value as OrderPriority)}
                      className="w-full px-3 py-2 bg-background text-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                    >
                      {(Object.keys(PRIORITY_LABELS) as OrderPriority[]).map((k) => (
                        <option key={k} value={k} className="bg-popover text-popover-foreground">
                          {PRIORITY_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-muted-foreground font-medium mb-1">სასურველი ვადა</label>
                    <input
                      type="date"
                      value={draft.dueDate}
                      onChange={(e) => update('dueDate', e.target.value)}
                      className="w-full px-3 py-2 bg-background text-foreground border border-input rounded-md font-mono focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                {/* Sheet Dimensions */}
                <div className="flex flex-wrap items-end gap-3 text-xs">
                  <div>
                    <label className="block text-muted-foreground font-medium mb-1">
                      ფილის ზომა (მმ)
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {SHEET_SIZE_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            onChangeDraft({
                              ...draft,
                              sheetWidthMm: p.width,
                              sheetHeightMm: p.height,
                            })
                          }
                          className={`px-2 py-1.5 font-mono tabular-nums rounded-md border text-[11px] cursor-pointer transition-colors ${
                            draft.sheetWidthMm === p.width && draft.sheetHeightMm === p.height
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'
                          }`}
                        >
                          {p.width}×{p.height}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 border border-dashed border-input hover:border-primary rounded-md cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
                    <FileUp className="w-3.5 h-3.5 text-primary" />
                    <span className="truncate max-w-[180px]">
                      {draft.referenceFileName || 'DXF/SVG/PDF ფაილი'}
                    </span>
                    <input
                      type="file"
                      accept=".dxf,.svg,.pdf,.ai,.cdr,.dwg,.png,.jpg"
                      onChange={handleReferenceFile}
                      className="sr-only"
                    />
                  </label>
                </div>

                {/* Cut-List Parts */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      დეტალების ზომები ({partsAreaSqm} მ²)
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setImportModalOpen(true)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        იმპორტი
                      </button>
                      <button
                        type="button"
                        onClick={addPartRow}
                        disabled={draft.parts.length >= FIELD_LIMITS.maxParts}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        დამატება
                      </button>
                    </div>
                  </div>
                  {draft.parts.length > 0 && (
                    <div className="border border-border rounded-lg overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-border text-muted-foreground bg-muted/40">
                            <th className="py-2 px-3">დასახელება</th>
                            <th className="py-2 px-2 w-20 text-right">სიგანე</th>
                            <th className="py-2 px-2 w-20 text-right">სიგრძე</th>
                            <th className="py-2 px-2 w-16 text-right">რაოდ.</th>
                            <th className="py-2 px-2">შენიშვნა</th>
                            <th className="py-2 px-2 w-8" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {draft.parts.map((part) => (
                            <tr key={part.id}>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={part.label}
                                  onChange={(e) => updatePart(part.id, { label: e.target.value })}
                                  className="w-full px-2 py-1 bg-transparent text-foreground rounded border border-transparent hover:border-input focus:border-primary focus:bg-background focus:outline-none"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="number"
                                  value={part.widthMm}
                                  onChange={(e) =>
                                    updatePart(part.id, {
                                      widthMm: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-full px-2 py-1 bg-transparent text-foreground font-mono tabular-nums text-right rounded border border-transparent hover:border-input focus:border-primary focus:bg-background focus:outline-none"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="number"
                                  value={part.heightMm}
                                  onChange={(e) =>
                                    updatePart(part.id, {
                                      heightMm: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-full px-2 py-1 bg-transparent text-foreground font-mono tabular-nums text-right rounded border border-transparent hover:border-input focus:border-primary focus:bg-background focus:outline-none"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="number"
                                  value={part.qty}
                                  onChange={(e) =>
                                    updatePart(part.id, {
                                      qty: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-full px-2 py-1 bg-transparent text-foreground font-mono tabular-nums text-right rounded border border-transparent hover:border-input focus:border-primary focus:bg-background focus:outline-none"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  value={part.note}
                                  onChange={(e) => updatePart(part.id, { note: e.target.value })}
                                  className="w-full px-2 py-1 bg-transparent text-foreground rounded border border-transparent hover:border-input focus:border-primary focus:bg-background focus:outline-none"
                                />
                              </td>
                              <td className="p-1.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => removePart(part.id)}
                                  className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Extra Description */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    დამატებითი აღწერა
                  </label>
                  <textarea
                    rows={2}
                    maxLength={FIELD_LIMITS.descriptionMax}
                    value={draft.description}
                    onChange={(e) => update('description', e.target.value)}
                    placeholder="ტექნიკური შენიშვნები ოპერატორისთვის..."
                    className="w-full px-3 py-2 text-xs bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                  />
                </div>

                {/* Freehand CAD Canvas & Sticker Studio */}
                <div ref={stickerStudioRef} className="space-y-3">
                  <div className="bg-muted/40 border border-border rounded-lg p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        {editingStickerTarget ? (
                          <>
                            <Pencil className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span>
                              სტიკერის რედაქტირება: {editingStickerTarget.name}
                            </span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span>ახალი სტიკერის შექმნა / დახაზვა</span>
                          </>
                        )}
                      </div>

                      {editingStickerTarget && (
                        <button
                          type="button"
                          onClick={handleCancelStickerEdit}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          გაუქმება
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                      <input
                        type="text"
                        maxLength={48}
                        value={stickerName}
                        onChange={(e) => {
                          setStickerName(e.target.value);
                          setStickerFeedback(null);
                        }}
                        placeholder="სტიკერის დასახელება (მაგ: ტალღოვანი კვეთა #2)"
                        className="sm:col-span-6 px-3 py-1.5 bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                      />
                      <select
                        value={stickerCategory}
                        onChange={(e) => setStickerCategory(e.target.value as StickerCategory)}
                        className="sm:col-span-3 px-2.5 py-1.5 bg-background text-foreground border border-input rounded-md focus:outline-none focus:border-primary"
                      >
                        {STICKER_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id} className="bg-popover text-popover-foreground">
                            {cat.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const dims =
                            stickerCategory === 'doors' || stickerCategory === 'glass_facades'
                              ? { widthMm: 1000, heightMm: 2000 }
                              : { widthMm: 1200, heightMm: 400 };
                          setStudioCanvasDims(dims);
                          setStickerFeedback(null);
                        }}
                        className="sm:col-span-3 px-2.5 py-1.5 bg-card border border-border hover:border-primary text-muted-foreground hover:text-foreground rounded-md text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                        title="დაფის პროპორციის მორგება არჩეულ კატეგორიაზე"
                      >
                        დაფა: {activeCanvasWidth}×{activeCanvasHeight}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {editingStickerTarget ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleUpdateTargetSticker(false)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            არსებულის განახლება
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveNewCustomSticker(false)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-foreground bg-card border border-border hover:bg-muted rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            შენახვა ახალ სტიკერად
                          </button>
                          {editingStickerTarget.isBuiltIn &&
                            overridesByBuiltInId[editingStickerTarget.id] && (
                              <button
                                type="button"
                                onClick={handleResetBuiltInSticker}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--status-warn-bg)',
                                  borderColor: 'var(--status-warn-border)',
                                  color: 'var(--status-warn)',
                                }}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                საწყისი ვიზუალის დაბრუნება
                              </button>
                            )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveNewCustomSticker(false)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            შენახვა ახალ სტიკერად
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveNewCustomSticker(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-foreground bg-card border border-border hover:bg-muted rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            შენახვა და დამატება ფურცელზე
                          </button>
                        </>
                      )}
                    </div>

                    {stickerFeedback && (
                      <p
                        className="text-[11px] font-medium"
                        style={{
                          color:
                            stickerFeedback.type === 'error'
                              ? 'var(--status-danger)'
                              : 'var(--status-success)',
                        }}
                      >
                        {stickerFeedback.text}
                      </p>
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground">
                    დახაზეთ ფორმა ქვემოთ (მართკუთხედი, წრე, ხაზი ან თავისუფალი კალამი) — შენახვის შემდეგ ის მაშინვე გამოჩნდება მარჯვენა ბიბლიოთეკაში. არსებული სტიკერის შესაცვლელად დააჭირეთ მასზე ფანქრის ღილაკს.
                  </p>

                  <DrawingCanvas
                    sheetWidthMm={activeCanvasWidth}
                    sheetHeightMm={activeCanvasHeight}
                    elements={draft.drawingElements}
                    customShapes={[
                      ...customStickers,
                      ...Object.values(overridesByBuiltInId),
                    ]}
                    onChange={(els) => {
                      setStickerFeedback(null);
                      update('drawingElements', els);
                    }}
                    title={
                      stickerName.trim() ||
                      draft.editingOrderNumber ||
                      draft.customerName ||
                      'GeoDecor-CNC'
                    }
                    compact
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Sticker Library Panel (Hidden when printing!) */}
        <div className="no-print xl:col-span-4 xl:sticky xl:top-20">
          <StickerPicker
            onAddSticker={handleAddSticker}
            onEditSticker={handleStartEditSticker}
            disabled={draft.profileStickers.length >= FIELD_LIMITS.maxStickers}
            count={draft.profileStickers.length}
            maxCount={FIELD_LIMITS.maxStickers}
          />
        </div>
      </div>
      <DimensionImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        defaultUnit={dimensionUnit}
        existingNotesCount={draft.dimensionNotes.length}
        existingPartsCount={draft.parts.length}
        stickers={draft.profileStickers}
        onDefaultUnitChange={setDimensionUnit}
        onImportNotes={(notes, mode) => {
          const next =
            mode === 'replace'
              ? notes.slice(0, FIELD_LIMITS.maxDimensionNotes)
              : [...draft.dimensionNotes, ...notes].slice(0, FIELD_LIMITS.maxDimensionNotes);
          update('dimensionNotes', next);
          setSuccessMsg(`ბლანკში დაემატა ${notes.length} ზომა (ლოკალურად — შენახვამდე მხოლოდ თქვენთან).`);
        }}
        onImportParts={(incomingParts, mode) => {
          const valid = incomingParts.filter((p): p is CncPart => p !== null);
          const next =
            mode === 'replace'
              ? valid.slice(0, FIELD_LIMITS.maxParts)
              : [...draft.parts, ...valid].slice(0, FIELD_LIMITS.maxParts);
          update('parts', next);
          setShowExtras(true);
          setSuccessMsg(`დეტალების ცხრილში დაემატა ${valid.length} დეტალი (ლოკალურად).`);
        }}
      />
    </form>
  );
};
