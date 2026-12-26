import type { Timestamp } from 'firebase/firestore';

export const WORKSPACE_ID = 'geodecor';

export const WORKSPACE_LIMITS = {
  orders: 10000,
  catalog: 1000,
  inventory: 1000,
  requisitions: 500,
  chatMessages: 200,
  notifications: 100,
  trashAudit: 1000,
  invites: 500,
  memberPrivate: 500,
  hiddenChatIds: 500,
} as const;

export const ORDERS_PAGE_SIZE = 300;
export const NOTIFICATIONS_RETENTION_DAYS = 30;
export const TRASH_AUDIT_RETENTION_DAYS = 90;
export const LIMIT_WARN_RATIO = 0.9;

export type RoleId = 'admin' | 'operator' | 'accountant';
export type ThemeKey = 'steel' | 'light';
export type TabKey = 'orders' | 'catalog' | 'summary' | 'inventory';
export type OrderFilterKey = 'all' | 'unconfirmed' | 'awaiting_cut' | 'completed' | 'spam';
export type CatalogCategory =
  | 'MDF'
  | 'დაშპონილი MDF 1/2'
  | 'დაშპონილი MDF 1/1'
  | 'სტანდარტული';
export type ToolType = 'bit' | 'collet';

export type RateSlotIndex = 1 | 2 | 3 | 4 | 5;

export interface SummaryRateConfig {
  slot: RateSlotIndex;
  label: string;
  defaultLabel: string;
  percent: number;
  enabled: boolean;
}

export interface WorkspaceSettings {
  workspaceId: string;
  theme: ThemeKey;
  years: string[];
  rate1: number;
  rate2: number;
  rate1Label?: string;
  rate2Label?: string;
  rate3Enabled?: boolean;
  rate3Label?: string;
  rate3?: number;
  rate4Enabled?: boolean;
  rate4Label?: string;
  rate4?: number;
  rate5Enabled?: boolean;
  rate5Label?: string;
  rate5?: number;
  seeded: boolean;
  nextOrderSeq: number;
  updatedAt?: Timestamp;
}

export function getSummaryRateSlots(settings: WorkspaceSettings): SummaryRateConfig[] {
  const cleanLabel = (raw: string | undefined, fallback: string) => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed || fallback;
  };
  return [
    {
      slot: 1,
      label: cleanLabel(settings.rate1Label, 'განაკვეთი 1'),
      defaultLabel: 'განაკვეთი 1',
      percent: typeof settings.rate1 === 'number' ? settings.rate1 : 15,
      enabled: true,
    },
    {
      slot: 2,
      label: cleanLabel(settings.rate2Label, 'განაკვეთი 2'),
      defaultLabel: 'განაკვეთი 2',
      percent: typeof settings.rate2 === 'number' ? settings.rate2 : 9,
      enabled: true,
    },
    {
      slot: 3,
      label: cleanLabel(settings.rate3Label, 'განაკვეთი 3'),
      defaultLabel: 'განაკვეთი 3',
      percent: typeof settings.rate3 === 'number' ? settings.rate3 : 0,
      enabled: Boolean(settings.rate3Enabled),
    },
    {
      slot: 4,
      label: cleanLabel(settings.rate4Label, 'განაკვეთი 4'),
      defaultLabel: 'განაკვეთი 4',
      percent: typeof settings.rate4 === 'number' ? settings.rate4 : 0,
      enabled: Boolean(settings.rate4Enabled),
    },
    {
      slot: 5,
      label: cleanLabel(settings.rate5Label, 'განაკვეთი 5'),
      defaultLabel: 'განაკვეთი 5',
      percent: typeof settings.rate5 === 'number' ? settings.rate5 : 0,
      enabled: Boolean(settings.rate5Enabled),
    },
  ];
}

