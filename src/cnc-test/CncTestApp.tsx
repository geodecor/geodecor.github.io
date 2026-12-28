import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { CheckCircle2, AlertCircle, ArrowLeft, FilePlus2, ClipboardList, Images } from 'lucide-react';
import { auth, db, logFirestoreError, OperationType } from '../firebase';
import {
  ADMIN_EMAIL,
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
const WORKSPACE_ID = 'geodecor';

interface RemoteOrderMeta {
  ownerId: string;
  createdAt: Timestamp;
  createdAtMs: number;
}

function toSafeOrderId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `ord_${Date.now().toString(36)}`;
}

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
          .slice(0, 16)
          .forEach(([k, v]) => {
            cleanDims[String(k).slice(0, 32)] = String(v ?? '').slice(0, 48);
          });
      }
      const clean: StickerInstance = {
        id: String(item.id || `stk_${Date.now()}`).slice(0, 64),
        stickerId: String(item.stickerId || 'concave_wave').slice(0, 64),
        label: String(item.label || '').trim().slice(0, FIELD_LIMITS.stickerLabelMax),
        note: String(item.note || '').trim().slice(0, FIELD_LIMITS.stickerNoteMax),
        dims: cleanDims,
        span: item.span === 'full' ? 'full' : 'half',
      };
      if (typeof item.offsetX === 'number' && Number.isFinite(item.offsetX)) {
        clean.offsetX = Math.max(-2000, Math.min(2000, Math.round(item.offsetX)));
      }
      if (typeof item.offsetY === 'number' && Number.isFinite(item.offsetY)) {
        clean.offsetY = Math.max(-2000, Math.min(2000, Math.round(item.offsetY)));
      }
      if (typeof item.scale === 'number' && Number.isFinite(item.scale)) {
        clean.scale = Math.max(0.4, Math.min(2.2, Number(item.scale.toFixed(2))));
      }
      return clean;
    });
}

