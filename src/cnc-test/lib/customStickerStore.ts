import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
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
const WORKSPACE_ID = 'geodecor';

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

  const remoteMetaRef = useRef<Map<string, RemoteStickerMeta>>(new Map());
  const migratedStickersRef = useRef<Set<string>>(new Set());
  const metaDocExistsRef = useRef(false);
  const migratedMetaRef = useRef(false);
  const catOverridesRef = useRef(categoryOverrides);
  const fieldOverridesRef = useRef(fieldOverrides);
  const recordsRef = useRef(records);

  catOverridesRef.current = categoryOverrides;
  fieldOverridesRef.current = fieldOverrides;
  recordsRef.current = records;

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

  const canSyncFirestore = Boolean(
    authUser &&
      authUser.emailVerified &&
      (authUser.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  );

  const persistMetaDoc = useCallback(
    async (
      nextCats: Record<string, StickerCategory>,
      nextFields: Record<string, StickerDimensionField[]>,
    ) => {
      if (!authUser || !canSyncFirestore) return;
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
      } catch (err) {
        logFirestoreError(err, OperationType.WRITE, 'cncStickerMeta/config');
      }
    },
    [authUser, canSyncFirestore],
  );

  // Live Firestore sync for saved custom stickers & built-in overrides
  useEffect(() => {
    if (!authUser || !canSyncFirestore) return;

    const stickersQuery = query(
      collection(db, 'cncStickers'),
      where('workspaceId', '==', WORKSPACE_ID),
      limit(200),
    );

    const unsubStickers = onSnapshot(
      stickersQuery,
      (snap) => {
        const remoteIds = new Set<string>();
        const remoteList: CustomStickerRecord[] = [];
        const nextMeta = new Map<string, RemoteStickerMeta>();

        snap.forEach((docSnap) => {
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

        remoteMetaRef.current = nextMeta;

        // One-time auto-migration for any local-only stickers saved before Firestore sync
        const localOnly = loadRecords().filter((item) => {
          const safeId = toSafeDocId(item.id);
          return !remoteIds.has(safeId) && !migratedStickersRef.current.has(safeId);
        });

        if (localOnly.length > 0) {
          localOnly.forEach((item) => {
            const safeId = toSafeDocId(item.id);
            migratedStickersRef.current.add(safeId);
            const payload = buildStickerCreatePayload({ ...item, id: safeId }, authUser.uid);
            void setDoc(doc(db, 'cncStickers', safeId), payload).catch((err) => {
              logFirestoreError(err, OperationType.CREATE, `cncStickers/${safeId}`);
            });
          });
        }

        const merged = [...remoteList, ...localOnly];
        merged.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setRecords(merged);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'cncStickers');
      },
    );

    const metaRef = doc(db, 'cncStickerMeta', 'config');
    const unsubMeta = onSnapshot(
      metaRef,
      (snap) => {
        if (snap.exists()) {
          metaDocExistsRef.current = true;
          const data = snap.data() as Record<string, unknown>;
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

          if (!migratedMetaRef.current) {
            migratedMetaRef.current = true;
            const localCats = loadCategoryOverrides();
            const localFields = loadFieldOverrides();
            let needsUpload = false;
            const mergedCats = { ...remoteCats };
            Object.entries(localCats).forEach(([k, v]) => {
              if (!(k in mergedCats)) {
                mergedCats[k] = v;
                needsUpload = true;
              }
            });
            const mergedFields = { ...remoteFields };
            Object.entries(localFields).forEach(([k, v]) => {
              if (!(k in mergedFields)) {
                mergedFields[k] = v;
                needsUpload = true;
              }
            });
            setCategoryOverrides(mergedCats);
            setFieldOverrides(mergedFields);
            if (needsUpload) {
              void persistMetaDoc(mergedCats, mergedFields);
            }
          } else {
            setCategoryOverrides(remoteCats);
            setFieldOverrides(remoteFields);
          }
        } else {
          metaDocExistsRef.current = false;
          if (!migratedMetaRef.current) {
            migratedMetaRef.current = true;
            const localCats = loadCategoryOverrides();
            const localFields = loadFieldOverrides();
            if (Object.keys(localCats).length > 0 || Object.keys(localFields).length > 0) {
              void persistMetaDoc(localCats, localFields);
            }
          }
        }
      },
      (err) => {
        logFirestoreError(err, OperationType.GET, 'cncStickerMeta/config');
      },
    );

    return () => {
      unsubStickers();
      unsubMeta();
    };
  }, [authUser, canSyncFirestore, persistMetaDoc]);

  const getEffectiveFields = useCallback(
    (stickerId: string, defaultFields: StickerDimensionField[]): StickerDimensionField[] => {
      const override = fieldOverrides[stickerId];
      return override !== undefined ? override : defaultFields;
    },
    [fieldOverrides],
  );

  const setStickerFields = useCallback(
    (stickerId: string, fields: StickerDimensionField[]) => {
      const clean = sanitizeFieldList(fields);
      const nextFields = {
        ...fieldOverridesRef.current,
        [stickerId]: clean,
      };
      setFieldOverrides(nextFields);
      void persistMetaDoc(catOverridesRef.current, nextFields);
    },
    [persistMetaDoc],
  );

  const resetStickerFields = useCallback(
    (stickerId: string) => {
      const nextFields = { ...fieldOverridesRef.current };
      delete nextFields[stickerId];
      setFieldOverrides(nextFields);
      void persistMetaDoc(catOverridesRef.current, nextFields);
    },
    [persistMetaDoc],
  );

  const setStickerCategory = useCallback(
    (stickerId: string, category: StickerCategory) => {
      const nextCats = { ...catOverridesRef.current, [stickerId]: category };
      setCategoryOverrides(nextCats);
      void persistMetaDoc(nextCats, fieldOverridesRef.current);

      const customTarget = recordsRef.current.find((r) => r.id === stickerId && !r.overridesId);
      if (customTarget) {
        const updated = { ...customTarget, category };
        setRecords((prev) =>
          prev.map((r) => (r.id === stickerId && !r.overridesId ? updated : r)),
        );
        if (authUser && canSyncFirestore) {
          const safeId = toSafeDocId(stickerId);
          const meta = remoteMetaRef.current.get(safeId);
          if (meta) {
            void updateDoc(doc(db, 'cncStickers', safeId), {
              name: updated.name.slice(0, 120),
              category: normalizeCat(updated.category),
              elements: sanitizeElementsForDb(updated.elements),
              widthMm: Math.min(6000, Math.max(100, Math.round(updated.widthMm))),
              heightMm: Math.min(6000, Math.max(100, Math.round(updated.heightMm))),
              updatedAt: serverTimestamp(),
            }).catch((err) => {
              logFirestoreError(err, OperationType.UPDATE, `cncStickers/${safeId}`);
            });
          } else {
            void setDoc(
              doc(db, 'cncStickers', safeId),
              buildStickerCreatePayload(updated, authUser.uid),
            ).catch((err) => {
              logFirestoreError(err, OperationType.CREATE, `cncStickers/${safeId}`);
            });
          }
        }
      }
    },
    [authUser, canSyncFirestore, persistMetaDoc],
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
        widthMm: Math.min(6000, Math.max(100, Math.round(params.widthMm))),
        heightMm: Math.min(6000, Math.max(100, Math.round(params.heightMm))),
        createdAtMs: Date.now(),
      };
      setRecords((prev) => [record, ...prev]);

      if (authUser && canSyncFirestore) {
        migratedStickersRef.current.add(safeId);
        void setDoc(
          doc(db, 'cncStickers', safeId),
          buildStickerCreatePayload(record, authUser.uid),
        ).catch((err) => {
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
      const cleanW = Math.min(6000, Math.max(100, Math.round(params.widthMm)));
      const cleanH = Math.min(6000, Math.max(100, Math.round(params.heightMm)));
      const cleanCat = normalizeCat(params.category);

      if (params.isBuiltIn) {
        const safeId = toSafeDocId(`ovr_${params.targetId}`);
        const existingMeta = remoteMetaRef.current.get(safeId);
        const record: CustomStickerRecord = {
          id: safeId,
          overridesId: params.targetId,
          name: (params.name.trim() || params.targetId).slice(0, 120),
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

        if (authUser && canSyncFirestore) {
          migratedStickersRef.current.add(safeId);
          if (existingMeta) {
            void updateDoc(doc(db, 'cncStickers', safeId), {
              name: record.name,
              category: record.category,
              elements: record.elements,
              widthMm: record.widthMm,
              heightMm: record.heightMm,
              overridesId: record.overridesId,
              updatedAt: serverTimestamp(),
            }).catch((err) => {
              logFirestoreError(err, OperationType.UPDATE, `cncStickers/${safeId}`);
            });
          } else {
            void setDoc(
              doc(db, 'cncStickers', safeId),
              buildStickerCreatePayload(record, authUser.uid),
            ).catch((err) => {
              logFirestoreError(err, OperationType.CREATE, `cncStickers/${safeId}`);
            });
          }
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

      if (authUser && canSyncFirestore) {
        if (existingMeta) {
          void updateDoc(doc(db, 'cncStickers', safeId), {
            name: updated.name,
            category: updated.category,
            elements: updated.elements,
            widthMm: updated.widthMm,
            heightMm: updated.heightMm,
            updatedAt: serverTimestamp(),
          }).catch((err) => {
            logFirestoreError(err, OperationType.UPDATE, `cncStickers/${safeId}`);
          });
        } else {
          void setDoc(
            doc(db, 'cncStickers', safeId),
            buildStickerCreatePayload(updated, authUser.uid),
          ).catch((err) => {
            logFirestoreError(err, OperationType.CREATE, `cncStickers/${safeId}`);
          });
        }
      }
      return updated;
    },
    [authUser, canSyncFirestore],
  );

  const deleteCustomOrOverride = useCallback(
    (idOrBuiltInId: string) => {
      const toDelete = recordsRef.current.filter(
        (r) => r.id === idOrBuiltInId || r.overridesId === idOrBuiltInId,
      );
      setRecords((prev) =>
        prev.filter(
          (r) => r.id !== idOrBuiltInId && r.overridesId !== idOrBuiltInId,
        ),
      );

      if (authUser && canSyncFirestore) {
        toDelete.forEach((rec) => {
          const safeId = toSafeDocId(rec.id);
          remoteMetaRef.current.delete(safeId);
          void deleteDoc(doc(db, 'cncStickers', safeId)).catch((err) => {
            logFirestoreError(err, OperationType.DELETE, `cncStickers/${safeId}`);
          });
        });
      }
    },
    [authUser, canSyncFirestore],
  );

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
    };
  }
  return ctx;
}
