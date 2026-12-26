import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DrawingElement } from '../types/cnc';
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
        out[k] = v
          .filter((f) => f && typeof f.key === 'string' && typeof f.label === 'string')
          .map((f) => ({
            key: String(f.key).trim(),
            label: String(f.label).trim(),
            placeholder: typeof f.placeholder === 'string' ? f.placeholder : '',
            ...(typeof f.unit === 'string' && f.unit.trim() ? { unit: f.unit.trim() } : {}),
          }));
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

  useEffect(() => {
    saveRecords(records);
  }, [records]);

  useEffect(() => {
    saveCategoryOverrides(categoryOverrides);
  }, [categoryOverrides]);

  useEffect(() => {
    saveFieldOverrides(fieldOverrides);
  }, [fieldOverrides]);

  const getEffectiveFields = useCallback(
    (stickerId: string, defaultFields: StickerDimensionField[]): StickerDimensionField[] => {
      const override = fieldOverrides[stickerId];
      return override !== undefined ? override : defaultFields;
    },
    [fieldOverrides],
  );

  const setStickerFields = useCallback(
    (stickerId: string, fields: StickerDimensionField[]) => {
      setFieldOverrides((prev) => ({
        ...prev,
        [stickerId]: fields.map((f) => ({
          key: f.key.trim(),
          label: f.label.trim(),
          placeholder: f.placeholder || '',
          ...(f.unit && f.unit.trim() ? { unit: f.unit.trim() } : {}),
        })),
      }));
    },
    [],
  );

  const resetStickerFields = useCallback((stickerId: string) => {
    setFieldOverrides((prev) => {
      const next = { ...prev };
      delete next[stickerId];
      return next;
    });
  }, []);

  const setStickerCategory = useCallback((stickerId: string, category: StickerCategory) => {
    setCategoryOverrides((prev) => ({ ...prev, [stickerId]: category }));
    // Also update custom record directly if this is a user-created sticker
    setRecords((prev) =>
      prev.map((r) => (r.id === stickerId && !r.overridesId ? { ...r, category } : r)),
    );
  }, []);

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
      const record: CustomStickerRecord = {
        id: `cstk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: params.name.trim() || 'ახალი ფორმა',
        category: params.category,
        elements: params.elements.map((el) => ({
          ...el,
          points: el.points.map((p) => ({ ...p })),
        })),
        widthMm: Math.max(100, Math.round(params.widthMm)),
        heightMm: Math.max(100, Math.round(params.heightMm)),
        createdAtMs: Date.now(),
      };
      setRecords((prev) => [record, ...prev]);
      return record;
    },
    [],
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
      const clonedEls = params.elements.map((el) => ({
        ...el,
        points: el.points.map((p) => ({ ...p })),
      }));
      const cleanW = Math.max(100, Math.round(params.widthMm));
      const cleanH = Math.max(100, Math.round(params.heightMm));

      if (params.isBuiltIn) {
        const record: CustomStickerRecord = {
          id: `ovr_${params.targetId}`,
          overridesId: params.targetId,
          name: params.name.trim(),
          category: params.category,
          elements: clonedEls,
          widthMm: cleanW,
          heightMm: cleanH,
          createdAtMs: Date.now(),
        };
        setRecords((prev) => [
          ...prev.filter((r) => r.overridesId !== params.targetId),
          record,
        ]);
        return record;
      }

      let updated: CustomStickerRecord = {
        id: params.targetId,
        name: params.name.trim(),
        category: params.category,
        elements: clonedEls,
        widthMm: cleanW,
        heightMm: cleanH,
        createdAtMs: Date.now(),
      };
      setRecords((prev) =>
        prev.map((r) => {
          if (r.id === params.targetId) {
            updated = {
              ...r,
              name: params.name.trim() || r.name,
              category: params.category,
              elements: clonedEls,
              widthMm: cleanW,
              heightMm: cleanH,
            };
            return updated;
          }
          return r;
        }),
      );
      return updated;
    },
    [],
  );

  const deleteCustomOrOverride = useCallback((idOrBuiltInId: string) => {
    setRecords((prev) =>
      prev.filter(
        (r) => r.id !== idOrBuiltInId && r.overridesId !== idOrBuiltInId,
      ),
    );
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