function buildOrderCreatePayload(order: CncOrder, uid: string): Record<string, unknown> {
  return {
    workspaceId: WORKSPACE_ID,
    orderNumber: String(order.orderNumber || generateOrderNumber()).slice(0, 40),
    ownerId: uid,
    ownerEmail: String(order.ownerEmail || '').slice(0, 160),
    customerName: String(order.customerName || '').trim().slice(0, FIELD_LIMITS.customerNameMax),
    customerPhone: String(order.customerPhone || '').trim().slice(0, FIELD_LIMITS.customerPhoneMax),
    customerEmail: String(order.customerEmail || '').trim().slice(0, FIELD_LIMITS.customerEmailMax),
    material: (String(order.material || '').trim() || 'MDF (უმი)').slice(0, FIELD_LIMITS.materialMax),
    thicknessMm: Math.min(200, Math.max(1, Number(order.thicknessMm) || 18)),
    sheetWidthMm: Math.min(6000, Math.max(100, Math.round(Number(order.sheetWidthMm) || 2800))),
    sheetHeightMm: Math.min(6000, Math.max(100, Math.round(Number(order.sheetHeightMm) || 2070))),
    sheetCount: Math.min(500, Math.max(1, Math.round(Number(order.sheetCount) || 1))),
    machiningType: order.machiningType || 'contour',
    priority: order.priority || 'standard',
    status: order.status || 'new',
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(order.dueDate || '') ? order.dueDate : '',
    cncNote: String(order.cncNote || '').trim().slice(0, FIELD_LIMITS.cncNoteMax),
    dimensionNotes: sanitizeDimensionNotes(order.dimensionNotes || []),
    description: String(order.description || '').trim().slice(0, FIELD_LIMITS.descriptionMax),
    referenceFileName: String(order.referenceFileName || '').trim().slice(0, FIELD_LIMITS.referenceFileNameMax),
    parts: sanitizeParts(order.parts || []),
    profileStickers: sanitizeStickers(order.profileStickers || []),
    drawingElements: sanitizeDrawingElements(order.drawingElements || []),
    totalAreaSqm: Math.min(100000, Math.max(0, Number(order.totalAreaSqm) || 0)),
    templateId: String(order.templateId || '').slice(0, 128),
    createdAtMs: Math.max(0, Math.round(Number(order.createdAtMs) || Date.now())),
    updatedAtMs: Math.max(0, Math.round(Number(order.updatedAtMs) || Date.now())),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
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
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(auth.currentUser);
  const [draft, setDraft] = useState<OrderDraft>(() => loadSavedDraft());
  const [draftSavedLabel, setDraftSavedLabel] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const remoteMetaRef = useRef<Map<string, RemoteOrderMeta>>(new Map());
  const knownRemoteIdsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
    });
    return unsub;
  }, []);

  const canSyncFirestore = Boolean(
    authUser &&
      authUser.emailVerified &&
      (authUser.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  );

  // One-time Firestore read for saved CNC orders (no live listener, no background auto-writes)
  useEffect(() => {
    if (!authUser || !canSyncFirestore) return;
    let cancelled = false;

    const loadOrdersFromCloud = async () => {
      setOrdersLoading(true);
      try {
        const q = query(
          collection(db, 'cncOrders'),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(200),
        );
        const snap = await getDocs(q);
        if (cancelled) return;

        const remoteIds = new Set<string>();
        const remoteOrders: CncOrder[] = [];
        const nextMeta = new Map<string, RemoteOrderMeta>();

        snap.forEach((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          remoteIds.add(docSnap.id);
          const createdAtMs =
            typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)
              ? data.createdAtMs
              : Date.now();
          const updatedAtMs =
            typeof data.updatedAtMs === 'number' && Number.isFinite(data.updatedAtMs)
              ? data.updatedAtMs
              : createdAtMs;
          const order: CncOrder = {
            id: docSnap.id,
            orderNumber: String(data.orderNumber || ''),
            ownerId: String(data.ownerId || ''),
            ownerEmail: String(data.ownerEmail || ''),
            customerName: String(data.customerName || ''),
            customerPhone: String(data.customerPhone || ''),
            customerEmail: String(data.customerEmail || ''),
            material: String(data.material || 'MDF (უმი)'),
            thicknessMm: Number(data.thicknessMm) || 18,
            sheetWidthMm: Number(data.sheetWidthMm) || 2800,
            sheetHeightMm: Number(data.sheetHeightMm) || 2070,
            sheetCount: Number(data.sheetCount) || 1,
            machiningType: (data.machiningType as CncOrder['machiningType']) || 'contour',
            priority: (data.priority as CncOrder['priority']) || 'standard',
            status: (data.status as OrderStatus) || 'new',
            dueDate: String(data.dueDate || ''),
            cncNote: String(data.cncNote || ''),
            dimensionNotes: Array.isArray(data.dimensionNotes)
              ? (data.dimensionNotes as string[])
              : [],
            description: String(data.description || ''),
            referenceFileName: String(data.referenceFileName || ''),
            parts: Array.isArray(data.parts) ? (data.parts as CncPart[]) : [],
            profileStickers: Array.isArray(data.profileStickers)
              ? (data.profileStickers as StickerInstance[])
              : [],
            drawingElements: Array.isArray(data.drawingElements)
              ? (data.drawingElements as DrawingElement[])
              : [],
            totalAreaSqm: Number(data.totalAreaSqm) || 0,
            templateId: String(data.templateId || ''),
            createdAtMs,
            updatedAtMs,
          };
          remoteOrders.push(order);
          if (typeof data.ownerId === 'string' && data.createdAt instanceof Timestamp) {
            nextMeta.set(docSnap.id, {
              ownerId: data.ownerId,
              createdAt: data.createdAt,
              createdAtMs,
            });
          }
        });

        remoteMetaRef.current = nextMeta;
        knownRemoteIdsRef.current = new Set(remoteIds);

        // Keep any local-only saved orders visible without silently writing them to Firestore
        const localOnly = loadSavedOrders().filter((item) => {
          const safeId = toSafeOrderId(item.id);
          return !remoteIds.has(safeId);
        });

        const merged = [...remoteOrders, ...localOnly];
        merged.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setOrders(merged);
        saveOrders(merged);
      } catch (err) {
        if (!cancelled) {
          logFirestoreError(err, OperationType.LIST, 'cncOrders');
        }
      } finally {
        if (!cancelled) {
          setOrdersLoading(false);
        }
      }
    };

    void loadOrdersFromCloud();
    return () => {
      cancelled = true;
    };
  }, [authUser, canSyncFirestore]);

  // Scope A4 landscape @page and print rules exclusively while /cnc-test is mounted
  useEffect(() => {
    document.documentElement.setAttribute('data-cnc-test-active', 'true');
    const styleId = 'cnc-test-page-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.textContent = '@media print { @page { size: A4 landscape; margin: 11mm 10mm; } }';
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
        setDraftSavedLabel('ლოკალური მონახაზი შენახულია');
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
        const safeId = toSafeOrderId(currentDraft.editingOrderId);
        const existingItem = orders.find((item) => item.id === currentDraft.editingOrderId);
        const updatedOrder: CncOrder = {
          ...(existingItem || {
            id: safeId,
            orderNumber: currentDraft.editingOrderNumber || generateOrderNumber(),
            ownerId: authUser?.uid || 'local',
            ownerEmail: authUser?.email || '',
            status: 'new' as OrderStatus,
            templateId: currentDraft.templateId.slice(0, 128),
            createdAtMs: now,
          }),
          id: safeId,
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
        };
        const nextOrders = orders.map((item) =>
          item.id === currentDraft.editingOrderId ? updatedOrder : item,
        );
        setOrders(nextOrders);
        saveOrders(nextOrders);

        if (authUser && canSyncFirestore) {
          const orderRef = doc(db, 'cncOrders', safeId);
          let existsRemotely =
            remoteMetaRef.current.has(safeId) || knownRemoteIdsRef.current.has(safeId);
          if (!existsRemotely) {
            const snap = await getDoc(orderRef);
            existsRemotely = snap.exists();
            if (existsRemotely) {
              knownRemoteIdsRef.current.add(safeId);
            }
          }
          if (existsRemotely) {
            await updateDoc(orderRef, {
              customerName: updatedOrder.customerName,
              customerPhone: updatedOrder.customerPhone,
              customerEmail: updatedOrder.customerEmail,
              material: updatedOrder.material,
              thicknessMm: updatedOrder.thicknessMm,
              sheetWidthMm: updatedOrder.sheetWidthMm,
              sheetHeightMm: updatedOrder.sheetHeightMm,
              sheetCount: updatedOrder.sheetCount,
              machiningType: updatedOrder.machiningType,
              priority: updatedOrder.priority,
              status: updatedOrder.status,
              dueDate: updatedOrder.dueDate,
              cncNote: updatedOrder.cncNote,
              dimensionNotes: updatedOrder.dimensionNotes,
              description: updatedOrder.description,
              referenceFileName: updatedOrder.referenceFileName,
              parts: updatedOrder.parts,
              profileStickers: updatedOrder.profileStickers,
              drawingElements: updatedOrder.drawingElements,
              totalAreaSqm: updatedOrder.totalAreaSqm,
              templateId: updatedOrder.templateId,
              updatedAtMs: updatedOrder.updatedAtMs,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(orderRef, buildOrderCreatePayload(updatedOrder, authUser.uid));
            knownRemoteIdsRef.current.add(safeId);
          }
        }
        showToast('ok', `შეკვეთა ${currentDraft.editingOrderNumber} განახლდა.`);
      } else {
        const orderId = toSafeOrderId(
          `ord_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        );
        const orderNumber = generateOrderNumber();
        const newOrder: CncOrder = {
          id: orderId,
          orderNumber,
          ownerId: authUser?.uid || 'local',
          ownerEmail: authUser?.email || '',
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

        if (authUser && canSyncFirestore) {
          await setDoc(
            doc(db, 'cncOrders', orderId),
            buildOrderCreatePayload(newOrder, authUser.uid),
          );
          knownRemoteIdsRef.current.add(orderId);
        }
        showToast('ok', `შეკვეთა ${orderNumber} შენახულია.`);
      }
      setDraft(EMPTY_DRAFT);
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore
      }
      return true;
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'cncOrders');
      showToast('err', 'შეკვეთის შენახვა ვერ მოხერხდა.');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateStatus = async (orderId: string, status: OrderStatus) => {
    const now = Date.now();
    const nextOrders = orders.map((item) =>
      item.id === orderId ? { ...item, status, updatedAtMs: now } : item,
    );
    setOrders(nextOrders);
    saveOrders(nextOrders);

    if (authUser && canSyncFirestore) {
      const safeId = toSafeOrderId(orderId);
      try {
        await updateDoc(doc(db, 'cncOrders', safeId), {
          status,
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        logFirestoreError(err, OperationType.UPDATE, `cncOrders/${safeId}`);
      }
    }
    showToast('ok', 'სტატუსი განახლდა.');
  };

  const handleDeleteOrder = async (orderId: string) => {
    const nextOrders = orders.filter((item) => item.id !== orderId);
    setOrders(nextOrders);
    saveOrders(nextOrders);

    if (authUser && canSyncFirestore) {
      const safeId = toSafeOrderId(orderId);
      remoteMetaRef.current.delete(safeId);
      knownRemoteIdsRef.current.delete(safeId);
      try {
        await deleteDoc(doc(db, 'cncOrders', safeId));
      } catch (err) {
        logFirestoreError(err, OperationType.DELETE, `cncOrders/${safeId}`);
      }
    }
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

  const navItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { id: 'new', label: 'ახალი შეკვეთა', icon: FilePlus2 },
    { id: 'orders', label: 'შეკვეთები', icon: ClipboardList, count: orders.length || undefined },
    { id: 'photos', label: 'ფოტოები', icon: Images },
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
          loading={ordersLoading}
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
      <section className="cnc-test-root space-y-5 print:space-y-0">
        <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border">
          <div className="pb-3">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              CNC ბლანკი
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              A4 შეკვეთის ფურცლის მომზადება, კვადრატულობის დათვლა და ფილებზე ჩალაგება
            </p>
          </div>
          <nav
            aria-label="CNC განყოფილებები"
            className="flex items-center gap-5 -mb-px overflow-x-auto max-w-full"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 pb-3 pt-1 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-primary text-foreground font-semibold'
                      : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-primary' : 'opacity-70'}`} />
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span className="text-[11px] text-muted-foreground font-mono tabular-nums ml-0.5">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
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
