import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, ArrowLeft } from 'lucide-react';
import {
  CncCatalogItem,
  CncOrder,
  CncPart,
  DrawingElement,
  EMPTY_DRAFT,
  FIELD_LIMITS,
  MainSiteOrderPayload,
  MainSiteSendResult,
  OrderDraft,
  OrderStatus,
  StickerInstance,
} from './types/cnc';
import {
  calculateSheetsAreaSqm,
  generateOrderNumber,
} from './lib/cadExport';
import { calculateDimensionStats, DimensionUnit } from './lib/dimensionStats';
import { CustomStickerProvider } from './lib/customStickerStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OrderFormView } from './components/OrderFormView';
import { OrdersView } from './components/OrdersView';
import { PhotosView } from './components/PhotosView';

type AppTab = 'new' | 'orders' | 'photos';

const DRAFT_STORAGE_KEY = 'geodecor_cnc_draft_v1';
const ORDERS_STORAGE_KEY = 'geodecor_cnc_orders_v1';

function loadSavedOrders(): CncOrder[] {
  try {
    const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CncOrder[]) : [];
  } catch {
    return [];
  }
}

function saveOrders(nextOrders: CncOrder[]): void {
  try {
    localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(nextOrders));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeParts(parts: CncPart[]): CncPart[] {
  return parts.slice(0, FIELD_LIMITS.maxParts).map((part) => ({
    id: String(part.id || `pt_${Date.now()}`).slice(0, 64),
    label: String(part.label || 'დეტალი').trim().slice(0, FIELD_LIMITS.partLabelMax),
    widthMm: Math.min(6000, Math.max(1, Math.round(Number(part.widthMm) || 1))),
    heightMm: Math.min(6000, Math.max(1, Math.round(Number(part.heightMm) || 1))),
    qty: Math.min(1000, Math.max(1, Math.round(Number(part.qty) || 1))),
    note: String(part.note || '').trim().slice(0, FIELD_LIMITS.partNoteMax),
  }));
}

function sanitizeDrawingElements(elements: DrawingElement[]): DrawingElement[] {
  return elements.slice(0, FIELD_LIMITS.maxDrawingElements).map((el) => ({
    id: String(el.id || `el_${Date.now()}`).slice(0, 64),
    type: el.type,
    layer: el.layer,
    x1: Math.min(10000, Math.max(-10000, Number(el.x1) || 0)),
    y1: Math.min(10000, Math.max(-10000, Number(el.y1) || 0)),
    x2: Math.min(10000, Math.max(-10000, Number(el.x2) || 0)),
    y2: Math.min(10000, Math.max(-10000, Number(el.y2) || 0)),
    text: String(el.text || '').slice(0, FIELD_LIMITS.maxTextAnnotation),
    points: (Array.isArray(el.points) ? el.points : [])
      .slice(0, FIELD_LIMITS.maxFreehandPoints)
      .map((p) => ({
        x: Math.min(10000, Math.max(-10000, Number(p.x) || 0)),
        y: Math.min(10000, Math.max(-10000, Number(p.y) || 0)),
      })),
  }));
}

function sanitizeDimensionNotes(notes: string[]): string[] {
  return (Array.isArray(notes) ? notes : [])
    .slice(0, FIELD_LIMITS.maxDimensionNotes)
    .map((n) => String(n || '').trim().slice(0, FIELD_LIMITS.dimensionNoteMax))
    .filter((n) => n.length > 0);
}

function sanitizeStickers(stickers: StickerInstance[]): StickerInstance[] {
  return (Array.isArray(stickers) ? stickers : [])
    .slice(0, FIELD_LIMITS.maxStickers)
    .map((item) => {
      const cleanDims: Record<string, string> = {};
      if (item.dims && typeof item.dims === 'object') {
        Object.entries(item.dims)
          .slice(0, 8)
          .forEach(([k, v]) => {
            cleanDims[String(k).slice(0, 24)] = String(v ?? '').slice(0, 32);
          });
      }
      return {
        id: String(item.id || `stk_${Date.now()}`).slice(0, 64),
        stickerId: String(item.stickerId || 'concave_wave').slice(0, 64),
        label: String(item.label || '').trim().slice(0, FIELD_LIMITS.stickerLabelMax),
        note: String(item.note || '').trim().slice(0, FIELD_LIMITS.stickerNoteMax),
        dims: cleanDims,
        span: item.span === 'full' ? 'full' : 'half',
      };
    });
}

function loadSavedDraft(): OrderDraft {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return EMPTY_DRAFT;
    const parsed = JSON.parse(raw) as Partial<OrderDraft>;
    return {
      ...EMPTY_DRAFT,
      ...parsed,
      dimensionNotes: Array.isArray(parsed.dimensionNotes) ? parsed.dimensionNotes : [],
      parts: Array.isArray(parsed.parts) ? parsed.parts : [],
      profileStickers: Array.isArray(parsed.profileStickers) ? parsed.profileStickers : [],
      drawingElements: Array.isArray(parsed.drawingElements) ? parsed.drawingElements : [],
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

interface CncTestAppProps {
  onBack?: () => void;
  catalogItems?: CncCatalogItem[];
  onSendToMainSite?: (payload: MainSiteOrderPayload) => Promise<MainSiteSendResult>;
  embedded?: boolean;
}

function CncTestShell({
  onBack,
  catalogItems,
  onSendToMainSite,
  embedded = false,
}: CncTestAppProps) {
  const [activeTab, setActiveTab] = useState<AppTab>('new');
  const [orders, setOrders] = useState<CncOrder[]>(() => loadSavedOrders());
  const [draft, setDraft] = useState<OrderDraft>(() => loadSavedDraft());
  const [draftSavedLabel, setDraftSavedLabel] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  // Scope A4 landscape @page and print rules exclusively while /cnc-test is mounted
  useEffect(() => {
    document.documentElement.setAttribute('data-cnc-test-active', 'true');
    const styleId = 'cnc-test-page-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.textContent = '@media print { @page { size: A4 landscape; margin: 5mm; } }';
      document.head.appendChild(styleEl);
    }
    return () => {
      document.documentElement.removeAttribute('data-cnc-test-active');
      document.getElementById(styleId)?.remove();
    };
  }, []);

  // Save draft to localStorage (debounced)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
        setDraftSavedLabel('მონახაზი შენახულია');
      } catch {
        // Ignore storage errors
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const handleSubmitOrder = async (
    currentDraft: OrderDraft,
    dimensionUnit: DimensionUnit = 'mm',
  ): Promise<boolean> => {
    setIsSubmitting(true);
    const safeParts = sanitizeParts(currentDraft.parts);
    const safeDrawing = sanitizeDrawingElements(currentDraft.drawingElements);
    const safeDimNotes = sanitizeDimensionNotes(currentDraft.dimensionNotes);
    const safeStickers = sanitizeStickers(currentDraft.profileStickers);
    const safeCncNote = currentDraft.cncNote.trim().slice(0, FIELD_LIMITS.cncNoteMax);
    const safeMaterial = currentDraft.material.trim().slice(0, FIELD_LIMITS.materialMax) || 'MDF (უმი)';
    const safeWidth = Math.min(6000, Math.max(100, Math.round(currentDraft.sheetWidthMm)));
    const safeHeight = Math.min(6000, Math.max(100, Math.round(currentDraft.sheetHeightMm)));
    const safeThickness = Math.min(200, Math.max(1, Number(currentDraft.thicknessMm) || 18));
    const safeCount = Math.min(500, Math.max(1, Math.round(currentDraft.sheetCount)));
    const safeDueDate = /^\d{4}-\d{2}-\d{2}$/.test(currentDraft.dueDate)
      ? currentDraft.dueDate
      : '';

    const enteredDimArea = calculateDimensionStats(safeDimNotes, safeParts, dimensionUnit).areaSqm;
    const totalAreaSqm =
      enteredDimArea > 0
        ? Number(enteredDimArea.toFixed(3))
        : calculateSheetsAreaSqm(safeWidth, safeHeight, safeCount);

    const now = Date.now();
    try {
      if (currentDraft.editingOrderId) {
        const nextOrders = orders.map((item) =>
          item.id === currentDraft.editingOrderId
            ? {
                ...item,
                customerName: currentDraft.customerName.trim().slice(0, FIELD_LIMITS.customerNameMax),
                customerPhone: currentDraft.customerPhone.trim().slice(0, FIELD_LIMITS.customerPhoneMax),
                customerEmail: currentDraft.customerEmail.trim().slice(0, FIELD_LIMITS.customerEmailMax),
                material: safeMaterial,
                thicknessMm: safeThickness,
                sheetWidthMm: safeWidth,
                sheetHeightMm: safeHeight,
                sheetCount: safeCount,
                machiningType: currentDraft.machiningType,
                priority: currentDraft.priority,
                dueDate: safeDueDate,
                cncNote: safeCncNote,
                dimensionNotes: safeDimNotes,
                description: currentDraft.description.trim().slice(0, FIELD_LIMITS.descriptionMax),
                referenceFileName: currentDraft.referenceFileName
                  .trim()
                  .slice(0, FIELD_LIMITS.referenceFileNameMax),
                parts: safeParts,
                profileStickers: safeStickers,
                drawingElements: safeDrawing,
                totalAreaSqm,
                updatedAtMs: now,
              }
            : item
        );
        setOrders(nextOrders);
        saveOrders(nextOrders);
        showToast('ok', `შეკვეთა ${currentDraft.editingOrderNumber} განახლდა.`);
      } else {
        const orderId = `ord_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        const orderNumber = generateOrderNumber();
        const newOrder: CncOrder = {
          id: orderId,
          orderNumber,
          ownerId: 'local',
          ownerEmail: '',
          customerName: currentDraft.customerName.trim().slice(0, FIELD_LIMITS.customerNameMax),
          customerPhone: currentDraft.customerPhone.trim().slice(0, FIELD_LIMITS.customerPhoneMax),
          customerEmail: currentDraft.customerEmail.trim().slice(0, FIELD_LIMITS.customerEmailMax),
          material: safeMaterial,
          thicknessMm: safeThickness,
          sheetWidthMm: safeWidth,
          sheetHeightMm: safeHeight,
          sheetCount: safeCount,
          machiningType: currentDraft.machiningType,
          priority: currentDraft.priority,
          status: 'new',
          dueDate: safeDueDate,
          cncNote: safeCncNote,
          dimensionNotes: safeDimNotes,
          description: currentDraft.description.trim().slice(0, FIELD_LIMITS.descriptionMax),
          referenceFileName: currentDraft.referenceFileName
            .trim()
            .slice(0, FIELD_LIMITS.referenceFileNameMax),
          parts: safeParts,
          profileStickers: safeStickers,
          drawingElements: safeDrawing,
          totalAreaSqm,
          templateId: currentDraft.templateId.slice(0, 128),
          createdAtMs: now,
          updatedAtMs: now,
        };
        const nextOrders = [newOrder, ...orders];
        setOrders(nextOrders);
        saveOrders(nextOrders);
        showToast('ok', `შეკვეთა ${orderNumber} შენახულია.`);
      }
      setDraft(EMPTY_DRAFT);
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore
      }
      return true;
    } catch {
      showToast('err', 'შეკვეთის შენახვა ვერ მოხერხდა.');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateStatus = async (orderId: string, status: OrderStatus) => {
    const nextOrders = orders.map((item) =>
      item.id === orderId ? { ...item, status, updatedAtMs: Date.now() } : item
    );
    setOrders(nextOrders);
    saveOrders(nextOrders);
    showToast('ok', 'სტატუსი განახლდა.');
  };

  const handleDeleteOrder = async (orderId: string) => {
    const nextOrders = orders.filter((item) => item.id !== orderId);
    setOrders(nextOrders);
    saveOrders(nextOrders);
    showToast('ok', 'შეკვეთა წაიშალა.');
  };

  const handleEditOrder = (order: CncOrder) => {
    setDraft({
      editingOrderId: order.id,
      editingOrderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerEmail: order.customerEmail,
      material: order.material,
      thicknessMm: order.thicknessMm,
      sheetWidthMm: order.sheetWidthMm,
      sheetHeightMm: order.sheetHeightMm,
      sheetCount: order.sheetCount,
      machiningType: order.machiningType,
      priority: order.priority,
      dueDate: order.dueDate,
      cncNote: order.cncNote || '',
      dimensionNotes: Array.isArray(order.dimensionNotes) ? [...order.dimensionNotes] : [],
      description: order.description,
      referenceFileName: order.referenceFileName,
      parts: order.parts.map((p) => ({ ...p })),
      profileStickers: Array.isArray(order.profileStickers)
        ? order.profileStickers.map((s) => ({ ...s, dims: { ...s.dims } }))
        : [],
      drawingElements: order.drawingElements.map((el) => ({
        ...el,
        points: el.points.map((pt) => ({ ...pt })),
      })),
      templateId: order.templateId,
    });
    setActiveTab('new');
  };

  const handleResetDraft = () => {
    setDraft(EMPTY_DRAFT);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setDraftSavedLabel('');
  };

  const navItems: { id: AppTab; label: string }[] = [
    { id: 'new', label: 'ახალი შეკვეთა' },
    { id: 'orders', label: 'შეკვეთები' },
    { id: 'photos', label: 'ფოტოები' },
  ];

  const contentBody = (
    <>
      {activeTab === 'new' && (
        <OrderFormView
          draft={draft}
          onChangeDraft={setDraft}
          onResetDraft={handleResetDraft}
          onSubmitOrder={handleSubmitOrder}
          isSubmitting={isSubmitting}
          draftSavedLabel={draftSavedLabel}
          catalogItems={catalogItems}
          onSendToMainSite={onSendToMainSite}
        />
      )}
      {activeTab === 'orders' && (
        <OrdersView
          orders={orders}
          loading={false}
          onCreateNew={() => setActiveTab('new')}
          onEditOrder={handleEditOrder}
          onUpdateStatus={handleUpdateStatus}
          onDeleteOrder={handleDeleteOrder}
          catalogItems={catalogItems}
          onSendToMainSite={onSendToMainSite}
        />
      )}
      {activeTab === 'photos' && <PhotosView />}
    </>
  );

  const toastEl = toast && (
    <div className="no-print fixed bottom-5 right-5 z-50 max-w-sm bg-popover text-popover-foreground border border-border px-4 py-3 rounded-lg flex items-center gap-2.5 text-xs font-medium shadow-lg">
      {toast.type === 'ok' ? (
        <CheckCircle2
          className="w-4 h-4 shrink-0"
          style={{ color: 'var(--status-success)' }}
        />
      ) : (
        <AlertCircle
          className="w-4 h-4 shrink-0"
          style={{ color: 'var(--status-danger)' }}
        />
      )}
      <span>{toast.text}</span>
    </div>
  );

  if (embedded) {
    return (
      <section className="cnc-test-root space-y-6 print:space-y-0">
        <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              CNC ბლანკი
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              A4 შეკვეთის ფურცლის მომზადება, კვადრატულობის დათვლა და ფილებზე ჩალაგება
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-muted border border-border self-start sm:self-auto overflow-x-auto max-w-full">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-card text-foreground shadow-sm border border-border/70'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="print:p-0">{contentBody}</div>
        {toastEl}
      </section>
    );
  }

  return (
    <div className="cnc-test-root min-h-screen flex flex-col bg-background text-foreground">
      <header className="no-print sticky top-0 z-40 bg-card border-b border-border">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className="text-base font-bold tracking-tight text-foreground whitespace-nowrap shrink-0 cursor-pointer"
            >
              GeoDecor CNC
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'nav-tab-active'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-card hover:bg-muted text-xs font-medium text-foreground whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>მთავარზე</span>
            </button>
          )}
        </div>

        <nav className="md:hidden border-t border-border px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'nav-tab-active'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {contentBody}
      </main>

      <footer className="no-print border-t border-border bg-card mt-12">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>GeoDecor CNC · ბლანკი</span>
          <span className="font-mono">A4 · SVG · AutoCAD DXF · JSON</span>
        </div>
      </footer>

      {toastEl}
    </div>
  );
}

export default function CncTestApp({
  onBack,
  catalogItems,
  onSendToMainSite,
  embedded = false,
}: CncTestAppProps) {
  return (
    <ErrorBoundary>
      <CustomStickerProvider>
        <CncTestShell
          onBack={onBack}
          catalogItems={catalogItems}
          onSendToMainSite={onSendToMainSite}
          embedded={embedded}
        />
      </CustomStickerProvider>
    </ErrorBoundary>
  );
}
