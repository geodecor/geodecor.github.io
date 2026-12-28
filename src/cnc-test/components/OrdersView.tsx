import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Eye,
  Printer,
  Search,
  Send,
  Trash2,
  X,
  Plus,
} from 'lucide-react';
import {
  buildMainSiteOrderPayload,
  CncCatalogItem,
  CncOrder,
  MACHINING_LABELS,
  MainSiteOrderPayload,
  MainSiteSendResult,
  OrderStatus,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from '../types/cnc';
import {
  buildBlueprintDxf,
  buildBlueprintSvg,
  downloadTextFile,
  exportOrdersToCsv,
} from '../lib/cadExport';
import { downloadPrintableOrderHtml, triggerOrderPrint } from '../lib/printSheet';
import { DimensionUnit } from '../lib/dimensionStats';
import { DrawingCanvas } from './DrawingCanvas';
import { DimensionStatsPanel } from './DimensionStatsPanel';
import { SheetNestingPanel } from './SheetNestingPanel';
import { PrintableOrderSheet } from './PrintableOrderSheet';

interface OrdersViewProps {
  orders: CncOrder[];
  loading: boolean;
  onCreateNew: () => void;
  onEditOrder: (order: CncOrder) => void;
  onUpdateStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onDeleteOrder: (orderId: string) => Promise<void>;
  catalogItems?: CncCatalogItem[];
  onSendToMainSite?: (payload: MainSiteOrderPayload) => Promise<MainSiteSendResult>;
}

const STATUS_COLOR: Record<OrderStatus, string> = {
  new: 'text-primary',
  review: 'text-amber-600 dark:text-amber-400',
  in_production: 'text-foreground',
  completed: 'text-emerald-600 dark:text-emerald-400',
  cancelled: 'text-destructive',
};

function formatDate(ms: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export const OrdersView: React.FC<OrdersViewProps> = ({
  orders,
  loading,
  onCreateNew,
  onEditOrder,
  onUpdateStatus,
  onDeleteOrder,
  catalogItems,
  onSendToMainSite,
}) => {
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<CncOrder | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const [sendFeedback, setSendFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [modalDimUnit, setModalDimUnit] = useState<DimensionUnit>('mm');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (order) =>
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        (order.customerPhone || '').toLowerCase().includes(q) ||
        order.material.toLowerCase().includes(q) ||
        (order.cncNote || '').toLowerCase().includes(q) ||
        order.description.toLowerCase().includes(q),
    );
  }, [orders, search]);

  const handleStatusChange = async (orderId: string, nextStatus: OrderStatus) => {
    setBusyId(orderId);
    try {
      await onUpdateStatus(orderId, nextStatus);
      setSelectedOrder((prev) =>
        prev && prev.id === orderId ? { ...prev, status: nextStatus } : prev,
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (orderId: string) => {
    setBusyId(orderId);
    try {
      await onDeleteOrder(orderId);
      setConfirmDeleteId(null);
      setSelectedOrder(null);
    } finally {
      setBusyId(null);
    }
  };

  const exportOrderJson = (order: CncOrder) => {
    downloadTextFile(
      `${order.orderNumber}.json`,
      JSON.stringify(order, null, 2),
      'application/json;charset=utf-8',
    );
  };

  const exportOrderSvg = (order: CncOrder) => {
    downloadTextFile(
      `${order.orderNumber}.svg`,
      buildBlueprintSvg(order.sheetWidthMm, order.sheetHeightMm, order.drawingElements, order.orderNumber),
      'image/svg+xml;charset=utf-8',
    );
  };

  const exportOrderDxf = (order: CncOrder) => {
    downloadTextFile(
      `${order.orderNumber}.dxf`,
      buildBlueprintDxf(order.sheetWidthMm, order.sheetHeightMm, order.drawingElements),
      'application/dxf;charset=utf-8',
    );
  };


  return (
    <div className="space-y-4 print:space-y-0">
      {/* Compact Header with Search & Actions */}
      <div className={`${selectedOrder ? 'no-print ' : ''}flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-border`}>
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            შენახული შეკვეთები
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ძებნა ნომრით, სახელით, მასალით..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-card text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-primary"
            />
          </div>

          {orders.length > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    'geodecor-cnc-orders.csv',
                    exportOrdersToCsv(filtered),
                    'text/csv;charset=utf-8',
                  )
                }
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    'geodecor-cnc-orders.json',
                    JSON.stringify(filtered, null, 2),
                    'application/json;charset=utf-8',
                  )
                }
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                JSON
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md transition-opacity whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            ახალი შეკვეთა
          </button>
        </div>
      </div>

      {/* Orders Table */}
      {loading ? (
        <div className="bg-card border border-border rounded-xl divide-y divide-border/60">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-12 px-5 flex items-center gap-4 animate-pulse">
              <div className="h-3 w-28 bg-muted rounded" />
              <div className="h-3 w-40 bg-muted rounded" />
              <div className="h-3 w-32 bg-muted/60 rounded ml-auto" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-foreground mb-1">
            {orders.length === 0
              ? 'მონაცემთა ბაზაში შეკვეთები ჯერ არ არის'
              : 'ძებნის შედეგი ცარიელია'}
          </p>
          <p className="text-xs text-muted-foreground mb-5">
            {orders.length === 0
              ? 'შექმენით პირველი CNC შეკვეთა და იგი ავტომატურად გამოჩნდება აქ.'
              : 'სცადეთ სხვა საძიებო სიტყვა.'}
          </p>
          {orders.length === 0 && (
            <button
              type="button"
              onClick={onCreateNew}
              className="px-4 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md whitespace-nowrap cursor-pointer"
            >
              პირველი შეკვეთის შექმნა
            </button>
          )}
        </div>
      ) : (
        <div className={`${selectedOrder ? 'no-print ' : ''}bg-card border border-border rounded-xl overflow-x-auto`}>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground font-medium bg-muted/40">
                <th className="py-3 px-4 whitespace-nowrap">ნომერი</th>
                <th className="py-3 px-4 whitespace-nowrap">მომხმარებელი</th>
                <th className="py-3 px-4 whitespace-nowrap">მასალა / სისქე</th>
                <th className="py-3 px-4 whitespace-nowrap">ფასი</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">ფილა</th>
                <th className="py-3 px-4 whitespace-nowrap">სტატუსი</th>
                <th className="py-3 px-4 whitespace-nowrap">თარიღი</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">ნახვა</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filtered.map((order) => (
                <tr
                  key={order.id}
                  onClick={() => setSelectedOrder(order)}
                  className="hover:bg-muted/40 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-4 font-mono tabular-nums font-medium text-foreground whitespace-nowrap">
                    {order.orderNumber}
                  </td>
                  <td className="py-3 px-4 text-foreground font-medium whitespace-nowrap">
                    {order.customerName}
                  </td>
                  <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                    {order.material} · <span className="font-mono tabular-nums">{order.thicknessMm} მმ</span>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-foreground whitespace-nowrap">
                    {order.cncNote || '—'}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-foreground">
                    {order.sheetCount}
                  </td>
                  <td className={`py-3 px-4 font-medium whitespace-nowrap ${STATUS_COLOR[order.status]}`}>
                    {STATUS_LABELS[order.status]}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-muted-foreground whitespace-nowrap">
                    {formatDate(order.createdAtMs)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedOrder(order);
                      }}
                      title="დეტალების ნახვა"
                      className="p-1.5 text-muted-foreground hover:text-primary rounded transition-colors cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Order Detail Modal — Complete Order Details matching the New Order Page */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 overflow-y-auto print:block print:static print:inset-auto print:bg-white print:p-0 print:overflow-visible"
          onClick={() => {
            setSelectedOrder(null);
            setPrintNotice(null);
            setSendFeedback(null);
          }}
        >
          <div
            ref={modalRef}
            className="w-full max-w-5xl bg-card text-foreground border border-border rounded-xl my-6 overflow-hidden shadow-xl print:bg-white print:text-black print:border-0 print:rounded-none print:my-0 print:max-w-none print:w-full print:overflow-visible print:shadow-none"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="no-print px-6 py-4 border-b border-border flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold font-mono text-foreground">
                  {selectedOrder.orderNumber}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {selectedOrder.customerName} · {selectedOrder.profileStickers.length} ფორმა ·{' '}
                  {selectedOrder.material} {selectedOrder.thicknessMm} მმ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 max-h-[76vh] overflow-y-auto print:bg-white print:p-0 print:space-y-0 print:max-h-none print:overflow-visible">
              {/* Reconstructed Printable A4 Sheet */}
              <PrintableOrderSheet
                readOnly
                orderNumber={selectedOrder.orderNumber}
                dateLabel={formatDate(selectedOrder.createdAtMs).replace(/\./g, '/')}
                draft={{
                  editingOrderId: selectedOrder.id,
                  editingOrderNumber: selectedOrder.orderNumber,
                  customerName: selectedOrder.customerName,
                  customerPhone: selectedOrder.customerPhone,
                  customerEmail: selectedOrder.customerEmail,
                  material: selectedOrder.material,
                  thicknessMm: selectedOrder.thicknessMm,
                  sheetWidthMm: selectedOrder.sheetWidthMm,
                  sheetHeightMm: selectedOrder.sheetHeightMm,
                  sheetCount: selectedOrder.sheetCount,
                  machiningType: selectedOrder.machiningType,
                  priority: selectedOrder.priority,
                  dueDate: selectedOrder.dueDate,
                  cncNote: selectedOrder.cncNote || '',
                  dimensionNotes: selectedOrder.dimensionNotes || [],
                  description: selectedOrder.description,
                  referenceFileName: selectedOrder.referenceFileName,
                  parts: selectedOrder.parts,
                  profileStickers: selectedOrder.profileStickers || [],
                  drawingElements: selectedOrder.drawingElements,
                  templateId: selectedOrder.templateId,
                }}
                catalogItems={catalogItems}
                dimensionUnit={modalDimUnit}
              />

              {/* Full Dimension Statistics outside A4 (hidden on print) */}
              <DimensionStatsPanel
                dimensionNotes={selectedOrder.dimensionNotes || []}
                parts={selectedOrder.parts}
                unit={modalDimUnit}
                onUnitChange={setModalDimUnit}
              />

              {/* Auto Sheet Nesting preview */}
              <SheetNestingPanel
                dimensionNotes={selectedOrder.dimensionNotes || []}
                parts={selectedOrder.parts}
                sheetWidthMm={selectedOrder.sheetWidthMm}
                sheetHeightMm={selectedOrder.sheetHeightMm}
                sheetCount={selectedOrder.sheetCount}
                materialName={selectedOrder.material}
                unit={modalDimUnit}
                onUnitChange={setModalDimUnit}
                readOnly
              />

              {/* Full Extra Details matching the New Order Page (hidden on print) */}
              <div className="no-print bg-muted/40 border border-border rounded-xl p-5 space-y-5 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <p className="text-muted-foreground mb-0.5">ელ. ფოსტა</p>
                    <p className="font-medium text-foreground break-all">
                      {selectedOrder.customerEmail || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">ტელეფონი</p>
                    <p className="font-mono tabular-nums font-medium text-foreground">
                      {selectedOrder.customerPhone || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">CNC</p>
                    <p className="font-mono tabular-nums font-semibold text-foreground">
                      {selectedOrder.cncNote || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">ფილის ზომა</p>
                    <p className="font-mono tabular-nums font-medium text-foreground">
                      {selectedOrder.sheetWidthMm} × {selectedOrder.sheetHeightMm} მმ
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">დამუშავება</p>
                    <p className="font-medium text-foreground">
                      {MACHINING_LABELS[selectedOrder.machiningType]}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">პრიორიტეტი</p>
                    <p className="font-medium text-foreground">
                      {PRIORITY_LABELS[selectedOrder.priority]}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">სასურველი ვადა</p>
                    <p className="font-mono tabular-nums font-medium text-foreground">
                      {selectedOrder.dueDate || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">მიმაგრებული ფაილი</p>
                    <p className="font-mono text-foreground truncate">
                      {selectedOrder.referenceFileName || '—'}
                    </p>
                  </div>
                </div>

                {/* Cut-List Parts Table */}
                {selectedOrder.parts.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-semibold text-foreground">დეტალების ზომები</p>
                    <div className="bg-card border border-border rounded-lg overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-border text-muted-foreground bg-muted/30">
                            <th className="py-2 px-3">დასახელება</th>
                            <th className="py-2 px-2 text-right">სიგანე (მმ)</th>
                            <th className="py-2 px-2 text-right">სიგრძე (მმ)</th>
                            <th className="py-2 px-2 text-right">რაოდ.</th>
                            <th className="py-2 px-3">შენიშვნა</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {selectedOrder.parts.map((part) => (
                            <tr key={part.id}>
                              <td className="py-2 px-3 text-foreground font-medium">{part.label}</td>
                              <td className="py-2 px-2 font-mono tabular-nums text-right text-foreground">
                                {part.widthMm}
                              </td>
                              <td className="py-2 px-2 font-mono tabular-nums text-right text-foreground">
                                {part.heightMm}
                              </td>
                              <td className="py-2 px-2 font-mono tabular-nums text-right text-foreground">
                                {part.qty}
                              </td>
                              <td className="py-2 px-3 text-muted-foreground">{part.note || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {selectedOrder.description && (
                  <div className="space-y-1 pt-2 border-t border-border">
                    <p className="font-semibold text-foreground">დამატებითი აღწერა</p>
                    <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap">
                      {selectedOrder.description}
                    </p>
                  </div>
                )}

                {/* Freehand Drawing Preview */}
                {selectedOrder.drawingElements.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="font-semibold text-foreground">თავისუფალი ნახაზი</p>
                    <DrawingCanvas
                      sheetWidthMm={selectedOrder.sheetWidthMm}
                      sheetHeightMm={selectedOrder.sheetHeightMm}
                      elements={selectedOrder.drawingElements}
                      title={selectedOrder.orderNumber}
                      readOnly
                      compact
                    />
                  </div>
                )}

                {/* Status Control & Export */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-3 border-t border-border">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-foreground mr-1">სტატუსი:</span>
                    {(['new', 'review', 'in_production', 'completed', 'cancelled'] as OrderStatus[]).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={busyId === selectedOrder.id}
                          onClick={() => handleStatusChange(selectedOrder.id, st)}
                          className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                            selectedOrder.status === st
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted'
                          }`}
                        >
                          {STATUS_LABELS[st]}
                        </button>
                      ),
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPrintNotice(null);
                        const sheetEl = modalRef.current?.querySelector('.print-sheet') as HTMLElement | null;
                        triggerOrderPrint(sheetEl, selectedOrder.orderNumber, (_k, msg) => {
                          setPrintNotice(msg);
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-foreground bg-card border border-border hover:bg-muted rounded-md cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      ამობეჭდვა (A4)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const sheetEl = modalRef.current?.querySelector('.print-sheet') as HTMLElement | null;
                        if (downloadPrintableOrderHtml(sheetEl, selectedOrder.orderNumber)) {
                          setPrintNotice('A4 ბლანკი ჩამოიტვირთა — გახსენით ფაილი და დააჭირეთ „ამობეჭდვა / PDF-ად შენახვა“.');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      A4 ფაილი
                    </button>
                    <button
                      type="button"
                      onClick={() => exportOrderSvg(selectedOrder)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      SVG
                    </button>
                    <button
                      type="button"
                      onClick={() => exportOrderDxf(selectedOrder)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      DXF
                    </button>
                    <button
                      type="button"
                      onClick={() => exportOrderJson(selectedOrder)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground bg-card border border-border hover:bg-muted rounded-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      JSON
                    </button>
                  </div>
                </div>
                {printNotice && (
                  <div
                    className="px-3 py-2 text-[11px] border rounded-md flex items-center justify-between gap-2"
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
              </div>
            </div>

            {/* Modal Footer */}
            <div className="no-print px-6 py-3.5 border-t border-border flex flex-wrap items-center justify-between gap-2 bg-muted/40">
              <div>
                {confirmDeleteId === selectedOrder.id ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium" style={{ color: 'var(--status-danger)' }}>
                      ნამდვილად წავშალოთ?
                    </span>
                    <button
                      type="button"
                      disabled={busyId === selectedOrder.id}
                      onClick={() => handleConfirmDelete(selectedOrder.id)}
                      className="px-2.5 py-1 bg-destructive text-white rounded font-medium cursor-pointer"
                    >
                      დიახ
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      არა
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedOrder.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--status-danger)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    წაშლა
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {sendFeedback && (
                  <span
                    className="text-[11px] font-medium"
                    style={{
                      color:
                        sendFeedback.type === 'ok'
                          ? 'var(--status-success)'
                          : 'var(--status-danger)',
                    }}
                  >
                    {sendFeedback.text}
                  </span>
                )}
                {onSendToMainSite && (
                  <button
                    type="button"
                    disabled={busyId === selectedOrder.id}
                    onClick={async () => {
                      setBusyId(selectedOrder.id);
                      setSendFeedback(null);
                      try {
                        const payload = buildMainSiteOrderPayload(
                          {
                            customerName: selectedOrder.customerName,
                            customerPhone: selectedOrder.customerPhone,
                            customerEmail: selectedOrder.customerEmail,
                            material: selectedOrder.material,
                            sheetCount: selectedOrder.sheetCount,
                            cncNote: selectedOrder.cncNote || '',
                            dimensionNotes: selectedOrder.dimensionNotes || [],
                            description: selectedOrder.description,
                            profileStickers: selectedOrder.profileStickers || [],
                            totalAreaSqm: selectedOrder.totalAreaSqm,
                            orderId: selectedOrder.id,
                            orderNumber: selectedOrder.orderNumber,
                            createdAtMs: selectedOrder.createdAtMs,
                          },
                          catalogItems,
                        );
                        const res = await onSendToMainSite(payload);
                        setSendFeedback(
                          res.ok
                            ? {
                                type: 'ok',
                                text: res.updated
                                  ? 'განახლდა (მხოლოდ ადმინი)'
                                  : 'გაიგზავნა შეკვეთებში (მხოლოდ ადმინი)',
                              }
                            : { type: 'err', text: res.error || 'შეცდომა' },
                        );
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60 rounded-md whitespace-nowrap cursor-pointer"
                    style={{ backgroundColor: 'var(--status-success)' }}
                    title="გააგზავნე მთავარი საიტის შეკვეთებში (მხოლოდ ადმინთან გამოჩნდება გააქტიურებამდე)"
                  >
                    <Send className="w-3.5 h-3.5" />
                    შეკვეთებში გაგზავნა
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const o = selectedOrder;
                    setSelectedOrder(null);
                    setSendFeedback(null);
                    onEditOrder(o);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded-md whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  რედაქტირება
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOrder(null);
                    setSendFeedback(null);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  დახურვა
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
