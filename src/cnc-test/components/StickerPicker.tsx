import React, { useMemo, useState } from 'react';
import { Pencil, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import {
  buildDefinitionFromCustom,
  CustomStickerRecord,
  useCustomStickers,
} from '../lib/customStickerStore';
import {
  isVerticalStickerDef,
  STICKER_CATEGORIES,
  STICKER_DEFINITIONS,
  StickerCategory,
  StickerDefinition,
  StickerSvg,
} from './StickerSvgs';

interface StickerPickerProps {
  onAddSticker: (def: StickerDefinition) => void;
  onEditSticker?: (
    def: StickerDefinition,
    isBuiltIn: boolean,
    existingCustom?: CustomStickerRecord,
  ) => void;
  disabled?: boolean;
  count: number;
  maxCount: number;
}

type PickerTab = 'all' | StickerCategory;

interface PickerEntry {
  def: StickerDefinition;
  effectiveCategory: StickerCategory;
  isBuiltIn: boolean;
  customRecord?: CustomStickerRecord;
  isOverridden: boolean;
}

export const StickerPicker: React.FC<StickerPickerProps> = ({
  onAddSticker,
  onEditSticker,
  disabled = false,
  count,
  maxCount,
}) => {
  const {
    customStickers,
    overridesByBuiltInId,
    categoryOverrides,
    setStickerCategory,
    deleteCustomOrOverride,
    hasPendingStickerChanges,
    isSavingStickers,
    commitPendingStickerChanges,
    discardPendingStickerChanges,
  } = useCustomStickers();
  const [activeCat, setActiveCat] = useState<PickerTab>('all');
  const [saveNotice, setSaveNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleCommitStickers = async () => {
    setSaveNotice(null);
    const ok = await commitPendingStickerChanges();
    setSaveNotice(
      ok
        ? { type: 'ok', text: 'სტიკერების ცვლილებები შენახულია.' }
        : { type: 'err', text: 'შენახვა ვერ მოხერხდა, სცადეთ თავიდან.' },
    );
    window.setTimeout(() => setSaveNotice(null), 2800);
  };

  const allEntries = useMemo<PickerEntry[]>(() => {
    const customEntries: PickerEntry[] = customStickers.map((record) => {
      const def = buildDefinitionFromCustom(record);
      const effectiveCategory = categoryOverrides[record.id] || def.category;
      return {
        def: { ...def, category: effectiveCategory },
        effectiveCategory,
        isBuiltIn: false,
        customRecord: record,
        isOverridden: false,
      };
    });
    const builtInEntries: PickerEntry[] = STICKER_DEFINITIONS.map((def) => {
      const effectiveCategory = categoryOverrides[def.id] || def.category;
      return {
        def: { ...def, category: effectiveCategory },
        effectiveCategory,
        isBuiltIn: true,
        customRecord: overridesByBuiltInId[def.id],
        isOverridden: Boolean(overridesByBuiltInId[def.id]),
      };
    });
    return [...customEntries, ...builtInEntries];
  }, [customStickers, overridesByBuiltInId, categoryOverrides]);

  const counts = useMemo(() => {
    const map: Record<PickerTab, number> = {
      all: allEntries.length,
      facades: 0,
      fluted: 0,
      glass_facades: 0,
      doors: 0,
      handles: 0,
    };
    allEntries.forEach(({ effectiveCategory }) => {
      map[effectiveCategory] += 1;
    });
    return map;
  }, [allEntries]);

  const tabs: { id: PickerTab; label: string }[] = [
    { id: 'all', label: `ყველა (${counts.all})` },
    ...STICKER_CATEGORIES.map((cat) => ({
      id: cat.id,
      label: `${cat.label} (${counts[cat.id]})`,
    })),
  ];

  const visibleEntries = useMemo(() => {
    if (activeCat === 'all') return allEntries;
    return allEntries.filter((e) => e.effectiveCategory === activeCat);
  }, [activeCat, allEntries]);

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-border space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">სტიკერების ბიბლიოთეკა</h2>
          <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
            {count}/{maxCount} ფორმა
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveCat(tab.id)}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeCat === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {(hasPendingStickerChanges || saveNotice) && (
        <div
          className="px-3 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2 text-[11px]"
          style={
            hasPendingStickerChanges
              ? {
                  backgroundColor: 'var(--status-warn-bg)',
                  color: 'var(--status-warn)',
                }
              : {
                  backgroundColor:
                    saveNotice?.type === 'err'
                      ? 'var(--status-danger-bg)'
                      : 'var(--status-success-bg, var(--muted))',
                  color:
                    saveNotice?.type === 'err'
                      ? 'var(--status-danger)'
                      : 'var(--status-success)',
                }
          }
        >
          {hasPendingStickerChanges ? (
            <>
              <span className="font-medium leading-tight">
                შეუნახავი ცვლილებები (მხოლოდ თქვენთან)
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isSavingStickers}
                  onClick={() => {
                    discardPendingStickerChanges();
                    setSaveNotice(null);
                  }}
                  className="px-2 py-1 text-[10.5px] font-medium text-foreground bg-card border border-border hover:bg-muted rounded transition-colors cursor-pointer disabled:opacity-50"
                >
                  გაუქმება
                </button>
                <button
                  type="button"
                  disabled={isSavingStickers}
                  onClick={() => void handleCommitStickers()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-semibold text-primary-foreground bg-primary hover:opacity-90 rounded transition-opacity cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  {isSavingStickers ? 'ინახება...' : 'შენახვა'}
                </button>
              </div>
            </>
          ) : (
            <span className="font-medium">{saveNotice?.text}</span>
          )}
        </div>
      )}

      {visibleEntries.length === 0 ? (
        <div className="p-6 text-center text-xs text-muted-foreground leading-relaxed">
          ამ კატეგორიაში ჯერ სტიკერი არ არის. სხვა სტიკერზე აირჩიეთ ეს კატეგორია ან დახაზეთ ახალი ფორმა ქვედა განყოფილებაში.
        </div>
      ) : (
        <div className="p-3 grid grid-cols-2 gap-2 max-h-[560px] overflow-y-auto">
          {visibleEntries.map(({ def, effectiveCategory, isBuiltIn, customRecord, isOverridden }) => {
            const isVertical = isVerticalStickerDef(def);
            return (
              <div
                key={def.id}
                className={`group relative bg-muted/30 hover:bg-muted/60 border rounded-lg transition-colors flex flex-col ${
                  isOverridden || !isBuiltIn
                    ? 'border-primary/40 hover:border-primary'
                    : 'border-border hover:border-primary'
                }`}
              >
                {/* Hover action buttons (sibling to main add button, never nested) */}
                {(onEditSticker || isOverridden || !isBuiltIn) && (
                  <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity bg-popover/95 border border-border rounded-md p-0.5 shadow-sm">
                    {onEditSticker && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditSticker(def, isBuiltIn, customRecord);
                        }}
                        title="ვიზუალის რედაქტირება"
                        className="p-1 text-muted-foreground hover:text-primary hover:bg-muted rounded transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    )}
                    {isBuiltIn && isOverridden && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCustomOrOverride(def.id);
                        }}
                        title="საწყისი ვიზუალის დაბრუნება"
                        className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                    {!isBuiltIn && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCustomOrOverride(def.id);
                        }}
                        title="სტიკერის წაშლა"
                        className="p-1 text-muted-foreground hover:text-destructive hover:bg-muted rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAddSticker(def)}
                  className="text-left p-2 pb-1.5 disabled:opacity-40 flex flex-col gap-1.5 w-full cursor-pointer"
                >
                  <div
                    className={`w-full flex items-center justify-center bg-white rounded-md p-1 border border-border/60 ${
                      isVertical ? 'h-20' : 'h-12'
                    }`}
                  >
                    <StickerSvg
                      stickerId={def.id}
                      className={isVertical ? 'h-full w-auto' : 'w-full h-full'}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-border/60">
                    <span className="text-[10px] leading-tight text-foreground font-medium truncate">
                      {def.name}
                    </span>
                    <Plus className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                  </div>
                </button>

                {/* Per-sticker Category Assignment Selector (sibling outside button) */}
                <div className="px-2 pb-1.5">
                  <select
                    value={effectiveCategory}
                    onChange={(e) =>
                      setStickerCategory(def.id, e.target.value as StickerCategory)
                    }
                    title="კატეგორიის შეცვლა"
                    aria-label={`${def.name} კატეგორია`}
                    className="w-full text-[9.5px] text-muted-foreground hover:text-foreground bg-transparent border border-transparent hover:border-border focus:border-primary focus:bg-background rounded px-1 py-0.5 focus:outline-none transition-colors cursor-pointer"
                  >
                    {STICKER_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id} className="bg-popover text-popover-foreground">
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
