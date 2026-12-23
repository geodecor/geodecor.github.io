import { LIMIT_WARN_RATIO } from '../types';

export type LimitCategoryKey =
  | 'orders'
  | 'catalog'
  | 'inventory'
  | 'requisitions'
  | 'chatMessages'
  | 'notifications'
  | 'trashAudit'
  | 'invites'
  | 'memberPrivate'
  | 'hiddenChatIds';

export interface LimitAlertItem {
  key: LimitCategoryKey;
  label: string;
  count: number;
  max: number;
  percentUsed: number;
  percentRemaining: number;
  oldestMonthKey: string | null;
  oldestMonthLabel: string | null;
  oldestMonthCount: number;
  deletable: boolean;
  readOnlyHint?: string;
}

const GEO_MONTH_NAMES = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

export function isNearLimit(count: number, max: number): boolean {
  if (max <= 0) return false;
  return count >= Math.ceil(max * LIMIT_WARN_RATIO);
}

export function monthKeyFromMs(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthKeyFromSafeId(id?: string | null): string {
  if (!id) return '';
  const match = id.match(/^0_(\d{13})_/);
  if (!match) return '';
  const ms = 9999999999999 - Number(match[1]);
  return monthKeyFromMs(ms);
}

export function monthKeyFromIsoDate(isoDate?: string | null): string {
  if (!isoDate) return '';
  const match = isoDate.match(/^(\d{4}-\d{2})/);
  return match ? match[1] : '';
}

export function formatMonthGeo(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = GEO_MONTH_NAMES[monthIdx];
  if (!monthName) return monthKey;
  return `${year} წლის ${monthName}`;
}

export function findOldestMonthBucket<T>(
  items: T[],
  getMonthKey: (item: T) => string
): { monthKey: string; monthLabel: string; items: T[] } | null {
  let oldestKey = '';
  const buckets = new Map<string, T[]>();

  for (const item of items) {
    const key = getMonthKey(item);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    if (!oldestKey || key < oldestKey) {
      oldestKey = key;
    }
    const existing = buckets.get(key);
    if (existing) {
      existing.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }

  if (!oldestKey) return null;
  const bucketItems = buckets.get(oldestKey) || [];
  if (bucketItems.length === 0) return null;

  return {
    monthKey: oldestKey,
    monthLabel: formatMonthGeo(oldestKey),
    items: bucketItems,
  };
}

export function buildLimitAlert<T>(params: {
  key: LimitCategoryKey;
  label: string;
  count: number;
  max: number;
  items?: T[];
  getMonthKey?: (item: T) => string;
  deletable?: boolean;
  readOnlyHint?: string;
}): LimitAlertItem | null {
  const { key, label, count, max, items, getMonthKey, deletable = true, readOnlyHint } = params;
  if (!isNearLimit(count, max)) return null;

  const percentUsed = Math.min(100, Math.round((count / max) * 1000) / 10);
  const percentRemaining = Math.max(0, Math.round((100 - percentUsed) * 10) / 10);

  const bucket =
    deletable && items && getMonthKey ? findOldestMonthBucket(items, getMonthKey) : null;

  return {
    key,
    label,
    count,
    max,
    percentUsed,
    percentRemaining,
    oldestMonthKey: bucket?.monthKey ?? null,
    oldestMonthLabel: bucket?.monthLabel ?? null,
    oldestMonthCount: bucket?.items.length ?? 0,
    deletable: deletable && Boolean(bucket),
    readOnlyHint,
  };
}
