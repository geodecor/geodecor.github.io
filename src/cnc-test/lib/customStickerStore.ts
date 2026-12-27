import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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
import { auth, db, logFirestoreError, OperationType } from '../../firebase';
import { ADMIN_EMAIL, DrawingElement, FIELD_LIMITS } from '../types/cnc';
import {
  DOOR_STANDARD_FIELDS,
  ensureStandardStickerFields,
  type StickerCategory,
  type StickerDefinition,
  type StickerDimensionField,
} from '../components/StickerSvgs';

export interface CustomStickerRecord {
  id: string;
  name: string;
  category: StickerCategory;
  elements: DrawingElement[];
  widthMm: number;
  heightMm: number;
  /** If set, overrides the visual rendering of a built-in sticker ID */
  overridesId?: string;
  createdAtMs: number;
}

const STORAGE_KEY = 'geodecor_cnc_custom_stickers_v1';
const CATEGORY_OVERRIDES_KEY = 'geodecor_cnc_sticker_cats_v1';
const FIELD_OVERRIDES_KEY = 'geodecor_cnc_sticker_fields_v1';
const LEGACY_STICKER_DIRTY_KEY = 'geodecor_cnc_stickers_dirty_v1';
const WORKSPACE_ID = 'geodecor';

interface StickerDirtyState {
  dirtyCats: boolean;
  deletedIds: string[];
  updatedCatStickerIds: string[];
}

const EMPTY_DIRTY_STATE: StickerDirtyState = {
  dirtyCats: false,
  deletedIds: [],
  updatedCatStickerIds: [],
};

function areCatMapsEqual(
  a: Record<string, StickerCategory>,
  b: Record<string, StickerCategory>,
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function clearLegacyDirtyFlag(): void {
  try {
    localStorage.removeItem(LEGACY_STICKER_DIRTY_KEY);
  } catch {
    // Ignore storage issues
  }
}

interface RemoteStickerMeta {
  createdBy: string;
  createdAt: Timestamp;
  createdAtMs: number;
}

function toSafeDocId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `stk_${Date.now().toString(36)}`;
}

function sanitizeElementsForDb(elements: DrawingElement[]): DrawingElement[] {
  return (Array.isArray(elements) ? elements : [])
    .slice(0, FIELD_LIMITS.maxDrawingElements)
    .map((el, idx) => ({
      id: String(el?.id || `el_${Date.now()}_${idx}`).slice(0, 64),
      type: String(el?.type || 'line').slice(0, 20) as DrawingElement['type'],
      layer: String(el?.layer || 'cut').slice(0, 20) as DrawingElement['layer'],
      x1: Math.min(10000, Math.max(-10000, Number(el?.x1) || 0)),
      y1: Math.min(10000, Math.max(-10000, Number(el?.y1) || 0)),
      x2: Math.min(10000, Math.max(-10000, Number(el?.x2) || 0)),
      y2: Math.min(10000, Math.max(-10000, Number(el?.y2) || 0)),
      text: String(el?.text || '').slice(0, 160),
      points: (Array.isArray(el?.points) ? el.points : [])
        .slice(0, FIELD_LIMITS.maxFreehandPoints)
        .map((p) => ({
          x: Math.min(10000, Math.max(-10000, Number(p?.x) || 0)),
          y: Math.min(10000, Math.max(-10000, Number(p?.y) || 0)),
        })),
    }));
}

function sanitizeFieldList(fields: StickerDimensionField[]): StickerDimensionField[] {
  return (Array.isArray(fields) ? fields : [])
    .slice(0, 20)
    .filter((f) => f && typeof f.key === 'string' && typeof f.label === 'string' && f.key.trim() && f.label.trim())
    .map((f) => {
      const out: StickerDimensionField = {
        key: f.key.trim().slice(0, 32),
        label: f.label.trim().slice(0, 48),
        placeholder: String(f.placeholder || '').slice(0, 48),
      };
      if (typeof f.unit === 'string' && f.unit.trim()) {
        out.unit = f.unit.trim().slice(0, 16);
      }
      return out;
    });
}

function normalizeCat(raw?: string): StickerCategory {
  if (
    raw === 'facades' ||
    raw === 'fluted' ||
    raw === 'glass_facades' ||
    raw === 'doors' ||
    raw === 'handles'
  ) {
    return raw;
  }
  if (raw === 'facade') return 'facades';
  return 'fluted';
}

function loadRecords(): CustomStickerRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((r) => ({ ...r, category: normalizeCat(r.category) }));
  } catch {
    return [];
  }
}

function saveRecords(records: CustomStickerRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota issues
  }
}