export interface MemberProfile {
  id: string;
  uid: string;
  workspaceId: string;
  displayName: string;
  role: RoleId;
  avatar: string;
  inviteId: string;
  photoURL?: string;
  isOnline?: boolean;
  lastSeenAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MemberPrivateInfo {
  id: string;
  uid: string;
  workspaceId: string;
  email: string;
  hiddenChatIds?: string[];
  chatClearedBeforeMs?: number;
  updatedAt?: Timestamp;
}

export interface TeamInvite {
  id: string;
  workspaceId: string;
  email: string;
  displayName: string;
  role: RoleId;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface OrderItem {
  name: string;
  qty: number;
  unitPrice: number;
  isCustom: boolean;
}

export interface OrderDoc {
  id: string;
  workspaceId: string;
  orderNumber: number;
  year: string;
  clientName: string;
  phone: string;
  email: string;
  items: OrderItem[];
  cncCost: number;
  totalCost: number;
  manualTotal: boolean;
  createdDate: string;
  confirmed: boolean;
  confirmedDate: string;
  completed: boolean;
  completedDate: string;
  needsInvoice?: boolean;
  taxId?: string;
  deletedAt?: Timestamp;
  isAdminDraft?: boolean;
  sourceOrderRef?: string;
  note: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const TRASH_RETENTION_DAYS = 30;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface TrashAuditDoc {
  id: string;
  workspaceId: string;
  orderId: string;
  orderNumber: number;
  clientName: string;
  deletedByUid: string;
  deletedByName: string;
  deletedByRole: RoleId;
  deletedByEmail: string;
  deletedAt?: Timestamp;
}

export interface CatalogItemDoc {
  id: string;
  workspaceId: string;
  name: string;
  category: CatalogCategory;
  price: number;
  sortOrder: number;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InventoryItemDoc {
  id: string;
  workspaceId: string;
  toolId: string;
  type: ToolType;
  code: string;
  name: string;
  specs: string;
  qty: number;
  minQty: number;
  sortOrder?: number;
  updatedAtText: string;
  updatedBy: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RequisitionItemDoc {
  id: string;
  workspaceId: string;
  invId: string;
  toolId: string;
  code: string;
  name: string;
  qty: number;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessageDoc {
  id: string;
  workspaceId: string;
  senderUid: string;
  senderRole: RoleId;
  senderName: string;
  senderPhotoUrl?: string;
  text: string;
  orderRef: string;
  timeText: string;
  createdAt?: Timestamp;
}

export interface NotificationDoc {
  id: string;
  workspaceId: string;
  actorUid: string;
  actorLabel: string;
  text: string;
  timeText: string;
  orderNumber: number;
  section?: TabKey;
  createdAt?: Timestamp;
}

export interface YearArchiveDoc {
  id: string;
  workspaceId: string;
  year: string;
  monthCounts: number[];
  monthCncTotals: number[];
  archivedOrdersCount: number;
  archivedBy: string;
  archivedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ToastMessage {
  id: string;
  text: string;
  type: 'info' | 'success' | 'warning';
  orderNumber?: number;
}

export const ROLE_META: Record<
  RoleId,
  {
    label: string;
    avatar: string;
    description: string;
    allowedTabs: TabKey[];
    defaultOrderFilter: OrderFilterKey;
  }
> = {
  admin: {
    label: 'ადმინი',
    avatar: 'ა',
    description: 'ყველა სექცია, გუნდი და დიზაინი',
    allowedTabs: ['orders', 'catalog', 'summary', 'inventory'],
    defaultOrderFilter: 'all',
  },
  operator: {
    label: 'CNC ოპერატორი',
    avatar: 'ო',
    description: 'შეკვეთები, მარაგი, კატალოგი და შეჯამება (ნახვა)',
    allowedTabs: ['orders', 'catalog', 'summary', 'inventory'],
    defaultOrderFilter: 'all',
  },
  accountant: {
    label: 'ბუღალტერი',
    avatar: 'ბ',
    description: 'შეკვეთები და ფასების კატალოგი',
    allowedTabs: ['orders', 'catalog'],
    defaultOrderFilter: 'all',
  },
};

export const TAB_META: Record<TabKey, { label: string }> = {
  orders: { label: 'შეკვეთები' },
  catalog: { label: 'ფასების კატალოგი' },
  summary: { label: 'წლიური შეჯამება' },
  inventory: { label: 'მარაგი' },
};

export const THEME_OPTIONS: { key: ThemeKey; label: string; dotClass: string }[] = [
  { key: 'steel', label: 'მუქი', dotClass: 'bg-[#151421] border-[#6d4aff]' },
  { key: 'light', label: 'ღია', dotClass: 'bg-white border-[#2563eb]' },
];

export const CATALOG_CATEGORIES: CatalogCategory[] = [
  'MDF',
  'დაშპონილი MDF 1/2',
  'დაშპონილი MDF 1/1',
  'სტანდარტული',
];

export const GEORGIAN_MONTHS = [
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

export const DEFAULT_YEARS = ['2025', '2026', '2027', '2028'];

export const STARTER_CATALOG: Array<{ name: string; category: CatalogCategory; price: number }> = [
  { name: 'დეტალები ხერხიდან', category: 'სტანდარტული', price: 0 },
  { name: 'მოტანილი დეტალები', category: 'სტანდარტული', price: 0 },
  { name: 'CXL 2800x2100', category: 'MDF', price: 220 },
  { name: '18მმ გოლი (2800x2100)', category: 'MDF', price: 172 },
  { name: '18მმ გოლი დიდი (3660x2100)', category: 'MDF', price: 210 },
  { name: '18მმ ორმხრივად ლამინირებული (3660x2100)', category: 'MDF', price: 250 },
  { name: '16მმ გოლი (2800x2100)', category: 'MDF', price: 156 },
  { name: '12მმ გოლი (2800x2100)', category: 'MDF', price: 123 },
  { name: '10მმ გოლი (2800x2100)', category: 'MDF', price: 107 },
  { name: '8მმ გოლი (2800x2100)', category: 'MDF', price: 92 },
  { name: '6მმ გოლი (2800x2100)', category: 'MDF', price: 72 },
  { name: '4მმ გოლი (2800x2200)', category: 'MDF', price: 53 },
  { name: '3მმ გოლი (2800x2070)', category: 'MDF', price: 45 },
  { name: '19მმ მუხა ნატურალური 1/2 (2800x2100)', category: 'დაშპონილი MDF 1/2', price: 630 },
  { name: '19მმ მუხა შედგენილი 1/1 (2800x2100)', category: 'დაშპონილი MDF 1/1', price: 720 },
  { name: '19მმ კაკალი/კაკალი 1/1 (2800x2100)', category: 'დაშპონილი MDF 1/1', price: 880 },
  { name: '19მმ მუხა ნატურალური A/A 1/1 (2800x2100)', category: 'დაშპონილი MDF 1/1', price: 720 },
  { name: '19მმ კაკალი/მუხა A/A 1/1 (2800x2100)', category: 'დაშპონილი MDF 1/1', price: 800 },
  { name: '17მმ მუხა ნატურალური 1/2 (2800x2100)', category: 'დაშპონილი MDF 1/2', price: 600 },
  { name: '17მმ მუხა შედგენილი 1/1 (2800x2100)', category: 'დაშპონილი MDF 1/1', price: 690 },
  { name: '9მმ მუხა ნატურალური 1/2 (2800x2100)', category: 'დაშპონილი MDF 1/2', price: 510 },
  { name: '9მმ მუხა ნატურალური 1/1 (2800x2100)', category: 'დაშპონილი MDF 1/1', price: 590 },
];

export const clampStr = (val: string, maxLen: number): string => {
  return String(val ?? '').trim().slice(0, maxLen);
};

export function clampNum(val: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export const SPAM_TO_TRASH_DAYS = 90;
export const SPAM_TO_TRASH_MS = SPAM_TO_TRASH_DAYS * 24 * 60 * 60 * 1000;

export function getOrderLastUpdateMs(order: OrderDoc, fallbackNowMs = Date.now()): number {
  return (
    order.updatedAt?.toMillis?.() ??
    order.createdAt?.toMillis?.() ??
    (order.createdDate ? new Date(`${order.createdDate}T00:00:00`).getTime() : fallbackNowMs)
  );
}

export function isOrderSpam(order: OrderDoc, nowMs = Date.now()): boolean {
  if (order.isAdminDraft || order.deletedAt || order.confirmed || order.completed) return false;
  const THREE_WEEKS_MS = 21 * 24 * 60 * 60 * 1000;
  const updatedMs = getOrderLastUpdateMs(order, nowMs);
  return Number.isFinite(updatedMs) && nowMs - updatedMs >= THREE_WEEKS_MS;
}

export function isOrderSpamExpiredToTrash(order: OrderDoc, nowMs = Date.now()): boolean {
  if (order.isAdminDraft || order.deletedAt || order.confirmed || order.completed) return false;
  const updatedMs = getOrderLastUpdateMs(order, nowMs);
  return Number.isFinite(updatedMs) && nowMs - updatedMs >= SPAM_TO_TRASH_MS;
}