function loadCategoryOverrides(): Record<string, StickerCategory> {
  try {
    const raw = localStorage.getItem(CATEGORY_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, StickerCategory> = {};
    Object.entries(parsed).forEach(([k, v]) => {
      if (typeof v === 'string') out[k] = normalizeCat(v);
    });
    return out;
  } catch {
    return {};
  }
}

function saveCategoryOverrides(map: Record<string, StickerCategory>): void {
  try {
    localStorage.setItem(CATEGORY_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

function loadFieldOverrides(): Record<string, StickerDimensionField[]> {
  try {
    const raw = localStorage.getItem(FIELD_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, StickerDimensionField[]> = {};
    Object.entries(parsed).forEach(([k, v]) => {
      if (Array.isArray(v)) {
        out[k] = sanitizeFieldList(v as StickerDimensionField[]);
      }
    });
    return out;
  } catch {
    return {};
  }
}

function saveFieldOverrides(map: Record<string, StickerDimensionField[]>): void {
  try {
    localStorage.setItem(FIELD_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

/**
 * Generates clean starter editable DrawingElement[] primitives when editing
 * an existing built-in sticker so the user starts with a matching outline.
 */
export function buildStarterDrawingForBuiltIn(
  stickerId: string,
  category: StickerCategory,
): { elements: DrawingElement[]; widthMm: number; heightMm: number } {
  const mkId = (suffix: string) => `base_${stickerId}_${suffix}`;

  if (category === 'doors' || category === 'glass_facades' || stickerId.startsWith('facade_')) {
    const w = 1000;
    const h = 2000;
    const els: DrawingElement[] = [
      { id: mkId('outer'), type: 'rect', layer: 'cut', x1: 100, y1: 100, x2: 900, y2: 1900, text: '', points: [] },
      { id: mkId('inner'), type: 'rect', layer: 'pocket', x1: 200, y1: 200, x2: 800, y2: 1800, text: '', points: [] },
    ];
    if (stickerId.includes('grid')) {
      els.push({ id: mkId('vc'), type: 'line', layer: 'engrave', x1: 500, y1: 200, x2: 500, y2: 1800, text: '', points: [] });
      const rows = stickerId.includes('6x2') ? 6 : stickerId.includes('4x2') ? 4 : stickerId.includes('3x2') ? 3 : 2;
      for (let i = 1; i < rows; i++) {
        const y = Math.round(200 + (1600 * i) / rows);
        els.push({ id: mkId(`r${i}`), type: 'line', layer: 'engrave', x1: 200, y1: y, x2: 800, y2: y, text: '', points: [] });
      }
    } else if (stickerId === 'facade_double_panel') {
      els.length = 0;
      els.push(
        { id: mkId('outer'), type: 'rect', layer: 'cut', x1: 100, y1: 100, x2: 900, y2: 1900, text: '', points: [] },
        { id: mkId('top'), type: 'rect', layer: 'pocket', x1: 200, y1: 200, x2: 800, y2: 1200, text: '', points: [] },
        { id: mkId('bot'), type: 'rect', layer: 'pocket', x1: 200, y1: 1350, x2: 800, y2: 1800, text: '', points: [] },
      );
    }
    return { elements: els, widthMm: w, heightMm: h };
  }

  // Profile / top_strip cross-section starter outline
  const w = 1200;
  const h = 400;
  const els: DrawingElement[] = [
    { id: mkId('base'), type: 'rect', layer: 'cut', x1: 100, y1: 120, x2: 1100, y2: 340, text: '', points: [] },
  ];
  if (stickerId.includes('slots') || stickerId.includes('grooves') || stickerId.includes('ribs')) {
    const count = stickerId.includes('four') ? 4 : stickerId.includes('three') ? 3 : stickerId.includes('two') ? 2 : 5;
    for (let i = 0; i < count; i++) {
      const x = Math.round(180 + (820 * i) / count);
      els.push({
        id: mkId(`g${i}`),
        type: 'rect',
        layer: 'pocket',
        x1: x,
        y1: 120,
        x2: x + 60,
        y2: 200,
        text: '',
        points: [],
      });
    }
  } else if (stickerId.includes('wave')) {
    for (let i = 0; i < 4; i++) {
      const cx = 240 + i * 240;
      els.push({
        id: mkId(`c${i}`),
        type: 'circle',
        layer: 'pocket',
        x1: cx,
        y1: 130,
        x2: cx + 70,
        y2: 130,
        text: '',
        points: [],
      });
    }
  } else if (stickerId.includes('step') || stickerId.includes('rebate')) {
    els.push(
      { id: mkId('s1'), type: 'line', layer: 'pocket', x1: 550, y1: 120, x2: 550, y2: 230, text: '', points: [] },
      { id: mkId('s2'), type: 'line', layer: 'pocket', x1: 550, y1: 230, x2: 1100, y2: 230, text: '', points: [] },
    );
  }
  return { elements: els, widthMm: w, heightMm: h };
}

export function buildDefinitionFromCustom(record: CustomStickerRecord): StickerDefinition {
  const isFacade = record.heightMm > record.widthMm;
  const category = normalizeCat(record.category);
  const baseFields =
    category === 'doors'
      ? [...DOOR_STANDARD_FIELDS]
      : isFacade
        ? [
            { key: 'size', label: 'ზომა', placeholder: '2000×800', unit: 'მმ' },
            { key: 'frame', label: 'ჩარჩო', placeholder: '70', unit: 'მმ' },
            { key: 'qty', label: 'ცალი', placeholder: '1' },
          ]
        : [
            { key: 'z0', label: 'სიღრმე', placeholder: '6', unit: 'მმ' },
            { key: 'width', label: 'სიგანე', placeholder: '40', unit: 'მმ' },
            { key: 'count', label: 'რაოდ.', placeholder: '1', unit: 'ც.' },
          ];
  return {
    id: record.id,
    name: record.name,
    category,
    viewBox: `0 0 ${Math.max(100, record.widthMm)} ${Math.max(100, record.heightMm)}`,
    aspectClass: isFacade ? 'h-28' : 'h-16',
    fields: ensureStandardStickerFields(baseFields, category),
  };
}

function buildStickerCreatePayload(record: CustomStickerRecord, uid: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    workspaceId: WORKSPACE_ID,
    name: (record.name.trim() || 'ახალი ფორმა').slice(0, 120),
    category: normalizeCat(record.category),
    elements: sanitizeElementsForDb(record.elements),
    widthMm: Math.min(6000, Math.max(100, Math.round(Number(record.widthMm) || 1200))),
    heightMm: Math.min(6000, Math.max(100, Math.round(Number(record.heightMm) || 400))),
    createdBy: uid,
    createdAtMs: Math.max(0, Math.round(Number(record.createdAtMs) || Date.now())),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (record.overridesId) {
    payload.overridesId = String(record.overridesId).slice(0, 128);
  }
  return payload;
}

interface CustomStickerContextValue {
  customStickers: CustomStickerRecord[];
  overridesByBuiltInId: Record<string, CustomStickerRecord>;
  categoryOverrides: Record<string, StickerCategory>;
  fieldOverrides: Record<string, StickerDimensionField[]>;
  getEffectiveFields: (
    stickerId: string,
    defaultFields: StickerDimensionField[],
  ) => StickerDimensionField[];
  setStickerFields: (stickerId: string, fields: StickerDimensionField[]) => void;
  resetStickerFields: (stickerId: string) => void;
  setStickerCategory: (stickerId: string, category: StickerCategory) => void;
  getVisualOverrideOrCustom: (stickerId: string) => CustomStickerRecord | null;
  getStickerDefinition: (stickerId: string) => StickerDefinition | null;
  saveNewSticker: (params: {
    name: string;
    category: StickerCategory;
    elements: DrawingElement[];
    widthMm: number;
    heightMm: number;
  }) => CustomStickerRecord;
  updateExistingSticker: (params: {
    targetId: string;
    isBuiltIn: boolean;
    name: string;
    category: StickerCategory;
    elements: DrawingElement[];
    widthMm: number;
    heightMm: number;
  }) => CustomStickerRecord;
  deleteCustomOrOverride: (idOrBuiltInId: string) => void;
  hasPendingStickerChanges: boolean;
  isSavingStickers: boolean;
  commitPendingStickerChanges: () => Promise<boolean>;
  discardPendingStickerChanges: () => void;
}

const CustomStickerContext = createContext<CustomStickerContextValue | null>(null);

export const CustomStickerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [records, setRecords] = useState<CustomStickerRecord[]>(() => loadRecords());
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, StickerCategory>>(
    () => loadCategoryOverrides(),
  );
  const [fieldOverrides, setFieldOverrides] = useState<Record<string, StickerDimensionField[]>>(
    () => loadFieldOverrides(),
  );
  const [authUser, setAuthUser] = useState<User | null>(auth.currentUser);

  const [dirtyState, setDirtyState] = useState<StickerDirtyState>(EMPTY_DIRTY_STATE);
  const [isSavingStickers, setIsSavingStickers] = useState(false);

  const remoteMetaRef = useRef<Map<string, RemoteStickerMeta>>(new Map());
  const knownRemoteIdsRef = useRef<Set<string>>(new Set());
  const remoteRecordsRef = useRef<CustomStickerRecord[]>(records);
  const remoteCatsRef = useRef<Record<string, StickerCategory>>(categoryOverrides);
  const remoteFieldsRef = useRef<Record<string, StickerDimensionField[]>>(fieldOverrides);
  const metaDocExistsRef = useRef(false);
  const catOverridesRef = useRef(categoryOverrides);
  const fieldOverridesRef = useRef(fieldOverrides);
  const recordsRef = useRef(records);
  const dirtyStateRef = useRef(dirtyState);

  catOverridesRef.current = categoryOverrides;
  fieldOverridesRef.current = fieldOverrides;
  recordsRef.current = records;
  dirtyStateRef.current = dirtyState;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
    });
    return unsub;
  }, []);

  useEffect(() => {
    saveRecords(records);
  }, [records]);

  useEffect(() => {
    saveCategoryOverrides(categoryOverrides);
  }, [categoryOverrides]);

  useEffect(() => {
    saveFieldOverrides(fieldOverrides);
  }, [fieldOverrides]);

  useEffect(() => {
    clearLegacyDirtyFlag();
  }, []);

  const canSyncFirestore = Boolean(
    authUser &&
      authUser.emailVerified &&
      (authUser.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  );

  const hasPendingStickerChanges =
    dirtyState.dirtyCats ||
    dirtyState.deletedIds.length > 0 ||
    dirtyState.updatedCatStickerIds.length > 0;

  const persistMetaDoc = useCallback(
    async (
      nextCats: Record<string, StickerCategory>,
      nextFields: Record<string, StickerDimensionField[]>,
    ): Promise<boolean> => {
      if (!authUser || !canSyncFirestore) return true;
      const cleanCats: Record<string, StickerCategory> = {};
      Object.entries(nextCats)
        .slice(0, 200)
        .forEach(([k, v]) => {
          if (k) cleanCats[k.slice(0, 128)] = normalizeCat(v);
        });
      const cleanFields: Record<string, StickerDimensionField[]> = {};
      Object.entries(nextFields)
        .slice(0, 200)
        .forEach(([k, v]) => {
          if (k && Array.isArray(v)) {
            cleanFields[k.slice(0, 128)] = sanitizeFieldList(v);
          }
        });
      const ref = doc(db, 'cncStickerMeta', 'config');
      const payload = {
        workspaceId: WORKSPACE_ID,
        categoryOverrides: cleanCats,
        fieldOverrides: cleanFields,
        updatedBy: authUser.uid,
        updatedAt: serverTimestamp(),
      };
      try {
        if (metaDocExistsRef.current) {
          await updateDoc(ref, {
            categoryOverrides: cleanCats,
            fieldOverrides: cleanFields,
            updatedBy: authUser.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, payload);
          metaDocExistsRef.current = true;
        }
        remoteCatsRef.current = cleanCats;
        remoteFieldsRef.current = cleanFields;
        return true;
      } catch (err) {
        logFirestoreError(err, OperationType.WRITE, 'cncStickerMeta/config');
        return false;
      }
    },
    [authUser, canSyncFirestore],
  );

  // One-time Firestore read on mount (no live listeners, no automatic background writes)
  useEffect(() => {
    if (!authUser || !canSyncFirestore) return;
    let cancelled = false;

    const loadFromCloud = async () => {
      try {
        const stickersQuery = query(
          collection(db, 'cncStickers'),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(200),
        );
        const [stickersSnap, metaSnap] = await Promise.all([
          getDocs(stickersQuery),
          getDoc(doc(db, 'cncStickerMeta', 'config')),
        ]);
        if (cancelled) return;

        const remoteList: CustomStickerRecord[] = [];
        const nextMeta = new Map<string, RemoteStickerMeta>();
        const remoteIds = new Set<string>();

        stickersSnap.forEach((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          remoteIds.add(docSnap.id);
          const createdAtMs =
            typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)
              ? data.createdAtMs
              : Date.now();
          const rec: CustomStickerRecord = {
            id: docSnap.id,
            name: String(data.name || 'ფორმა'),
            category: normalizeCat(typeof data.category === 'string' ? data.category : undefined),
            elements: sanitizeElementsForDb((data.elements as DrawingElement[]) || []),
            widthMm: Math.max(100, Number(data.widthMm) || 1200),
            heightMm: Math.max(100, Number(data.heightMm) || 400),
            ...(typeof data.overridesId === 'string' && data.overridesId
              ? { overridesId: data.overridesId }
              : {}),
            createdAtMs,
          };
          remoteList.push(rec);
          if (typeof data.createdBy === 'string' && data.createdAt instanceof Timestamp) {
            nextMeta.set(docSnap.id, {
              createdBy: data.createdBy,
              createdAt: data.createdAt,
              createdAtMs,
            });
          }
        });

        remoteList.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        remoteMetaRef.current = nextMeta;
        knownRemoteIdsRef.current = new Set(remoteIds);
        remoteRecordsRef.current = remoteList;

        const currentDirty = dirtyStateRef.current;
        if (currentDirty.deletedIds.length === 0 && currentDirty.updatedCatStickerIds.length === 0) {
          setRecords(remoteList);
        }

        if (metaSnap.exists()) {
          metaDocExistsRef.current = true;
          const data = metaSnap.data() as Record<string, unknown>;
          const remoteCats: Record<string, StickerCategory> = {};
          if (data.categoryOverrides && typeof data.categoryOverrides === 'object') {
            Object.entries(data.categoryOverrides as Record<string, unknown>).forEach(([k, v]) => {
              if (typeof v === 'string') remoteCats[k] = normalizeCat(v);
            });
          }
          const remoteFields: Record<string, StickerDimensionField[]> = {};
          if (data.fieldOverrides && typeof data.fieldOverrides === 'object') {
            Object.entries(data.fieldOverrides as Record<string, unknown>).forEach(([k, v]) => {
              if (Array.isArray(v)) remoteFields[k] = sanitizeFieldList(v as StickerDimensionField[]);
            });
          }
          remoteCatsRef.current = remoteCats;
          remoteFieldsRef.current = remoteFields;

          // Only keep dirtyCats if the user made changes during this session that differ from cloud
          if (!currentDirty.dirtyCats) {
            setCategoryOverrides(remoteCats);
          } else if (areCatMapsEqual(catOverridesRef.current, remoteCats)) {
            setDirtyState((prev) => ({ ...prev, dirtyCats: false }));
          }
          setFieldOverrides(remoteFields);
        } else {
          metaDocExistsRef.current = false;
          remoteCatsRef.current = {};
          remoteFieldsRef.current = {};
          if (!currentDirty.dirtyCats) {
            setCategoryOverrides({});
          } else if (Object.keys(catOverridesRef.current).length === 0) {
            setDirtyState((prev) => ({ ...prev, dirtyCats: false }));
          }
          setFieldOverrides({});
        }
      } catch (err) {
        if (!cancelled) {
          logFirestoreError(err, OperationType.LIST, 'cncStickers');
        }
      }
    };

    void loadFromCloud();
    return () => {
      cancelled = true;
    };
  }, [authUser, canSyncFirestore]);

  const getEffectiveFields = useCallback(
    (stickerId: string, defaultFields: StickerDimensionField[]): StickerDimensionField[] => {
      const override = fieldOverrides[stickerId];
      return override !== undefined ? override : defaultFields;
    },
    [fieldOverrides],
  );

  // Called when clicking explicit Save inside the Sticker Fields modal
  const setStickerFields = useCallback(
    (stickerId: string, fields: StickerDimensionField[]) => {
      const clean = sanitizeFieldList(fields);
      const nextFields = {
        ...fieldOverridesRef.current,
        [stickerId]: clean,
      };
      setFieldOverrides(nextFields);
      // Persist only fieldOverrides; keep any unsaved local categoryOverrides untouched in DB
      void persistMetaDoc(remoteCatsRef.current, nextFields);
    },
    [persistMetaDoc],
  );

  // Called when clicking explicit Save after choosing default fields in the Sticker Fields modal
  const resetStickerFields = useCallback(
    (stickerId: string) => {
      const nextFields = { ...fieldOverridesRef.current };
      delete nextFields[stickerId];
      setFieldOverrides(nextFields);
      // Persist only fieldOverrides; keep any unsaved local categoryOverrides untouched in DB
      void persistMetaDoc(remoteCatsRef.current, nextFields);
    },
    [persistMetaDoc],
  );

  // LOCAL ONLY until the user explicitly clicks Save in StickerPicker
  const setStickerCategory = useCallback(
    (stickerId: string, category: StickerCategory) => {
      const nextCats = { ...catOverridesRef.current, [stickerId]: category };
      // Drop the override key if it matches the cloud value so reverting hides the unsaved bar
      const remoteCustom = remoteRecordsRef.current.find(
        (r) => r.id === stickerId && !r.overridesId,
      );
      if (remoteCatsRef.current[stickerId] === category) {
        nextCats[stickerId] = category;
      } else if (!(stickerId in remoteCatsRef.current) && remoteCustom?.category === category) {
        delete nextCats[stickerId];
      }
      setCategoryOverrides(nextCats);

      const customTarget = recordsRef.current.find((r) => r.id === stickerId && !r.overridesId);
      if (customTarget) {
        const updated = { ...customTarget, category };
        setRecords((prev) =>
          prev.map((r) => (r.id === stickerId && !r.overridesId ? updated : r)),
        );
      }

      const catsDifferFromCloud = !areCatMapsEqual(nextCats, remoteCatsRef.current);
      const customDiffersFromCloud = Boolean(
        customTarget && remoteCustom && remoteCustom.category !== category,
      );
      setDirtyState((prev) => ({
        ...prev,
        dirtyCats: catsDifferFromCloud,
        updatedCatStickerIds: customDiffersFromCloud
          ? Array.from(new Set([...prev.updatedCatStickerIds, stickerId]))
          : prev.updatedCatStickerIds.filter((id) => id !== stickerId),
      }));
    },
    [],
  );

  const customStickers = useMemo(
    () => records.filter((r) => !r.overridesId),
    [records],
  );

  const overridesByBuiltInId = useMemo(() => {
    const map: Record<string, CustomStickerRecord> = {};
    records.forEach((r) => {
      if (r.overridesId) {
        map[r.overridesId] = r;
      }
    });
    return map;
  }, [records]);

  const getVisualOverrideOrCustom = useCallback(
    (stickerId: string): CustomStickerRecord | null => {
      if (overridesByBuiltInId[stickerId]) return overridesByBuiltInId[stickerId];
      return records.find((r) => r.id === stickerId) || null;
    },
    [overridesByBuiltInId, records],
  );

  const getStickerDefinition = useCallback(
    (stickerId: string): StickerDefinition | null => {
      const custom = records.find((r) => r.id === stickerId && !r.overridesId);
      if (custom) return buildDefinitionFromCustom(custom);
      return null;
    },
    [records],
  );

  const upsertStickerDoc = useCallback(
    async (record: CustomStickerRecord, uid: string): Promise<boolean> => {
      const safeId = toSafeDocId(record.id);
      const ref = doc(db, 'cncStickers', safeId);
      const cleanName = (String(record.name || '').trim() || 'ფორმა').slice(0, 120);
      const cleanCat = normalizeCat(record.category);
      const cleanElements = sanitizeElementsForDb(record.elements);
      const cleanW = Math.min(6000, Math.max(100, Math.round(Number(record.widthMm) || 1200)));
      const cleanH = Math.min(6000, Math.max(100, Math.round(Number(record.heightMm) || 400)));
      const cleanOverridesId = record.overridesId
        ? String(record.overridesId).slice(0, 128)
        : undefined;

      const buildUpdateFields = () => ({
        name: cleanName,
        category: cleanCat,
        elements: cleanElements,
        widthMm: cleanW,
        heightMm: cleanH,
        ...(cleanOverridesId ? { overridesId: cleanOverridesId } : {}),
        updatedAt: serverTimestamp(),
      });

      const normalizedRecord: CustomStickerRecord = {
        ...record,
        id: safeId,
        name: cleanName,
        category: cleanCat,
        elements: cleanElements,
        widthMm: cleanW,
        heightMm: cleanH,
        ...(cleanOverridesId ? { overridesId: cleanOverridesId } : {}),
      };

      const isKnownRemote =
        remoteMetaRef.current.has(safeId) || knownRemoteIdsRef.current.has(safeId);

      if (isKnownRemote) {
        try {
          await updateDoc(ref, buildUpdateFields());
          return true;
        } catch (err) {
          logFirestoreError(err, OperationType.UPDATE, `cncStickers/${safeId}`);
          return false;
        }
      }

      // Check Firestore directly so we never call setDoc on an already-existing doc
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          knownRemoteIdsRef.current.add(safeId);
          const data = snap.data() as Record<string, unknown>;
          if (typeof data.createdBy === 'string' && data.createdAt instanceof Timestamp) {
            remoteMetaRef.current.set(safeId, {
              createdBy: data.createdBy,
              createdAt: data.createdAt,
              createdAtMs:
                typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)
                  ? data.createdAtMs
                  : normalizedRecord.createdAtMs,
            });
          }
          await updateDoc(ref, buildUpdateFields());
          return true;
        }
      } catch (err) {
        logFirestoreError(err, OperationType.GET, `cncStickers/${safeId}`);
        return false;
      }

      try {
        await setDoc(ref, buildStickerCreatePayload(normalizedRecord, uid));
        knownRemoteIdsRef.current.add(safeId);
        return true;
      } catch (err) {
        logFirestoreError(err, OperationType.CREATE, `cncStickers/${safeId}`);
        return false;
      }
    },
    [],
  );

  const saveNewSticker = useCallback(
    (params: {
      name: string;
      category: StickerCategory;
      elements: DrawingElement[];
      widthMm: number;
      heightMm: number;
    }): CustomStickerRecord => {
      const safeId = toSafeDocId(
        `cstk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      );
      const record: CustomStickerRecord = {
        id: safeId,
        name: (params.name.trim() || 'ახალი ფორმა').slice(0, 120),
        category: normalizeCat(params.category),
        elements: sanitizeElementsForDb(params.elements),
        widthMm: Math.min(6000, Math.max(100, Math.round(Number(params.widthMm) || 1200))),
        heightMm: Math.min(6000, Math.max(100, Math.round(Number(params.heightMm) || 400))),
        createdAtMs: Date.now(),
      };
      setRecords((prev) => [record, ...prev]);

      if (authUser && canSyncFirestore) {
        knownRemoteIdsRef.current.add(safeId);
        remoteRecordsRef.current = [record, ...remoteRecordsRef.current];
        void setDoc(
          doc(db, 'cncStickers', safeId),
          buildStickerCreatePayload(record, authUser.uid),
        ).catch((err) => {
          knownRemoteIdsRef.current.delete(safeId);
          logFirestoreError(err, OperationType.CREATE, `cncStickers/${safeId}`);
        });
      }
      return record;
    },
    [authUser, canSyncFirestore],
  );

  const updateExistingSticker = useCallback(
    (params: {
      targetId: string;
      isBuiltIn: boolean;
      name: string;
      category: StickerCategory;
      elements: DrawingElement[];
      widthMm: number;
      heightMm: number;
    }): CustomStickerRecord => {
      const clonedEls = sanitizeElementsForDb(params.elements);
      const cleanW = Math.min(6000, Math.max(100, Math.round(Number(params.widthMm) || 1200)));
      const cleanH = Math.min(6000, Math.max(100, Math.round(Number(params.heightMm) || 400)));
      const cleanCat = normalizeCat(params.category);

      if (params.isBuiltIn) {
        const safeId = toSafeDocId(`ovr_${params.targetId}`);
        const existingMeta = remoteMetaRef.current.get(safeId);
        const record: CustomStickerRecord = {
          id: safeId,
          overridesId: params.targetId,
          name: (params.name.trim() || params.targetId || 'ფორმა').slice(0, 120),
          category: cleanCat,
          elements: clonedEls,
          widthMm: cleanW,
          heightMm: cleanH,
          createdAtMs: existingMeta?.createdAtMs || Date.now(),
        };
        setRecords((prev) => [
          ...prev.filter((r) => r.overridesId !== params.targetId),
          record,
        ]);
        // Clear any pending local deletion for this override if re-saved
        setDirtyState((prev) => ({
          ...prev,
          deletedIds: prev.deletedIds.filter((id) => id !== safeId),
        }));

        if (authUser && canSyncFirestore) {
          remoteRecordsRef.current = [
            ...remoteRecordsRef.current.filter((r) => r.overridesId !== params.targetId),
            record,
          ];
          void upsertStickerDoc(record, authUser.uid);
        }
        return record;
      }

      const safeId = toSafeDocId(params.targetId);
      const existingRec = recordsRef.current.find((r) => r.id === params.targetId);
      const existingMeta = remoteMetaRef.current.get(safeId);
      const updated: CustomStickerRecord = {
        id: safeId,
        name: (params.name.trim() || existingRec?.name || 'ფორმა').slice(0, 120),
        category: cleanCat,
        elements: clonedEls,
        widthMm: cleanW,
        heightMm: cleanH,
        createdAtMs: existingMeta?.createdAtMs || existingRec?.createdAtMs || Date.now(),
      };
      setRecords((prev) => prev.map((r) => (r.id === params.targetId ? updated : r)));
      setDirtyState((prev) => ({
        ...prev,
        deletedIds: prev.deletedIds.filter((id) => id !== safeId),
        updatedCatStickerIds: prev.updatedCatStickerIds.filter((id) => id !== safeId),
      }));

      if (authUser && canSyncFirestore) {
        remoteRecordsRef.current = remoteRecordsRef.current.map((r) =>
          r.id === params.targetId ? updated : r,
        );
        void upsertStickerDoc(updated, authUser.uid);
      }
      return updated;
    },
    [authUser, canSyncFirestore, upsertStickerDoc],
  );

  // LOCAL ONLY until the user explicitly clicks Save in StickerPicker
  const deleteCustomOrOverride = useCallback(
    (idOrBuiltInId: string) => {
      const toDelete = recordsRef.current.filter(
        (r) => r.id === idOrBuiltInId || r.overridesId === idOrBuiltInId,
      );
      if (toDelete.length === 0) return;

      setRecords((prev) =>
        prev.filter(
          (r) => r.id !== idOrBuiltInId && r.overridesId !== idOrBuiltInId,
        ),
      );

      const remoteDeletedIds = toDelete
        .map((r) => toSafeDocId(r.id))
        .filter((safeId) => remoteRecordsRef.current.some((r) => toSafeDocId(r.id) === safeId));

      if (remoteDeletedIds.length > 0) {
        setDirtyState((prev) => ({
          ...prev,
          deletedIds: Array.from(new Set([...prev.deletedIds, ...remoteDeletedIds])),
          updatedCatStickerIds: prev.updatedCatStickerIds.filter(
            (id) => !remoteDeletedIds.includes(toSafeDocId(id)),
          ),
        }));
      }
    },
    [],
  );

  const commitPendingStickerChanges = useCallback(async (): Promise<boolean> => {
    const currentDirty = dirtyStateRef.current;
    if (
      !currentDirty.dirtyCats &&
      currentDirty.deletedIds.length === 0 &&
      currentDirty.updatedCatStickerIds.length === 0
    ) {
      return true;
    }

    if (!authUser || !canSyncFirestore) {
      setDirtyState({ dirtyCats: false, deletedIds: [], updatedCatStickerIds: [] });
      return true;
    }

    setIsSavingStickers(true);
    let allOk = true;
    try {
      if (currentDirty.dirtyCats) {
        const ok = await persistMetaDoc(catOverridesRef.current, fieldOverridesRef.current);
        if (!ok) allOk = false;
      }

      for (const stickerId of currentDirty.updatedCatStickerIds) {
        const rec = recordsRef.current.find((r) => r.id === stickerId && !r.overridesId);
        if (!rec) continue;
        const ok = await upsertStickerDoc(rec, authUser.uid);
        if (ok) {
          remoteRecordsRef.current = remoteRecordsRef.current.map((r) =>
            r.id === rec.id ? rec : r,
          );
        } else {
          allOk = false;
        }
      }

      for (const safeId of currentDirty.deletedIds) {
        try {
          await deleteDoc(doc(db, 'cncStickers', safeId));
          remoteMetaRef.current.delete(safeId);
          knownRemoteIdsRef.current.delete(safeId);
          remoteRecordsRef.current = remoteRecordsRef.current.filter(
            (r) => toSafeDocId(r.id) !== safeId,
          );
        } catch (err) {
          allOk = false;
          logFirestoreError(err, OperationType.DELETE, `cncStickers/${safeId}`);
        }
      }

      if (allOk) {
        setDirtyState({ dirtyCats: false, deletedIds: [], updatedCatStickerIds: [] });
      }
      return allOk;
    } finally {
      setIsSavingStickers(false);
    }
  }, [authUser, canSyncFirestore, persistMetaDoc, upsertStickerDoc]);

  const discardPendingStickerChanges = useCallback(() => {
    setRecords(remoteRecordsRef.current);
    setCategoryOverrides(remoteCatsRef.current);
    setDirtyState({ dirtyCats: false, deletedIds: [], updatedCatStickerIds: [] });
  }, []);

  const value = useMemo<CustomStickerContextValue>(
    () => ({
      customStickers,
      overridesByBuiltInId,
      categoryOverrides,
      fieldOverrides,
      getEffectiveFields,
      setStickerFields,
      resetStickerFields,
      setStickerCategory,
      getVisualOverrideOrCustom,
      getStickerDefinition,
      saveNewSticker,
      updateExistingSticker,
      deleteCustomOrOverride,
      hasPendingStickerChanges,
      isSavingStickers,
      commitPendingStickerChanges,
      discardPendingStickerChanges,
    }),
    [
      customStickers,
      overridesByBuiltInId,
      categoryOverrides,
      fieldOverrides,
      getEffectiveFields,
      setStickerFields,
      resetStickerFields,
      setStickerCategory,
      getVisualOverrideOrCustom,
      getStickerDefinition,
      saveNewSticker,
      updateExistingSticker,
      deleteCustomOrOverride,
      hasPendingStickerChanges,
      isSavingStickers,
      commitPendingStickerChanges,
      discardPendingStickerChanges,
    ],
  );

  return React.createElement(CustomStickerContext.Provider, { value }, children);
};

export function useCustomStickers(): CustomStickerContextValue {
  const ctx = useContext(CustomStickerContext);
  if (!ctx) {
    return {
      customStickers: [],
      overridesByBuiltInId: {},
      categoryOverrides: {},
      fieldOverrides: {},
      getEffectiveFields: (_id, defaultFields) => defaultFields,
      setStickerFields: () => {},
      resetStickerFields: () => {},
      setStickerCategory: () => {},
      getVisualOverrideOrCustom: () => null,
      getStickerDefinition: () => null,
      saveNewSticker: () => ({
        id: '',
        name: '',
        category: 'fluted',
        elements: [],
        widthMm: 1200,
        heightMm: 400,
        createdAtMs: 0,
      }),
      updateExistingSticker: () => ({
        id: '',
        name: '',
        category: 'fluted',
        elements: [],
        widthMm: 1200,
        heightMm: 400,
        createdAtMs: 0,
      }),
      deleteCustomOrOverride: () => {},
      hasPendingStickerChanges: false,
      isSavingStickers: false,
      commitPendingStickerChanges: async () => true,
      discardPendingStickerChanges: () => {},
    };
  }
  return ctx;
}
