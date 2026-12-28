import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  Copy,
  Eye,
  LogOut,
  Mail,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { auth, db, handleFirestoreError, logFirestoreError, OperationType } from './firebase';
import {
  type CatalogCategory,
  type CatalogItemDoc,
  type ChatMessageDoc,
  clampNum,
  clampStr,
  DEFAULT_YEARS,
  getSummaryRateSlots,
  type InventoryItemDoc,
  isOrderSpam,
  isOrderSpamExpiredToTrash,
  type MemberPrivateInfo,
  type MemberProfile,
  type NotificationDoc,
  NOTIFICATIONS_RETENTION_DAYS,
  type OrderDoc,
  type OrderFilterKey,
  ORDERS_PAGE_SIZE,
  type RequisitionItemDoc,
  ROLE_META,
  type RoleId,
  STARTER_CATALOG,
  TAB_META,
  type TabKey,
  type TeamInvite,
  THEME_OPTIONS,
  type ThemeKey,
  type ToolType,
  TRASH_AUDIT_RETENTION_DAYS,
  TRASH_RETENTION_MS,
  type TrashAuditDoc,
  WORKSPACE_ID,
  WORKSPACE_LIMITS,
  type WorkspaceSettings,
  type YearArchiveDoc,
} from './types';
import {
  computeMonthlyCompletedTotalsByYear,
  exportYearOrdersToExcel,
  mergeArchiveArrays,
} from './utils/yearArchive';
import {
  formatGel,
  generateSafeId,
  getNameInitial,
  getNowFormatted,
  getTimeShort,
  getTodayIso,
  playNotificationChime,
} from './utils/format';
import { AuthScreen } from './components/AuthScreen';
import { OrdersTab } from './components/OrdersTab';
import { type OrderFormPayload, OrderModal } from './components/OrderModal';
import { CatalogTab } from './components/CatalogTab';
import { type RatePatch, SummaryTab } from './components/SummaryTab';
import { InventoryTab } from './components/InventoryTab';
import { TeamModal } from './components/TeamModal';
import { TrashModal } from './components/TrashModal';
import { ChatWidget } from './components/ChatWidget';
import { LimitAlertsMenu } from './components/LimitAlertsMenu';
const CncTestApp = React.lazy(() => import('./cnc-test/CncTestApp'));
const CNC_TEST_ADMIN_EMAIL = 'geodecorcnc@gmail.com';
const isCncTestPath = () =>
  typeof window !== 'undefined' &&
  window.location.pathname.replace(/\/+$/, '') === '/cnc-test';
import {
  buildLimitAlert,
  findOldestMonthBucket,
  type LimitAlertItem,
  type LimitCategoryKey,
  monthKeyFromIsoDate,
  monthKeyFromMs,
  monthKeyFromSafeId,
} from './utils/limitAlerts';
import {
  partitionExcelOrderRows,
  type ParsedInventoryRow,
  type ParsedOrderRow,
} from './utils/excelImport';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Toaster } from '@/components/ui/sonner';
import { OfflineBanner, PWAInstallMenuItem } from './components/PWAControls';

const LEGACY_LOCAL_KEY = 'GEODECOR_CNC_STATE_V4';
const SOUND_PREF_KEY = 'GEODECOR_SOUND_ENABLED';
const LAST_NOTIF_SEEN_KEY = 'GEODECOR_LAST_NOTIF_SEEN';
const LAST_CHAT_SEEN_KEY = 'GEODECOR_LAST_CHAT_SEEN';
const USER_THEME_PREF_KEY = 'GEODECOR_USER_THEME';
const VALID_THEMES: ThemeKey[] = ['steel', 'light'];

function isThemeKey(val: string | null): val is ThemeKey {
  return !!val && (VALID_THEMES as string[]).includes(val);
}

function normalizeLegacyTheme(val: string | null): ThemeKey | null {
  if (isThemeKey(val)) return val;
  if (val === 'graphite') return 'steel';
  if (val === 'industrial') return 'light';
  return null;
}

function readSavedUserTheme(userUid?: string | null): ThemeKey | null {
  try {
    if (userUid) {
      const perUser = normalizeLegacyTheme(localStorage.getItem(`${USER_THEME_PREF_KEY}_${userUid}`));
      if (perUser) return perUser;
    }
    return normalizeLegacyTheme(localStorage.getItem(USER_THEME_PREF_KEY));
  } catch {
    return null;
  }
}

function sanitizePhotoUrl(url?: string | null): string {
  const clean = clampStr(url || '', 500);
  return clean.startsWith('https://') ? clean : '';
}

function inferNotificationSection(n: NotificationDoc): TabKey {
  if (
    n.section === 'orders' ||
    n.section === 'catalog' ||
    n.section === 'summary' ||
    n.section === 'inventory'
  ) {
    return n.section;
  }
  const txt = n.text || '';
  if (txt.includes('მარაგ')) return 'inventory';
  if (txt.includes('კატალოგ')) return 'catalog';
  if (txt.includes('წლიური შეჯამებ')) return 'summary';
  return 'orders';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [verificationCheckCount, setVerificationCheckCount] = useState(0);
  const [resendingVerify, setResendingVerify] = useState(false);

  const [checkingVerify, setCheckingVerify] = useState(false);

  const [memberProfile, setMemberProfile] = useState<MemberProfile | null>(null);
  const [accessState, setAccessState] = useState<'loading' | 'granted' | 'pending' | 'error'>(
    'loading'
  );
  const [accessError, setAccessError] = useState('');

  // Admin-only UI preview of other roles (server rules remain enforced by real role)
  const [previewRole, setPreviewRole] = useState<RoleId | null>(null);

  const [settings, setSettings] = useState<WorkspaceSettings>({
    workspaceId: WORKSPACE_ID,
    theme: 'light',
    years: DEFAULT_YEARS,
    rate1: 15,
    rate2: 9,
    seeded: false,
    nextOrderSeq: 1,
  });
  const [settingsDocExists, setSettingsDocExists] = useState(false);

  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [ordersPageLimit, setOrdersPageLimit] = useState<number>(ORDERS_PAGE_SIZE);
  const [crossYearSummaryOrders, setCrossYearSummaryOrders] = useState<OrderDoc[]>([]);
  const [yearCompletedExtraOrders, setYearCompletedExtraOrders] = useState<OrderDoc[]>([]);
  const [yearArchive, setYearArchive] = useState<YearArchiveDoc | null>(null);
  const [crossYearCheckedYear, setCrossYearCheckedYear] = useState<string>('');
  const [checkingCrossYear, setCheckingCrossYear] = useState(false);
  const [archivingYear, setArchivingYear] = useState(false);
  const [catalog, setCatalog] = useState<CatalogItemDoc[]>([]);
  const [inventory, setInventory] = useState<InventoryItemDoc[]>([]);
  const [requisitions, setRequisitions] = useState<RequisitionItemDoc[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageDoc[]>([]);
  const [hiddenChatIds, setHiddenChatIds] = useState<string[]>([]);
  const [chatClearedBeforeMs, setChatClearedBeforeMs] = useState<number>(0);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);

  // Admin Team Modal collections (subscribed only while modal open)
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [membersList, setMembersList] = useState<MemberProfile[]>([]);
  const [memberEmailsMap, setMemberEmailsMap] = useState<Record<string, MemberPrivateInfo>>({});
  const [invitesList, setInvitesList] = useState<TeamInvite[]>([]);

  // Trash Modal & Admin-only deletion audit (subscribed only while modal open for Admin)
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [trashAuditMap, setTrashAuditMap] = useState<Record<string, TrashAuditDoc>>({});
  // Strictly admin-only draft orders awaiting activation into /orders
  const [draftOrders, setDraftOrders] = useState<OrderDoc[]>([]);
  const purgedTrashIdsRef = useRef<Set<string>>(new Set());
  const autoTrashedSpamIdsRef = useRef<Set<string>>(new Set());
  const cleanedHistoryRef = useRef<{ notifs: boolean; chat: boolean; audit: boolean }>({
    notifs: false,
    chat: false,
    audit: false,
  });

  const [activeTab, setActiveTab] = useState<TabKey>('orders');
  const [cncTabActive, setCncTabActive] = useState(false);
  const [orderFilter, setOrderFilter] = useState<OrderFilterKey>('all');
  const [currentYear, setCurrentYear] = useState<string>('2026');
  const [highlightedOrderNumber, setHighlightedOrderNumber] = useState<number | null>(null);

  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderDoc | null>(null);
  const [addYearModalOpen, setAddYearModalOpen] = useState(false);
  const [newYearInput, setNewYearInput] = useState('2029');
  const [profileNameModalOpen, setProfileNameModalOpen] = useState(false);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [savingProfileName, setSavingProfileName] = useState(false);

  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SOUND_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [lastNotifSeenMs, setLastNotifSeenMs] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(LAST_NOTIF_SEEN_KEY) || '0');
    } catch {
      return 0;
    }
  });
  const [lastChatSeenMs, setLastChatSeenMs] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(LAST_CHAT_SEEN_KEY) || '0');
    } catch {
      return 0;
    }
  });

  const [seedingBusy, setSeedingBusy] = useState(false);
  const [limitBusyKey, setLimitBusyKey] = useState<LimitCategoryKey | null>(null);
  const [hasLegacyBackup, setHasLegacyBackup] = useState<boolean>(() => {
    try {
      return !!localStorage.getItem(LEGACY_LOCAL_KEY);
    } catch {
      return false;
    }
  });

  const [userTheme, setUserTheme] = useState<ThemeKey | null>(() => readSavedUserTheme(null));
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());
  const [failedOnlinePhotos, setFailedOnlinePhotos] = useState<Record<string, boolean>>({});
  const [notifsLoaded, setNotifsLoaded] = useState(false);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [browserNotifPermission, setBrowserNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const prevChatCountRef = useRef<number>(0);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifBaselineReadyRef = useRef<boolean>(false);
  const autoCatalogSeedAttemptedRef = useRef<boolean>(false);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const chatOpenRef = useRef<boolean>(chatOpen);

  const realRole: RoleId | null = memberProfile?.role ?? null;
  const effectiveRole: RoleId =
    realRole === 'admin' && previewRole ? previewRole : realRole || 'accountant';
  const isRealAdmin = realRole === 'admin';
  const isEffectiveAdmin = effectiveRole === 'admin';
  const isRealFullStaff = realRole === 'admin' || realRole === 'operator';
  const allowedTabs = ROLE_META[effectiveRole].allowedTabs;

  const [isCncTestRoute, setIsCncTestRoute] = useState<boolean>(() => isCncTestPath());
  const isCncTestAdmin =
    isRealAdmin &&
    accessState === 'granted' &&
    (firebaseUser?.email || '').trim().toLowerCase() === CNC_TEST_ADMIN_EMAIL;

  useEffect(() => {
    const syncRoute = () => setIsCncTestRoute(isCncTestPath());
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  useEffect(() => {
    if (isCncTestRoute && authReady && firebaseUser && accessState === 'granted' && !isCncTestAdmin) {
      window.history.replaceState(null, '', '/');
      setIsCncTestRoute(false);
    }
  }, [isCncTestRoute, authReady, firebaseUser, accessState, isCncTestAdmin]);

  const closeCncTest = useCallback(() => {
    if (isCncTestPath()) {
      window.history.pushState(null, '', '/');
    }
    setIsCncTestRoute(false);
  }, []);

  const cncCatalogItems = useMemo(
    () =>
      [...catalog]
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((c) => ({ name: c.name, category: c.category, price: c.price })),
    [catalog]
  );

  const activeTheme: ThemeKey =
    userTheme || normalizeLegacyTheme(settings.theme ?? null) || 'light';
  const isDarkTheme = activeTheme === 'steel';

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);

  // Load saved per-user theme & chat visibility cache whenever signed-in user changes
  useEffect(() => {
    const userId = firebaseUser?.uid;
    const saved = readSavedUserTheme(userId);
    if (saved) setUserTheme(saved);
    if (!userId) return;
    try {
      const rawHidden = localStorage.getItem(`GEODECOR_CHAT_HIDDEN_${userId}`);
      if (rawHidden) {
        const parsed = JSON.parse(rawHidden);
        if (Array.isArray(parsed)) {
          setHiddenChatIds(parsed.filter((id): id is string => typeof id === 'string'));
        }
      }
      const rawCleared = Number(localStorage.getItem(`GEODECOR_CHAT_CLEARED_${userId}`) || '0');
      if (Number.isFinite(rawCleared) && rawCleared > 0) {
        setChatClearedBeforeMs(rawCleared);
      }
    } catch {}
  }, [firebaseUser?.uid]);

  // Apply theme attribute & .dark class in lockstep for shadcn/ui
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme);
    document.documentElement.classList.toggle('dark', isDarkTheme);
  }, [activeTheme, isDarkTheme]);

  const activeRoleKey: RoleId | null =
    accessState === 'granted' && realRole ? effectiveRole : null;

  // Apply default orders filter whenever a user signs in or switches role preview
  useEffect(() => {
    if (activeRoleKey) {
      setOrderFilter(ROLE_META[activeRoleKey].defaultOrderFilter);
    }
  }, [activeRoleKey]);

  // Keep activeTab valid when role changes
  useEffect(() => {
    if (!allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
    if (cncTabActive && (!isEffectiveAdmin || !isCncTestAdmin)) {
      setCncTabActive(false);
    }
  }, [allowedTabs, activeTab, cncTabActive, isEffectiveAdmin, isCncTestAdmin]);

  // Close notifications panel on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (notifDropdownOpen && !target.closest('[data-notif-wrap]')) {
        setNotifDropdownOpen(false);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [notifDropdownOpen]);

  const showToast = useCallback(
    (text: string, type: 'info' | 'success' | 'warning' = 'info') => {
      if (type === 'success') toast.success(text);
      else if (type === 'warning') toast.warning(text);
      else toast.info(text);
    },
    []
  );

  // 1. Firebase Auth subscription
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setMemberProfile(null);
        setAccessState('loading');
        setAccessError('');
        setPreviewRole(null);
        setActiveTab('orders');
        setNotifsLoaded(false);
        setCatalogLoaded(false);
        setSettingsDocExists(false);
        setHiddenChatIds([]);
        setChatClearedBeforeMs(0);
        setTrashModalOpen(false);
        setTrashAuditMap({});
        purgedTrashIdsRef.current.clear();
        autoTrashedSpamIdsRef.current.clear();
        notifBaselineReadyRef.current = false;
        autoCatalogSeedAttemptedRef.current = false;
        seenNotifIdsRef.current.clear();
      }
    });
    return unsub;
  }, []);

  // 2. Provision / verify staff membership on login
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (!firebaseUser.emailVerified) return;

    let cancelled = false;

    const resolveMembership = async () => {
      setAccessState('loading');
      setAccessError('');
      const uid = firebaseUser.uid;
      const emailLower = (firebaseUser.email || '').trim().toLowerCase();
      const authPhotoUrl = sanitizePhotoUrl(firebaseUser.photoURL);
      let opType: OperationType = OperationType.GET;
      let opPath = `members/${uid}`;

      const withTimeout = <T,>(promise: Promise<T>, label: string, ms = 15000): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const timer = window.setTimeout(() => {
            reject(new Error(`timeout:${label}`));
          }, ms);
          promise.then(
            (val) => {
              window.clearTimeout(timer);
              resolve(val);
            },
            (err) => {
              window.clearTimeout(timer);
              reject(err);
            }
          );
        });

      let claimEmailVerified: boolean | null = null;
      try {
        // Ensure the JWT ID token reflects email_verified: true before Firestore rules check it
        let tokenResult = await withTimeout(
          firebaseUser.getIdTokenResult(false),
          'getIdTokenResult'
        );
        claimEmailVerified = Boolean(tokenResult.claims.email_verified);
        if (!claimEmailVerified) {
          await withTimeout(firebaseUser.reload(), 'reloadUser').catch(() => {});
          tokenResult = await withTimeout(
            firebaseUser.getIdTokenResult(true),
            'getIdTokenResultRefresh'
          );
          claimEmailVerified = Boolean(tokenResult.claims.email_verified);
          await new Promise((r) => window.setTimeout(r, 400));
        }

        const memberRef = doc(db, 'members', uid);
        opType = OperationType.GET;
        opPath = `members/${uid}`;
        let snap;
        const retryDelays = [400, 1000];
        for (let attempt = 0; ; attempt++) {
          try {
            snap = await withTimeout(getDoc(memberRef), `getDoc(${opPath},a${attempt})`);
            break;
          } catch (attemptErr) {
            const attemptCode = (attemptErr as { code?: string })?.code || '';
            if (attemptCode === 'permission-denied' && attempt < retryDelays.length) {
              tokenResult = await withTimeout(
                firebaseUser.getIdTokenResult(true),
                `getIdTokenRetry(${attempt})`
              );
              claimEmailVerified = Boolean(tokenResult.claims.email_verified);
              await new Promise((r) => window.setTimeout(r, retryDelays[attempt]));
              continue;
            }
            throw attemptErr;
          }
        }

        if (snap.exists()) {
          const data = snap.data() as Omit<MemberProfile, 'id'>;
          const syncedPhoto = authPhotoUrl || data.photoURL || '';
          if (!cancelled) {
            setMemberProfile({ id: snap.id, ...data, photoURL: syncedPhoto });
            setAccessState('granted');
          }
          if (authPhotoUrl && authPhotoUrl !== (data.photoURL || '')) {
            await updateDoc(memberRef, {
              photoURL: authPhotoUrl,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          if (emailLower) {
            await setDoc(
              doc(db, 'memberPrivate', uid),
              {
                uid,
                workspaceId: WORKSPACE_ID,
                email: emailLower,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {});
          }
          if (data.role === 'admin') {
            const settingsRef = doc(db, 'settings', 'workspace');
            opType = OperationType.GET;
            opPath = 'settings/workspace';
            const settingsSnap = await getDoc(settingsRef);
            if (!settingsSnap.exists()) {
              opType = OperationType.CREATE;
              opPath = 'settings/workspace';
              await setDoc(settingsRef, {
                workspaceId: WORKSPACE_ID,
                theme: 'light',
                years: DEFAULT_YEARS,
                rate1: 15,
                rate2: 9,
                seeded: false,
                nextOrderSeq: 1,
                updatedAt: serverTimestamp(),
              });
            } else {
              const s = settingsSnap.data() as Partial<WorkspaceSettings>;
              const repair: Record<string, unknown> = {};
              if (!isThemeKey(s.theme ?? null)) repair.theme = 'light';
              if (!Array.isArray(s.years) || s.years.length === 0) repair.years = DEFAULT_YEARS;
              if (typeof s.rate1 !== 'number') repair.rate1 = 15;
              if (typeof s.rate2 !== 'number') repair.rate2 = 9;
              if (typeof s.seeded !== 'boolean') repair.seeded = false;
              if (typeof s.nextOrderSeq !== 'number') repair.nextOrderSeq = 1;
              if (Object.keys(repair).length > 0) {
                opType = OperationType.UPDATE;
                opPath = 'settings/workspace';
                await updateDoc(settingsRef, {
                  ...repair,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
          return;
        }

        // Check for an Admin-issued invite matching verified email
        if (emailLower && firebaseUser.emailVerified) {
          opType = OperationType.LIST;
          opPath = 'invites';
          const invQ = query(
            collection(db, 'invites'),
            where('workspaceId', '==', WORKSPACE_ID),
            where('email', '==', emailLower),
            limit(1)
          );
          const invSnap = await getDocs(invQ);
          if (!invSnap.empty) {
            const invDoc = invSnap.docs[0];
            const invData = invDoc.data() as Omit<TeamInvite, 'id'>;
            const role = invData.role;
            const displayName =
              clampStr(invData.displayName || firebaseUser.displayName || emailLower, 100) ||
              'თანამშრომელი';

            opType = OperationType.CREATE;
            opPath = `members/${uid}`;
            await setDoc(memberRef, {
              uid,
              workspaceId: WORKSPACE_ID,
              displayName,
              role,
              avatar: ROLE_META[role].avatar,
              inviteId: invDoc.id,
              photoURL: authPhotoUrl,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            opType = OperationType.CREATE;
            opPath = `memberPrivate/${uid}`;
            await setDoc(doc(db, 'memberPrivate', uid), {
              uid,
              workspaceId: WORKSPACE_ID,
              email: emailLower,
              updatedAt: serverTimestamp(),
            });
            await deleteDoc(doc(db, 'invites', invDoc.id)).catch(() => {});

            if (!cancelled) {
              setMemberProfile({
                id: uid,
                uid,
                workspaceId: WORKSPACE_ID,
                displayName,
                role,
                avatar: ROLE_META[role].avatar,
                inviteId: invDoc.id,
                photoURL: authPhotoUrl,
              });
              setAccessState('granted');
            }
            return;
          }
        }

        if (!cancelled) {
          setMemberProfile(null);
          setAccessState('pending');
        }
      } catch (err) {
        if (!cancelled) {
          const code = (err as { code?: string })?.code || '';
          const msg = err instanceof Error ? err.message : String(err);
          console.error('Membership resolution error:', {
            opType,
            opPath,
            code,
            msg,
            emailVerified: firebaseUser.emailVerified,
            claimEmailVerified,
          });
          if (msg.startsWith('timeout:') || code === 'unavailable' || code === 'deadline-exceeded') {
            setAccessError(
              'ბაზასთან დაკავშირებას ჩვეულებრივზე მეტი დრო დასჭირდა. შეამოწმეთ ქსელი ან დააჭირეთ „ხელახლა ცდა“-ს.'
            );
          } else if (code === 'permission-denied' && claimEmailVerified === false) {
            setAccessError(
              'ელ-ფოსტის დადასტურების სესიის ტოკენი ჯერ არ განახლებულა. გთხოვთ გამოხვიდეთ ანგარიშიდან და თავიდან შეხვიდეთ.'
            );
          } else if (code === 'permission-denied') {
            setAccessError(
              'სესიის უფლებების განახლება ვერ დასრულდა. გთხოვთ გამოხვიდეთ და თავიდან შეხვიდეთ ანგარიშში.'
            );
          } else {
            setAccessError(
              'ბაზასთან დაკავშირება ვერ მოხერხდა. სცადეთ ხელახლა ან შედით თავიდან.'
            );
          }
          setAccessState('error');
        }
      }
    };

    void resolveMembership();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, verificationCheckCount]);

  // 3. Live Firestore Subscriptions (strictly gated on authReady + verified + granted membership)
  const uid = firebaseUser?.uid;
  useEffect(() => {
    if (!authReady || !uid || !firebaseUser?.emailVerified || accessState !== 'granted' || !realRole) {
      return;
    }

    let disposed = false;
    let memberRetried = false;
    let memberUnsub: (() => void) | null = null;
    const unsubs: Array<() => void> = [];

    const handleListenerError = async (err: unknown, op: OperationType, path: string) => {
      if (disposed) return;
      const code = (err as { code?: string })?.code;
      let claimEmailVerified: boolean | null = null;
      if (code === 'permission-denied') {
        try {
          if (auth.currentUser) {
            const refreshed = await auth.currentUser.getIdTokenResult(true);
            claimEmailVerified = Boolean(refreshed.claims.email_verified);
            await new Promise((r) => window.setTimeout(r, 350));
          }
          if (disposed) return;
          const memberSnap = await getDocFromServer(doc(db, 'members', uid));
          if (disposed) return;
          if (!memberSnap.exists()) {
            setMemberProfile(null);
            setAccessState('pending');
            return;
          }
          // Transient stream credential mismatch: re-attach the self member listener once
          if (op === OperationType.GET && path === `members/${uid}` && !memberRetried) {
            memberRetried = true;
            attachMemberListener();
            return;
          }
        } catch {
          // Fall through to structured error logging and error UI
        }
      }
      if (!disposed) {
        logFirestoreError(err, op, path, { claimEmailVerified });
        if (code === 'permission-denied') {
          setAccessError(
            claimEmailVerified === false
              ? 'ელ-ფოსტის დადასტურების სესიის ტოკენი ჯერ არ განახლებულა. გთხოვთ გამოხვიდეთ ანგარიშიდან და თავიდან შეხვიდეთ.'
              : 'სესიის უფლებების განახლება ვერ დასრულდა. გთხოვთ გამოხვიდეთ და თავიდან შეხვიდეთ ანგარიშში.'
          );
          setAccessState('error');
        }
      }
    };

    const attachMemberListener = () => {
      if (disposed) return;
      memberUnsub?.();
      memberUnsub = onSnapshot(
        doc(db, 'members', uid),
        (snap) => {
          if (snap.exists()) {
            setMemberProfile({ id: snap.id, ...(snap.data() as Omit<MemberProfile, 'id'>) });
          } else {
            setMemberProfile(null);
            setAccessState('pending');
          }
        },
        (err) => void handleListenerError(err, OperationType.GET, `members/${uid}`)
      );
    };
    attachMemberListener();
    unsubs.push(() => memberUnsub?.());

    unsubs.push(
      onSnapshot(
        doc(db, 'memberPrivate', uid),
        (snap) => {
          if (snap.exists()) {
            const pdata = snap.data() as Partial<MemberPrivateInfo>;
            const nextHidden = Array.isArray(pdata.hiddenChatIds)
              ? pdata.hiddenChatIds.filter((id): id is string => typeof id === 'string')
              : [];
            const nextCleared =
              typeof pdata.chatClearedBeforeMs === 'number' ? pdata.chatClearedBeforeMs : 0;
            setHiddenChatIds(nextHidden);
            setChatClearedBeforeMs(nextCleared);
            try {
              localStorage.setItem(`GEODECOR_CHAT_HIDDEN_${uid}`, JSON.stringify(nextHidden));
              localStorage.setItem(`GEODECOR_CHAT_CLEARED_${uid}`, String(nextCleared));
            } catch {}
          }
        },
        (err) => void handleListenerError(err, OperationType.GET, `memberPrivate/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'members'), where('workspaceId', '==', WORKSPACE_ID), limit(100)),
        (snap) => {
          setMembersList(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemberProfile, 'id'>) }))
          );
        },
        (err) => void handleListenerError(err, OperationType.LIST, 'members')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'workspace'),
        (snap) => {
          setSettingsDocExists(snap.exists());
          if (snap.exists()) {
            setSettings(snap.data() as WorkspaceSettings);
          }
        },
        (err) => void handleListenerError(err, OperationType.GET, 'settings/workspace')
      )
    );


    // Price catalog (readable by all staff so OrderModal pulls live prices)
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'catalog'),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(WORKSPACE_LIMITS.catalog)
        ),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CatalogItemDoc, 'id'>),
          }));
          list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setCatalog(list);
          setCatalogLoaded(true);
        },
        (err) => void handleListenerError(err, OperationType.LIST, 'catalog')
      )
    );

    let chatUnsub: (() => void) | null = null;
    const attachChatListener = (useOrderBy: boolean) => {
      if (disposed) return;
      chatUnsub?.();
      const qChat = useOrderBy
        ? query(
            collection(db, 'chatMessages'),
            where('workspaceId', '==', WORKSPACE_ID),
            orderBy('createdAt', 'desc'),
            limit(WORKSPACE_LIMITS.chatMessages)
          )
        : query(
            collection(db, 'chatMessages'),
            where('workspaceId', '==', WORKSPACE_ID),
            limit(WORKSPACE_LIMITS.chatMessages)
          );
      chatUnsub = onSnapshot(
        qChat,
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatMessageDoc, 'id'>),
          }));
          list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
          setChatMessages(list);
        },
        (err) => {
          const code = (err as { code?: string })?.code;
          if (useOrderBy && code === 'failed-precondition' && !disposed) {
            attachChatListener(false);
            return;
          }
          void handleListenerError(err, OperationType.LIST, 'chatMessages');
        }
      );
    };
    attachChatListener(true);
    unsubs.push(() => chatUnsub?.());

    let notifUnsub: (() => void) | null = null;
    const attachNotifListener = (useOrderBy: boolean) => {
      if (disposed) return;
      notifUnsub?.();
      const qNotif = useOrderBy
        ? query(
            collection(db, 'notifications'),
            where('workspaceId', '==', WORKSPACE_ID),
            orderBy('createdAt', 'desc'),
            limit(WORKSPACE_LIMITS.notifications)
          )
        : query(
            collection(db, 'notifications'),
            where('workspaceId', '==', WORKSPACE_ID),
            limit(WORKSPACE_LIMITS.notifications)
          );
      notifUnsub = onSnapshot(
        qNotif,
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationDoc, 'id'>),
          }));
          list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
          setNotifications(list);
          setNotifsLoaded(true);
        },
        (err) => {
          const code = (err as { code?: string })?.code;
          if (useOrderBy && code === 'failed-precondition' && !disposed) {
            attachNotifListener(false);
            return;
          }
          void handleListenerError(err, OperationType.LIST, 'notifications');
        }
      );
    };
    attachNotifListener(true);
    unsubs.push(() => notifUnsub?.());

    if (isRealFullStaff) {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'inventory'),
            where('workspaceId', '==', WORKSPACE_ID),
            limit(WORKSPACE_LIMITS.inventory)
          ),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<InventoryItemDoc, 'id'>),
            }));
            list.sort(
              (a, b) =>
                (a.sortOrder ?? 99999) - (b.sortOrder ?? 99999) ||
                a.toolId.localeCompare(b.toolId, undefined, { numeric: true }) ||
                a.name.localeCompare(b.name)
            );
            setInventory(list);
          },
          (err) => void handleListenerError(err, OperationType.LIST, 'inventory')
        )
      );

      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'requisitions'),
            where('workspaceId', '==', WORKSPACE_ID),
            limit(WORKSPACE_LIMITS.requisitions)
          ),
          (snap) => {
            const list = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<RequisitionItemDoc, 'id'>),
            }));
            list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
            setRequisitions(list);
          },
          (err) => void handleListenerError(err, OperationType.LIST, 'requisitions')
        )
      );
    } else {
      setInventory([]);
      setRequisitions([]);
    }

    return () => {
      disposed = true;
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, uid, firebaseUser?.emailVerified, accessState, realRole, isRealFullStaff]);

  // Reset progressive orders window whenever year changes
  useEffect(() => {
    setOrdersPageLimit(ORDERS_PAGE_SIZE);
    setCrossYearSummaryOrders([]);
    setYearCompletedExtraOrders([]);
    setCrossYearCheckedYear('');
  }, [currentYear]);

  // 3b. Orders listener scoped to selected year with progressive limit (starts at 300 to save reads)
  useEffect(() => {
    if (
      !authReady ||
      !uid ||
      !firebaseUser?.emailVerified ||
      accessState !== 'granted' ||
      !realRole
    ) {
      return;
    }

    const safeQueryYear = /^\d{4}$/.test(currentYear)
      ? currentYear
      : String(new Date().getFullYear());
    let disposed = false;
    let activeUnsub: (() => void) | null = null;
    const boundedLimit = Math.min(WORKSPACE_LIMITS.orders, ordersPageLimit);

    const attachOrdersListener = (useOrderBy: boolean) => {
      if (disposed) return;
      activeUnsub?.();
      const qOrders = useOrderBy
        ? query(
            collection(db, 'orders'),
            where('workspaceId', '==', WORKSPACE_ID),
            where('year', '==', safeQueryYear),
            orderBy('orderNumber', 'desc'),
            limit(boundedLimit)
          )
        : query(
            collection(db, 'orders'),
            where('workspaceId', '==', WORKSPACE_ID),
            where('year', '==', safeQueryYear),
            limit(boundedLimit)
          );

      activeUnsub = onSnapshot(
        qOrders,
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<OrderDoc, 'id'>),
          }));
          list.sort((a, b) => b.orderNumber - a.orderNumber);
          setOrders(list);
        },
        async (err) => {
          if (disposed) return;
          const code = (err as { code?: string })?.code;
          if (useOrderBy && code === 'failed-precondition') {
            attachOrdersListener(false);
            return;
          }
          let claimEmailVerified: boolean | null = null;
          if (code === 'permission-denied') {
            try {
              if (auth.currentUser) {
                const refreshed = await auth.currentUser.getIdTokenResult(true);
                claimEmailVerified = Boolean(refreshed.claims.email_verified);
                await new Promise((r) => window.setTimeout(r, 350));
              }
              if (disposed) return;
              const memberSnap = await getDocFromServer(doc(db, 'members', uid));
              if (!memberSnap.exists()) {
                if (!disposed) {
                  setMemberProfile(null);
                  setAccessState('pending');
                }
                return;
              }
            } catch {
              // Fall through to structured error logging
            }
          }
          if (!disposed) {
            logFirestoreError(err, OperationType.LIST, 'orders', { claimEmailVerified });
            if (code === 'permission-denied') {
              setAccessError(
                'სესიის უფლებების განახლება ვერ დასრულდა. გთხოვთ გამოხვიდეთ და თავიდან შეხვიდეთ ანგარიშში.'
              );
              setAccessState('error');
            }
          }
        }
      );
    };

    attachOrdersListener(true);

    return () => {
      disposed = true;
      activeUnsub?.();
    };
  }, [authReady, uid, firebaseUser?.emailVerified, accessState, realRole, currentYear, ordersPageLimit]);

  // 3b-admin. Strictly admin-only unpublished draft orders (/draftOrders)
  useEffect(() => {
    if (
      !authReady ||
      !uid ||
      !firebaseUser?.emailVerified ||
      accessState !== 'granted' ||
      !isRealAdmin
    ) {
      setDraftOrders([]);
      return;
    }
    const qDrafts = query(
      collection(db, 'draftOrders'),
      where('workspaceId', '==', WORKSPACE_ID),
      limit(200)
    );
    const unsub = onSnapshot(
      qDrafts,
      (snap) => {
        const list: OrderDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<OrderDoc, 'id'>),
          isAdminDraft: true,
        }));
        list.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setDraftOrders(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'draftOrders');
      }
    );
    return () => unsub();
  }, [authReady, uid, firebaseUser?.emailVerified, accessState, isRealAdmin]);

  // 3c. Compact 1-doc year archive read when Summary tab opens (replaces automatic 10k cross-year scan)
  useEffect(() => {
    if (
      !authReady ||
      !uid ||
      !firebaseUser?.emailVerified ||
      accessState !== 'granted' ||
      !(isEffectiveAdmin || effectiveRole === 'operator') ||
      activeTab !== 'summary'
    ) {
      return;
    }
    const safeQueryYear = /^\d{4}$/.test(currentYear)
      ? currentYear
      : String(new Date().getFullYear());
    let cancelled = false;

    void (async () => {
      try {
        const archSnap = await getDoc(doc(db, 'yearArchives', safeQueryYear));
        if (!cancelled) {
          setYearArchive(
            archSnap.exists()
              ? { id: archSnap.id, ...(archSnap.data() as Omit<YearArchiveDoc, 'id'>) }
              : null
          );
        }
      } catch {
        if (!cancelled) setYearArchive(null);
      }

      // If this year has more orders than the loaded live page, fetch ONLY this year's completed orders once
      if (orders.length >= ordersPageLimit && ordersPageLimit < WORKSPACE_LIMITS.orders) {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'orders'),
              where('workspaceId', '==', WORKSPACE_ID),
              where('year', '==', safeQueryYear),
              where('completed', '==', true),
              limit(WORKSPACE_LIMITS.orders)
            )
          );
          if (!cancelled) {
            setYearCompletedExtraOrders(
              snap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))
                .filter((o) => !o.deletedAt)
            );
          }
        } catch {
          if (!cancelled) setYearCompletedExtraOrders([]);
        }
      } else if (!cancelled) {
        setYearCompletedExtraOrders([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    uid,
    firebaseUser?.emailVerified,
    accessState,
    isEffectiveAdmin,
    effectiveRole,
    activeTab,
    currentYear,
    orders.length,
    ordersPageLimit,
  ]);

  // 4. Team Management listeners (Admin only, while Team Modal is open)
  useEffect(() => {
    if (!teamModalOpen || !isRealAdmin || accessState !== 'granted' || !uid) return;
    let disposed = false;
    const unsubs: Array<() => void> = [];

    const handleTeamListenerError = async (err: unknown, path: string) => {
      if (disposed) return;
      const code = (err as { code?: string })?.code;
      let claimEmailVerified: boolean | null = null;
      if (code === 'permission-denied') {
        try {
          if (auth.currentUser) {
            const refreshed = await auth.currentUser.getIdTokenResult(true);
            claimEmailVerified = Boolean(refreshed.claims.email_verified);
            await new Promise((r) => window.setTimeout(r, 350));
          }
          if (disposed) return;
          const memberSnap = await getDocFromServer(doc(db, 'members', uid));
          if (!memberSnap.exists()) {
            if (!disposed) {
              setMemberProfile(null);
              setAccessState('pending');
              setTeamModalOpen(false);
            }
            return;
          }
        } catch {
          // Fall through
        }
      }
      if (!disposed) {
        logFirestoreError(err, OperationType.LIST, path, { claimEmailVerified });
        if (code === 'permission-denied') {
          setAccessError(
            'სესიის უფლებების განახლება ვერ დასრულდა. გთხოვთ გამოხვიდეთ და თავიდან შეხვიდეთ ანგარიშში.'
          );
          setAccessState('error');
          setTeamModalOpen(false);
        }
      }
    };

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'memberPrivate'),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(WORKSPACE_LIMITS.memberPrivate)
        ),
        (snap) => {
          const map: Record<string, MemberPrivateInfo> = {};
          snap.docs.forEach((d) => {
            const data = d.data() as Omit<MemberPrivateInfo, 'id'>;
            map[data.uid] = { id: d.id, ...data };
          });
          setMemberEmailsMap(map);
        },
        (err) => void handleTeamListenerError(err, 'memberPrivate')
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'invites'),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(WORKSPACE_LIMITS.invites)
        ),
        (snap) => {
          setInvitesList(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeamInvite, 'id'>) }))
          );
        },
        (err) => void handleTeamListenerError(err, 'invites')
      )
    );

    return () => {
      disposed = true;
      unsubs.forEach((fn) => fn());
    };
  }, [teamModalOpen, isRealAdmin, accessState, uid]);

  // 4b. Admin-only Trash Audit listener (subscribed only when Admin opens Trash modal)
  useEffect(() => {
    if (!trashModalOpen || !isRealAdmin || accessState !== 'granted' || !uid) {
      setTrashAuditMap({});
      return;
    }

    let disposed = false;
    const unsub = onSnapshot(
      query(
        collection(db, 'trashAudit'),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(WORKSPACE_LIMITS.trashAudit)
      ),
      (snap) => {
        const next: Record<string, TrashAuditDoc> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<TrashAuditDoc, 'id'>;
          next[data.orderId || d.id] = { id: d.id, ...data };
        });
        setTrashAuditMap(next);
      },
      (err) => {
        if (!disposed) {
          handleFirestoreError(err, OperationType.LIST, 'trashAudit');
        }
      }
    );

    return () => {
      disposed = true;
      unsub();
    };
  }, [trashModalOpen, isRealAdmin, accessState, uid]);

  // 4c. Auto-purge trashed orders older than 30 days permanently (Admin only)
  useEffect(() => {
    if (
      !authReady ||
      !uid ||
      !firebaseUser?.emailVerified ||
      accessState !== 'granted' ||
      !isRealAdmin
    ) {
      return;
    }
    const now = Date.now();
    const expired = orders.filter((o) => {
      if (!o.deletedAt || purgedTrashIdsRef.current.has(o.id)) return false;
      const deletedMs = o.deletedAt.toMillis?.();
      if (typeof deletedMs !== 'number') return false;
      const effectiveTrashMs = Math.max(deletedMs, o.updatedAt?.toMillis?.() ?? deletedMs);
      return now - effectiveTrashMs >= TRASH_RETENTION_MS;
    });
    if (expired.length === 0) return;

    expired.forEach((o) => purgedTrashIdsRef.current.add(o.id));
    void (async () => {
      try {
        const CHUNK_SIZE = 300;
        for (let i = 0; i < expired.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          for (const ord of expired.slice(i, i + CHUNK_SIZE)) {
            batch.delete(doc(db, 'orders', ord.id));
          }
          await batch.commit();
        }
        await Promise.allSettled(
          expired.map((ord) => deleteDoc(doc(db, 'trashAudit', ord.id)))
        );
      } catch (err) {
        expired.forEach((o) => purgedTrashIdsRef.current.delete(o.id));
        console.error('Expired trash cleanup error:', err);
      }
    })();
  }, [orders, authReady, uid, firebaseUser?.emailVerified, accessState, isRealAdmin]);

  // 4d. Auto-move Spam orders older than 3 months (90 days without update) into Trash
  useEffect(() => {
    if (!authReady || !uid || !firebaseUser?.emailVerified || accessState !== 'granted') {
      return;
    }
    const now = Date.now();
    const expiredSpam = orders.filter(
      (o) => !autoTrashedSpamIdsRef.current.has(o.id) && isOrderSpamExpiredToTrash(o, now)
    );
    if (expiredSpam.length === 0) return;

    expiredSpam.forEach((o) => autoTrashedSpamIdsRef.current.add(o.id));
    void (async () => {
      try {
        const CHUNK_SIZE = 300;
        for (let i = 0; i < expiredSpam.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          for (const ord of expiredSpam.slice(i, i + CHUNK_SIZE)) {
            batch.update(doc(db, 'orders', ord.id), {
              deletedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
      } catch (err) {
        expiredSpam.forEach((o) => autoTrashedSpamIdsRef.current.delete(o.id));
        console.error('Expired spam auto-trash error:', err);
      }
    })();
  }, [orders, authReady, uid, firebaseUser?.emailVerified, accessState]);

  // 4e. Silent Admin auto-cleanup for aging notifications (30d), excess chat (200), and trashAudit (90d)
  useEffect(() => {
    if (!isRealAdmin || accessState !== 'granted' || !notifsLoaded || cleanedHistoryRef.current.notifs) {
      return;
    }
    cleanedHistoryRef.current.notifs = true;
    void (async () => {
      try {
        const fetchCap = WORKSPACE_LIMITS.notifications + 300;
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(db, 'notifications'),
              where('workspaceId', '==', WORKSPACE_ID),
              orderBy('createdAt', 'desc'),
              limit(fetchCap)
            )
          );
        } catch (err) {
          if ((err as { code?: string })?.code !== 'failed-precondition') throw err;
          snap = await getDocs(
            query(
              collection(db, 'notifications'),
              where('workspaceId', '==', WORKSPACE_ID),
              limit(fetchCap)
            )
          );
        }
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ms: (d.data() as Partial<NotificationDoc>).createdAt?.toMillis?.() ?? 0,
          }))
          .sort((a, b) => b.ms - a.ms);
        const cutoffMs = Date.now() - NOTIFICATIONS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
        const stale = docs.filter(
          (item, idx) =>
            (item.ms > 0 && item.ms < cutoffMs) || idx >= WORKSPACE_LIMITS.notifications
        );
        if (stale.length > 0) {
          await commitBatchDeletes(stale.map((item) => doc(db, 'notifications', item.id)));
        }
      } catch {
        // Silent best-effort cleanup
      }
    })();
  }, [isRealAdmin, accessState, notifsLoaded]);

  useEffect(() => {
    if (!isRealAdmin || accessState !== 'granted' || !catalogLoaded || cleanedHistoryRef.current.chat) {
      return;
    }
    cleanedHistoryRef.current.chat = true;
    void (async () => {
      try {
        const fetchCap = WORKSPACE_LIMITS.chatMessages + 300;
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(db, 'chatMessages'),
              where('workspaceId', '==', WORKSPACE_ID),
              orderBy('createdAt', 'desc'),
              limit(fetchCap)
            )
          );
        } catch (err) {
          if ((err as { code?: string })?.code !== 'failed-precondition') throw err;
          snap = await getDocs(
            query(
              collection(db, 'chatMessages'),
              where('workspaceId', '==', WORKSPACE_ID),
              limit(fetchCap)
            )
          );
        }
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ms: (d.data() as Partial<ChatMessageDoc>).createdAt?.toMillis?.() ?? 0,
          }))
          .sort((a, b) => b.ms - a.ms);
        if (docs.length <= WORKSPACE_LIMITS.chatMessages) return;
        const excess = docs.slice(WORKSPACE_LIMITS.chatMessages);
        await commitBatchDeletes(excess.map((item) => doc(db, 'chatMessages', item.id)));
      } catch {
        // Silent best-effort cleanup
      }
    })();
  }, [isRealAdmin, accessState, catalogLoaded]);

  useEffect(() => {
    if (!isRealAdmin || !trashModalOpen || accessState !== 'granted' || cleanedHistoryRef.current.audit) {
      return;
    }
    cleanedHistoryRef.current.audit = true;
    void (async () => {
      try {
        const fetchCap = WORKSPACE_LIMITS.trashAudit + 300;
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(db, 'trashAudit'),
              where('workspaceId', '==', WORKSPACE_ID),
              orderBy('deletedAt', 'desc'),
              limit(fetchCap)
            )
          );
        } catch (err) {
          if ((err as { code?: string })?.code !== 'failed-precondition') throw err;
          snap = await getDocs(
            query(
              collection(db, 'trashAudit'),
              where('workspaceId', '==', WORKSPACE_ID),
              limit(fetchCap)
            )
          );
        }
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ms: (d.data() as Partial<TrashAuditDoc>).deletedAt?.toMillis?.() ?? 0,
          }))
          .sort((a, b) => b.ms - a.ms);
        const cutoffMs = Date.now() - TRASH_AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
        const stale = docs.filter(
          (item, idx) => (item.ms > 0 && item.ms < cutoffMs) || idx >= WORKSPACE_LIMITS.trashAudit
        );
        if (stale.length > 0) {
          await commitBatchDeletes(stale.map((item) => doc(db, 'trashAudit', item.id)));
        }
      } catch {
        // Silent best-effort cleanup
      }
    })();
  }, [isRealAdmin, trashModalOpen, accessState]);

  // 5. Real-time Online Presence Heartbeat (every 3 min while tab is visible — 3x fewer writes)
  useEffect(() => {
    if (!authReady || !uid || !firebaseUser?.emailVerified || accessState !== 'granted' || !realRole) {
      return;
    }

    let lastBeatMs = 0;
    const sendHeartbeat = (force = false) => {
      const now = Date.now();
      if (!force && now - lastBeatMs < 90_000) return;
      lastBeatMs = now;
      void updateDoc(doc(db, 'members', uid), {
        isOnline: true,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };

    sendHeartbeat(true);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    }, 180_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authReady, uid, firebaseUser?.emailVerified, accessState, realRole]);

  // Periodic local freshness clock (zero Firestore reads) to expire offline members
  useEffect(() => {
    const id = window.setInterval(() => setPresenceNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // 6. Real-Time Live Notifications for all other online users when any change happens
  useEffect(() => {
    if (!uid || !notifsLoaded) return;

    if (!notifBaselineReadyRef.current) {
      for (const n of notifications) {
        seenNotifIdsRef.current.add(n.id);
      }
      notifBaselineReadyRef.current = true;
      return;
    }

    const fresh = notifications.filter((n) => !seenNotifIdsRef.current.has(n.id));
    if (fresh.length === 0) return;

    for (const n of fresh) {
      seenNotifIdsRef.current.add(n.id);
    }

    const fromOthers = fresh.filter(
      (n) => n.actorUid !== uid && allowedTabs.includes(inferNotificationSection(n))
    );
    if (fromOthers.length === 0) return;

    playNotificationChime(soundEnabledRef.current);

    for (const n of fromOthers.slice(0, 3)) {
      toast.info(n.actorLabel, {
        description: n.text,
        duration: 5000,
      });

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.visibilityState === 'hidden'
      ) {
        try {
          new Notification(n.actorLabel, { body: n.text });
        } catch {}
      }
    }
  }, [notifications, notifsLoaded, uid, allowedTabs]);

  const hiddenChatSet = useMemo(() => new Set(hiddenChatIds), [hiddenChatIds]);

  const visibleChatMessages = useMemo(
    () =>
      chatMessages.filter((m) => {
        if (hiddenChatSet.has(m.id)) return false;
        const msgMs = m.createdAt?.toMillis?.() ?? 0;
        if (chatClearedBeforeMs > 0 && msgMs > 0 && msgMs <= chatClearedBeforeMs) return false;
        return true;
      }),
    [chatMessages, hiddenChatSet, chatClearedBeforeMs]
  );

  useEffect(() => {
    if (visibleChatMessages.length > prevChatCountRef.current && prevChatCountRef.current > 0) {
      const latest = visibleChatMessages[visibleChatMessages.length - 1];
      if (latest && latest.senderUid !== uid) {
        playNotificationChime(soundEnabledRef.current);
        if (!chatOpenRef.current) {
          toast.info(`ჩათი · ${latest.senderName}`, {
            description: latest.orderRef ? `${latest.orderRef} — ${latest.text}` : latest.text,
            duration: 4500,
          });
        }
      }
    }
    prevChatCountRef.current = visibleChatMessages.length;
  }, [visibleChatMessages, uid]);

  const memberPhotos = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of membersList) {
      if (m.photoURL) map[m.uid] = m.photoURL;
    }
    const selfPhoto = sanitizePhotoUrl(memberProfile?.photoURL || firebaseUser?.photoURL);
    if (uid && selfPhoto) {
      map[uid] = selfPhoto;
    }
    return map;
  }, [membersList, memberProfile?.photoURL, firebaseUser?.photoURL, uid]);

  const onlineMembers = useMemo(() => {
    const list = membersList.filter((m) => {
      if (m.uid === uid) return true;
      if (m.isOnline === false) return false;
      const lastMs = m.lastSeenAt?.toMillis?.() ?? 0;
      return lastMs > 0 && presenceNowMs - lastMs < 420_000;
    });
    if (uid && memberProfile && !list.some((m) => m.uid === uid)) {
      list.push(memberProfile);
    }
    list.sort((a, b) => {
      if (a.uid === uid) return -1;
      if (b.uid === uid) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
    return list;
  }, [membersList, memberProfile, uid, presenceNowMs]);

  const activeOrders = useMemo(() => orders.filter((o) => !o.deletedAt), [orders]);

  const trashedOrders = useMemo(() => {
    const now = Date.now();
    return orders
      .filter((o) => {
        if (!o.deletedAt) return false;
        const deletedMs = o.deletedAt.toMillis?.() ?? now;
        const effectiveTrashMs = Math.max(deletedMs, o.updatedAt?.toMillis?.() ?? deletedMs);
        return now - effectiveTrashMs < TRASH_RETENTION_MS;
      })
      .sort((a, b) => (b.deletedAt?.toMillis?.() ?? 0) - (a.deletedAt?.toMillis?.() ?? 0));
  }, [orders]);

  const currentYearOrders = useMemo(
    () => activeOrders.filter((o) => o.year === currentYear),
    [activeOrders, currentYear]
  );

  const visibleOrdersTabList = useMemo(() => {
    if (!isEffectiveAdmin) return currentYearOrders;
    const yearDrafts = draftOrders.filter((d) => d.year === currentYear);
    return yearDrafts.length > 0 ? [...yearDrafts, ...currentYearOrders] : currentYearOrders;
  }, [isEffectiveAdmin, draftOrders, currentYearOrders, currentYear]);

  const sortedYears = useMemo(
    () =>
      [...(settings.years?.length ? settings.years : DEFAULT_YEARS)].sort(
        (a, b) => Number(a) - Number(b)
      ),
    [settings.years]
  );

  const visibleNotifications = useMemo(
    () => notifications.filter((n) => allowedTabs.includes(inferNotificationSection(n))),
    [notifications, allowedTabs]
  );

  const unreadNotifCount = useMemo(
    () =>
      visibleNotifications.filter(
        (n) => (n.createdAt?.toMillis() ?? Date.now()) > lastNotifSeenMs && n.actorUid !== uid
      ).length,
    [visibleNotifications, lastNotifSeenMs, uid]
  );

  const unreadChatCount = useMemo(
    () =>
      chatOpen
        ? 0
        : visibleChatMessages.filter(
            (m) => (m.createdAt?.toMillis() ?? Date.now()) > lastChatSeenMs && m.senderUid !== uid
          ).length,
    [visibleChatMessages, lastChatSeenMs, chatOpen, uid]
  );

  const logActivity = useCallback(
    async (text: string, orderNumber = 0, section: TabKey = 'orders') => {
      if (!uid || !memberProfile) return;
      const actorLabel = clampStr(
        `${memberProfile.displayName} (${ROLE_META[memberProfile.role].label})`,
        100
      );
      const id = generateSafeId('notif');
      try {
        await setDoc(doc(db, 'notifications', id), {
          workspaceId: WORKSPACE_ID,
          actorUid: uid,
          actorLabel,
          text: clampStr(text, 500),
          timeText: getTimeShort(),
          orderNumber: clampNum(orderNumber, 0, 10000000),
          section,
          createdAt: serverTimestamp(),
        });
        playNotificationChime(soundEnabled);
        toast.info(text);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
      }
    },
    [uid, memberProfile, soundEnabled]
  );

  const handleSignOut = async () => {
    if (uid) {
      await updateDoc(doc(db, 'members', uid), {
        isOnline: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    await signOut(auth);
  };

  const handleThemeChange = (theme: ThemeKey) => {
    setUserTheme(theme);
    try {
      if (uid) localStorage.setItem(`${USER_THEME_PREF_KEY}_${uid}`, theme);
      localStorage.setItem(USER_THEME_PREF_KEY, theme);
    } catch {}
    const label = THEME_OPTIONS.find((t) => t.key === theme)?.label || theme;
    showToast(`დიზაინი შეიცვალა: ${label}`, 'success');
  };

  const handleEnableBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setBrowserNotifPermission(perm);
      if (perm === 'granted') {
        showToast('ბრაუზერის ნოთიფიქეიშენები ჩართულია', 'success');
      } else if (perm === 'denied') {
        showToast('ბრაუზერის ნოთიფიქეიშენი დაბლოკილია', 'warning');
      }
    } catch {}
  };

  const saveWorkspaceSettingsPatch = async (
    patch: Partial<
      Pick<
        WorkspaceSettings,
        | 'theme'
        | 'years'
        | 'rate1'
        | 'rate2'
        | 'rate1Label'
        | 'rate2Label'
        | 'rate3Enabled'
        | 'rate3Label'
        | 'rate3'
        | 'rate4Enabled'
        | 'rate4Label'
        | 'rate4'
        | 'rate5Enabled'
        | 'rate5Label'
        | 'rate5'
        | 'seeded'
        | 'nextOrderSeq'
      >
    >
  ) => {
    const settingsRef = doc(db, 'settings', 'workspace');
    if (!settingsDocExists && isRealAdmin) {
      await setDoc(settingsRef, {
        workspaceId: WORKSPACE_ID,
        theme: settings.theme || 'light',
        years: settings.years?.length ? settings.years : DEFAULT_YEARS,
        rate1: typeof settings.rate1 === 'number' ? settings.rate1 : 15,
        rate2: typeof settings.rate2 === 'number' ? settings.rate2 : 9,
        seeded: !!settings.seeded,
        nextOrderSeq: typeof settings.nextOrderSeq === 'number' ? settings.nextOrderSeq : 1,
        ...patch,
        updatedAt: serverTimestamp(),
      });
      setSettingsDocExists(true);
    } else {
      await updateDoc(settingsRef, {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleAddYear = async (e: React.FormEvent) => {
    e.preventDefault();
    const y = clampStr(newYearInput, 4);
    if (!/^\d{4}$/.test(y)) return;
    const nextYears = settings.years.includes(y)
      ? settings.years
      : [...settings.years, y].slice(0, 30);
    try {
      await saveWorkspaceSettingsPatch({ years: nextYears });
      setCurrentYear(y);
      setAddYearModalOpen(false);
      await logActivity(`დაამატა და გახსნა ${y} წლის ბაზა`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'settings/workspace');
    }
  };

  // Orders CRUD
  const handleSaveOrder = async (payload: OrderFormPayload, existing: OrderDoc | null) => {
    if (!uid) return;
    if (existing) {
      const diffPatch: Record<string, unknown> = {};
      if (
        isRealAdmin &&
        /^\d{4}$/.test(payload.year) &&
        (existing.year ?? '') !== payload.year
      ) {
        diffPatch.year = payload.year;
      }
      if (existing.clientName !== payload.clientName) diffPatch.clientName = payload.clientName;
      if ((existing.phone ?? '') !== payload.phone) diffPatch.phone = payload.phone;
      if ((existing.email ?? '') !== payload.email) diffPatch.email = payload.email;
      const existingItemsNorm = (existing.items || []).map((it) => ({
        name: it.name,
        qty: it.qty,
        unitPrice: it.unitPrice,
        isCustom: !!it.isCustom,
      }));
      if (JSON.stringify(existingItemsNorm) !== JSON.stringify(payload.items)) {
        diffPatch.items = payload.items;
      }
      if (Number(existing.cncCost ?? 0) !== payload.cncCost) diffPatch.cncCost = payload.cncCost;
      if (Number(existing.totalCost ?? 0) !== payload.totalCost) {
        diffPatch.totalCost = payload.totalCost;
      }
      if (!!existing.manualTotal !== payload.manualTotal) {
        diffPatch.manualTotal = payload.manualTotal;
      }
      if (!!existing.confirmed !== payload.confirmed) diffPatch.confirmed = payload.confirmed;
      if ((existing.confirmedDate ?? '') !== payload.confirmedDate) {
        diffPatch.confirmedDate = payload.confirmedDate;
      }
      if (!!existing.completed !== payload.completed) diffPatch.completed = payload.completed;
      if ((existing.completedDate ?? '') !== payload.completedDate) {
        diffPatch.completedDate = payload.completedDate;
      }
      if (!!existing.needsInvoice !== payload.needsInvoice) {
        diffPatch.needsInvoice = payload.needsInvoice;
      }
      if ((existing.taxId ?? '') !== payload.taxId) diffPatch.taxId = payload.taxId;
      if ((existing.note ?? '') !== payload.note) diffPatch.note = payload.note;

      if (Object.keys(diffPatch).length === 0) {
        return;
      }

      try {
        const targetCol = existing.isAdminDraft ? 'draftOrders' : 'orders';
        await updateDoc(doc(db, targetCol, existing.id), {
          ...diffPatch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        const targetCol = existing.isAdminDraft ? 'draftOrders' : 'orders';
        handleFirestoreError(err, OperationType.UPDATE, `${targetCol}/${existing.id}`);
      }
      const movedYear = typeof diffPatch.year === 'string' ? diffPatch.year : null;
      if (!existing.isAdminDraft) {
        void logActivity(
          movedYear
            ? `შეასწორა შეკვეთა #${existing.orderNumber} და გადაიტანა ${movedYear} წელში — ${payload.clientName}`
            : `შეასწორა შეკვეთა #${existing.orderNumber} — ${payload.clientName} (${formatGel(payload.totalCost)})`,
          existing.orderNumber
        ).catch(() => {});
        if (movedYear) {
          showToast(`შეკვეთა #${existing.orderNumber} გადავიდა ${movedYear} წელში`, 'success');
        }
      } else {
        showToast(
          movedYear
            ? `მალული შეკვეთა გადავიდა ${movedYear} წელში`
            : 'მალული შეკვეთა განახლდა (მხოლოდ ადმინი)',
          'success'
        );
      }
    } else {
      const maxExisting = orders
        .filter((o) => !o.deletedAt)
        .reduce(
          (m, o) => Math.max(m, Number.isFinite(Number(o.orderNumber)) ? Number(o.orderNumber) : 0),
          0
        );
      const safeYear = /^\d{4}$/.test(currentYear)
        ? currentYear
        : String(new Date().getFullYear());
      let resetToOneForAdmin = false;
      if (maxExisting === 0 && isRealAdmin) {
        try {
          const anySnap = await getDocs(
            query(
              collection(db, 'orders'),
              where('workspaceId', '==', WORKSPACE_ID),
              limit(25)
            )
          );
          const hasAnyActive = anySnap.docs.some(
            (d) => !(d.data() as Partial<OrderDoc>).deletedAt
          );
          if (anySnap.docs.length < 25 && !hasAnyActive) {
            resetToOneForAdmin = true;
          }
        } catch {
          // Fall back to existing sequence
        }
      }
      const orderId = generateSafeId('ord');
      const settingsRef = doc(db, 'settings', 'workspace');
      let assignedOrderNum = resetToOneForAdmin
        ? 1
        : Math.max(Number(settings.nextOrderSeq) || 1, maxExisting + 1);
      let createdSettingsDoc = false;

      try {
        assignedOrderNum = await runTransaction(db, async (tx) => {
          createdSettingsDoc = false;
          const settingsSnap = await tx.get(settingsRef);
          const currentSeq = settingsSnap.exists()
            ? Number((settingsSnap.data() as Partial<WorkspaceSettings>).nextOrderSeq) || 1
            : Number(settings.nextOrderSeq) || 1;
          const nextNum = resetToOneForAdmin
            ? 1
            : Math.max(currentSeq, maxExisting + 1);

          tx.set(doc(db, 'orders', orderId), {
            workspaceId: WORKSPACE_ID,
            orderNumber: nextNum,
            ...payload,
            year: safeYear,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (settingsSnap.exists()) {
            tx.update(settingsRef, {
              nextOrderSeq: nextNum + 1,
              updatedAt: serverTimestamp(),
            });
          } else if (isRealAdmin) {
            tx.set(settingsRef, {
              workspaceId: WORKSPACE_ID,
              theme: settings.theme || 'light',
              years: settings.years?.length ? settings.years : DEFAULT_YEARS,
              rate1: typeof settings.rate1 === 'number' ? settings.rate1 : 15,
              rate2: typeof settings.rate2 === 'number' ? settings.rate2 : 9,
              seeded: !!settings.seeded,
              nextOrderSeq: nextNum + 1,
              updatedAt: serverTimestamp(),
            });
            createdSettingsDoc = true;
          }

          return nextNum;
        });
        if (createdSettingsDoc) {
          setSettingsDocExists(true);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
      }

      void logActivity(
        `დაამატა ახალი შეკვეთა #${assignedOrderNum} — ${payload.clientName} (${formatGel(payload.totalCost)})`,
        assignedOrderNum
      ).catch(() => {});
    }
  };

  const reportActionError = (
    err: unknown,
    operation: OperationType,
    path: string,
    userMessage: string
  ) => {
    const code = (err as { code?: string })?.code;
    const detail = code ? ` (${code})` : '';
    console.error(`Action failed [${operation}] ${path}:`, err);
    toast.error(`${userMessage}${detail}`);
  };

  const handleQuickToggleOrderStatus = async (
    order: OrderDoc,
    field: 'confirmed' | 'completed'
  ) => {
    if (!uid || !memberProfile) {
      toast.error('სტატუსის განახლება ვერ მოხერხდა — სესია არ არის მზად');
      return;
    }
    const nextVal = !order[field];
    const nextDate = nextVal ? getTodayIso() : '';
    const patch =
      field === 'confirmed'
        ? { confirmed: nextVal, confirmedDate: nextDate, updatedAt: serverTimestamp() }
        : { completed: nextVal, completedDate: nextDate, updatedAt: serverTimestamp() };
    const targetCol = order.isAdminDraft ? 'draftOrders' : 'orders';
    try {
      await updateDoc(doc(db, targetCol, order.id), patch);
    } catch (err) {
      reportActionError(
        err,
        OperationType.UPDATE,
        `${targetCol}/${order.id}`,
        'სტატუსის განახლება ვერ მოხერხდა'
      );
      return;
    }

    if (order.isAdminDraft) {
      showToast('მალული შეკვეთის სტატუსი განახლდა', 'info');
      return;
    }

    const action =
      field === 'confirmed'
        ? nextVal
          ? 'დაადასტურა შეკვეთა'
          : 'მოხსნა დადასტურება შეკვეთას'
        : nextVal
          ? 'შესრულებულად მონიშნა შეკვეთა'
          : 'დააბრუნა მიმდინარეში შეკვეთა';
    const message = `${action} #${order.orderNumber} (${order.clientName})`;
    logActivity(message, order.orderNumber).catch((err) => {
      console.warn('Activity log failed after status update:', err);
      toast.info(message);
    });
  };

  const handleSendCncDraftToMainSite = async (payload: {
    clientName: string;
    phone: string;
    email: string;
    material: string;
    sheetCount: number;
    sheetUnitPrice: number;
    cncCost: number;
    totalCost: number;
    createdDate: string;
    note: string;
    sourceOrderRef?: string;
  }): Promise<{ ok: boolean; updated?: boolean; error?: string }> => {
    if (!uid || !isRealAdmin) {
      return { ok: false, error: 'მხოლოდ ადმინისტრატორს შეუძლია შეკვეთის გადაგზავნა.' };
    }
    const cleanName = clampStr(payload.clientName, 150);
    if (!cleanName) {
      return { ok: false, error: 'გთხოვთ მიუთითოთ დამკვეთის სახელი და გვარი.' };
    }
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(payload.createdDate)
      ? payload.createdDate
      : getTodayIso();
    const dateYear = safeDate.slice(0, 4);
    const availableYears = settings.years?.length ? settings.years : DEFAULT_YEARS;
    const safeYear = availableYears.includes(dateYear) ? dateYear : currentYear;

    const cleanMaterial = clampStr(payload.material, 200) || 'უსახელო ფილა';
    const cleanQty = clampNum(payload.sheetCount, 0, 10000);
    const cleanUnitPrice = clampNum(payload.sheetUnitPrice, 0, 1000000);
    const cleanCnc = clampNum(payload.cncCost, 0, 10000000);
    const cleanTotal = clampNum(
      payload.totalCost > 0 ? payload.totalCost : cleanQty * cleanUnitPrice + cleanCnc,
      0,
      100000000
    );
    const cleanSourceRef = clampStr(payload.sourceOrderRef || '', 64);

    const existingDraft = cleanSourceRef
      ? draftOrders.find((d) => (d.sourceOrderRef || '') === cleanSourceRef)
      : undefined;

    try {
      if (existingDraft) {
        const updatePayload: Record<string, unknown> = {
          year: safeYear,
          clientName: cleanName,
          phone: clampStr(payload.phone, 60),
          email: clampStr(payload.email, 150),
          items: [
            {
              name: cleanMaterial,
              qty: cleanQty,
              unitPrice: cleanUnitPrice,
              isCustom: cleanUnitPrice <= 0,
            },
          ],
          cncCost: cleanCnc,
          totalCost: cleanTotal,
          manualTotal: false,
          sourceOrderRef: cleanSourceRef,
          note: clampStr(payload.note, 1000),
          updatedAt: serverTimestamp(),
        };
        await updateDoc(doc(db, 'draftOrders', existingDraft.id), updatePayload);
        return { ok: true, updated: true };
      }

      const draftId = generateSafeId('dft');
      const createPayload: Record<string, unknown> = {
        workspaceId: WORKSPACE_ID,
        orderNumber: 0,
        year: safeYear,
        clientName: cleanName,
        phone: clampStr(payload.phone, 60),
        email: clampStr(payload.email, 150),
        items: [
          {
            name: cleanMaterial,
            qty: cleanQty,
            unitPrice: cleanUnitPrice,
            isCustom: cleanUnitPrice <= 0,
          },
        ],
        cncCost: cleanCnc,
        totalCost: cleanTotal,
        manualTotal: false,
        createdDate: safeDate,
        confirmed: false,
        confirmedDate: '',
        completed: false,
        completedDate: '',
        needsInvoice: false,
        taxId: '',
        note: clampStr(payload.note, 1000),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanSourceRef) {
        createPayload.sourceOrderRef = cleanSourceRef;
      }
      await setDoc(doc(db, 'draftOrders', draftId), createPayload);
      return { ok: true, updated: false };
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'draftOrders');
      const code = (err as { code?: string })?.code;
      return {
        ok: false,
        error: code
          ? `მთავარ საიტზე გაგზავნა ვერ მოხერხდა (${code}).`
          : 'მთავარ საიტზე გაგზავნა ვერ მოხერხდა.',
      };
    }
  };

  const handleActivateDraftOrder = async (draftOrder: OrderDoc) => {
    if (!uid || !isRealAdmin || !draftOrder.isAdminDraft) return;
    const maxExisting = activeOrders.reduce(
      (m, o) => Math.max(m, Number.isFinite(Number(o.orderNumber)) ? Number(o.orderNumber) : 0),
      0
    );
    const settingsRef = doc(db, 'settings', 'workspace');
    const draftRef = doc(db, 'draftOrders', draftOrder.id);
    const newOrderId = generateSafeId('ord');
    let assignedNum: number | null = null;
    let createdSettingsDoc = false;

    try {
      assignedNum = await runTransaction(db, async (tx) => {
        createdSettingsDoc = false;
        const draftSnap = await tx.get(draftRef);
        if (!draftSnap.exists()) return null;
        const dData = draftSnap.data() as Omit<OrderDoc, 'id'>;
        const settingsSnap = await tx.get(settingsRef);
        const currentSeq = settingsSnap.exists()
          ? Number((settingsSnap.data() as Partial<WorkspaceSettings>).nextOrderSeq) || 1
          : Number(settings.nextOrderSeq) || 1;
        const nextNum = Math.max(currentSeq, maxExisting + 1);

        const safeItems =
          Array.isArray(dData.items) && dData.items.length > 0
            ? dData.items.slice(0, 30).map((it) => ({
                name: clampStr(it.name, 200) || 'უსახელო ფილა',
                qty: clampNum(it.qty, 0, 10000),
                unitPrice: clampNum(it.unitPrice, 0, 1000000),
                isCustom: !!it.isCustom,
              }))
            : [{ name: 'უსახელო ფილა', qty: 1, unitPrice: 0, isCustom: true }];

        const safeYear = /^\d{4}$/.test(dData.year || '') ? dData.year : currentYear;
        const safeCreatedDate = /^\d{4}-\d{2}-\d{2}$/.test(dData.createdDate || '')
          ? dData.createdDate
          : getTodayIso();

        tx.set(doc(db, 'orders', newOrderId), {
          workspaceId: WORKSPACE_ID,
          orderNumber: nextNum,
          year: safeYear,
          clientName: clampStr(dData.clientName, 150) || 'დამკვეთი',
          phone: clampStr(dData.phone || '', 60),
          email: clampStr(dData.email || '', 150),
          items: safeItems,
          cncCost: clampNum(dData.cncCost, 0, 10000000),
          totalCost: clampNum(dData.totalCost, 0, 100000000),
          manualTotal: !!dData.manualTotal,
          createdDate: safeCreatedDate,
          confirmed: !!dData.confirmed,
          confirmedDate:
            dData.confirmed && /^\d{4}-\d{2}-\d{2}$/.test(dData.confirmedDate || '')
              ? dData.confirmedDate
              : '',
          completed: !!dData.completed,
          completedDate:
            dData.completed && /^\d{4}-\d{2}-\d{2}$/.test(dData.completedDate || '')
              ? dData.completedDate
              : '',
          needsInvoice: !!dData.needsInvoice,
          taxId: clampStr(dData.taxId || '', 40),
          note: clampStr(dData.note || '', 1000),
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (settingsSnap.exists()) {
          tx.update(settingsRef, {
            nextOrderSeq: nextNum + 1,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(settingsRef, {
            workspaceId: WORKSPACE_ID,
            theme: settings.theme || 'light',
            years: settings.years?.length ? settings.years : DEFAULT_YEARS,
            rate1: typeof settings.rate1 === 'number' ? settings.rate1 : 15,
            rate2: typeof settings.rate2 === 'number' ? settings.rate2 : 9,
            seeded: !!settings.seeded,
            nextOrderSeq: nextNum + 1,
            updatedAt: serverTimestamp(),
          });
          createdSettingsDoc = true;
        }

        tx.delete(draftRef);
        return nextNum;
      });
      if (createdSettingsDoc) {
        setSettingsDocExists(true);
      }
    } catch (err) {
      reportActionError(
        err,
        OperationType.WRITE,
        `orders/${newOrderId}`,
        'შეკვეთის გააქტიურება ვერ მოხერხდა'
      );
      return;
    }

    if (assignedNum === null) {
      showToast('შეკვეთა უკვე გააქტიურებული ან წაშლილია', 'info');
      return;
    }

    showToast(
      `შეკვეთა #${assignedNum} გააქტიურდა და გამოჩნდა ბუღალტერთან და ოპერატორთან`,
      'success'
    );
    void logActivity(
      `გააქტიურა შეკვეთა #${assignedNum} — ${draftOrder.clientName} (${formatGel(draftOrder.totalCost)})`,
      assignedNum
    ).catch(() => {});
  };

  const handleDeleteOrder = async (order: OrderDoc) => {
    if (!uid || !memberProfile) {
      toast.error('წაშლა ვერ მოხერხდა — სესია არ არის მზად');
      return;
    }
    if (order.isAdminDraft) {
      try {
        await deleteDoc(doc(db, 'draftOrders', order.id));
        showToast('მალული შეკვეთა წაიშალა', 'info');
      } catch (err) {
        reportActionError(
          err,
          OperationType.DELETE,
          `draftOrders/${order.id}`,
          'მალული შეკვეთის წაშლა ვერ მოხერხდა'
        );
      }
      return;
    }
    const deleterEmail = clampStr(firebaseUser?.email || '', 150).toLowerCase();
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        deletedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      reportActionError(
        err,
        OperationType.UPDATE,
        `orders/${order.id}`,
        `შეკვეთა #${order.orderNumber}-ის წაშლა ვერ მოხერხდა`
      );
      return;
    }

    if (deleterEmail) {
      await setDoc(doc(db, 'trashAudit', order.id), {
        workspaceId: WORKSPACE_ID,
        orderId: order.id,
        orderNumber: clampNum(order.orderNumber, 1, 10000000),
        clientName: clampStr(order.clientName, 150) || 'დამკვეთი',
        deletedByUid: uid,
        deletedByName: clampStr(memberProfile.displayName, 100) || 'თანამშრომელი',
        deletedByRole: memberProfile.role,
        deletedByEmail: deleterEmail,
        deletedAt: serverTimestamp(),
      }).catch((auditErr) => {
        console.warn('Trash audit write failed (order was moved to Trash):', auditErr);
      });
    }

    showToast(`შეკვეთა #${order.orderNumber} გადავიდა ნაგავში (30 დღით)`, 'info');
  };

  const handleBulkDeleteOrders = async (targets: OrderDoc[]) => {
    if (targets.length === 0) return;
    if (!uid || !memberProfile) {
      toast.error('წაშლა ვერ მოხერხდა — სესია არ არის მზად');
      return;
    }
    const deleterEmail = clampStr(firebaseUser?.email || '', 150).toLowerCase();
    const draftTargets = targets.filter((ord) => ord.isAdminDraft);
    const regularTargets = targets.filter((ord) => !ord.isAdminDraft);
    try {
      const CHUNK_SIZE = 300;
      for (let i = 0; i < regularTargets.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const ord of regularTargets.slice(i, i + CHUNK_SIZE)) {
          batch.update(doc(db, 'orders', ord.id), {
            deletedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      for (let i = 0; i < draftTargets.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const ord of draftTargets.slice(i, i + CHUNK_SIZE)) {
          batch.delete(doc(db, 'draftOrders', ord.id));
        }
        await batch.commit();
      }
    } catch (err) {
      reportActionError(
        err,
        OperationType.UPDATE,
        'orders',
        'მონიშნული შეკვეთების წაშლა ვერ მოხერხდა'
      );
      return;
    }

    if (deleterEmail && regularTargets.length > 0) {
      const AUDIT_CHUNK_SIZE = 300;
      for (let i = 0; i < regularTargets.length; i += AUDIT_CHUNK_SIZE) {
        const auditBatch = writeBatch(db);
        for (const ord of regularTargets.slice(i, i + AUDIT_CHUNK_SIZE)) {
          auditBatch.set(doc(db, 'trashAudit', ord.id), {
            workspaceId: WORKSPACE_ID,
            orderId: ord.id,
            orderNumber: clampNum(ord.orderNumber, 1, 10000000),
            clientName: clampStr(ord.clientName, 150) || 'დამკვეთი',
            deletedByUid: uid,
            deletedByName: clampStr(memberProfile.displayName, 100) || 'თანამშრომელი',
            deletedByRole: memberProfile.role,
            deletedByEmail: deleterEmail,
            deletedAt: serverTimestamp(),
          });
        }
        await auditBatch.commit().catch((auditErr) => {
          console.warn('Bulk trash audit write failed (orders were moved to Trash):', auditErr);
        });
      }
    }

    showToast(
      targets.length === 1
        ? draftTargets.length === 1
          ? 'მალული შეკვეთა წაიშალა'
          : `შეკვეთა #${targets[0].orderNumber} გადავიდა ნაგავში (30 დღით)`
        : `${targets.length} შეკვეთა წაიშალა`,
      'info'
    );
  };

  const handleRestoreOrderFromTrash = async (order: OrderDoc) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        deletedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      reportActionError(
        err,
        OperationType.UPDATE,
        `orders/${order.id}`,
        `შეკვეთა #${order.orderNumber}-ის აღდგენა ვერ მოხერხდა`
      );
      return;
    }

    if (isRealAdmin) {
      await deleteDoc(doc(db, 'trashAudit', order.id)).catch(() => {});
    }
    await logActivity(
      `ნაგვიდან აღადგინა შეკვეთა #${order.orderNumber} (${order.clientName})`,
      order.orderNumber
    );
  };

  const handlePermanentDeleteOrder = async (order: OrderDoc) => {
    if (!isRealAdmin) return;
    try {
      await deleteDoc(doc(db, 'orders', order.id));
    } catch (err) {
      reportActionError(
        err,
        OperationType.DELETE,
        `orders/${order.id}`,
        `შეკვეთა #${order.orderNumber}-ის სამუდამოდ წაშლა ვერ მოხერხდა`
      );
      return;
    }

    await deleteDoc(doc(db, 'trashAudit', order.id)).catch(() => {});
    showToast(`შეკვეთა #${order.orderNumber} სამუდამოდ წაიშალა`, 'info');
  };

  const handleEmptyTrash = async (ordersToPurge: OrderDoc[]) => {
    if (!isRealAdmin || ordersToPurge.length === 0) return;
    try {
      const CHUNK_SIZE = 300;
      for (let i = 0; i < ordersToPurge.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const ord of ordersToPurge.slice(i, i + CHUNK_SIZE)) {
          batch.delete(doc(db, 'orders', ord.id));
        }
        await batch.commit();
      }
      await Promise.allSettled(
        ordersToPurge.map((ord) => deleteDoc(doc(db, 'trashAudit', ord.id)))
      );
      showToast(`ნაგავი გასუფთავდა (${ordersToPurge.length} შეკვეთა)`, 'info');
    } catch (err) {
      reportActionError(
        err,
        OperationType.DELETE,
        'orders',
        'ნაგვის გასუფთავება ვერ მოხერხდა'
      );
    }
  };

  const handleRestoreOrderFromSpam = async (order: OrderDoc) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        note: clampStr(order.note || '', 1000),
        updatedAt: serverTimestamp(),
      });
      await logActivity(
        `სპამიდან დააბრუნა შეკვეთა #${order.orderNumber} (${order.clientName})`,
        order.orderNumber
      );
    } catch (err) {
      reportActionError(
        err,
        OperationType.UPDATE,
        `orders/${order.id}`,
        `შეკვეთა #${order.orderNumber}-ის სპამიდან დაბრუნება ვერ მოხერხდა`
      );
    }
  };

  const handleClearSpamOrders = async (spamOrders: OrderDoc[]) => {
    if (!isRealAdmin || !uid || !memberProfile || spamOrders.length === 0) return;
    const deleterEmail = clampStr(firebaseUser?.email || '', 150).toLowerCase();
    try {
      const CHUNK_SIZE = 300;
      for (let i = 0; i < spamOrders.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const ord of spamOrders.slice(i, i + CHUNK_SIZE)) {
          batch.update(doc(db, 'orders', ord.id), {
            deletedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      if (deleterEmail) {
        const auditChunks = 300;
        for (let i = 0; i < spamOrders.length; i += auditChunks) {
          const auditBatch = writeBatch(db);
          for (const ord of spamOrders.slice(i, i + auditChunks)) {
            auditBatch.set(doc(db, 'trashAudit', ord.id), {
              workspaceId: WORKSPACE_ID,
              orderId: ord.id,
              orderNumber: clampNum(ord.orderNumber, 1, 10000000),
              clientName: clampStr(ord.clientName, 150) || 'დამკვეთი',
              deletedByUid: uid,
              deletedByName: clampStr(memberProfile.displayName, 100) || 'თანამშრომელი',
              deletedByRole: memberProfile.role,
              deletedByEmail: deleterEmail,
              deletedAt: serverTimestamp(),
            });
          }
          await auditBatch.commit().catch((auditErr) => {
            console.warn('Spam trash audit write failed:', auditErr);
          });
        }
      }

      showToast(`სპამ შეკვეთები (${spamOrders.length}) გადავიდა ნაგავში`, 'info');
    } catch (err) {
      reportActionError(
        err,
        OperationType.UPDATE,
        'orders',
        'სპამის გასუფთავება ვერ მოხერხდა'
      );
    }
  };

  const handleJumpToOrder = async (orderNumber: number) => {
    let found = activeOrders.find((o) => o.orderNumber === orderNumber);
    if (!found) {
      const inTrash = trashedOrders.find((o) => o.orderNumber === orderNumber);
      if (inTrash) {
        setNotifDropdownOpen(false);
        setTrashModalOpen(true);
        showToast(`შეკვეთა #${orderNumber} ამჟამად ნაგავშია`, 'info');
        return;
      }
      try {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('workspaceId', '==', WORKSPACE_ID),
            where('orderNumber', '==', orderNumber),
            limit(1)
          )
        );
        if (!snap.empty) {
          const docData = {
            id: snap.docs[0].id,
            ...(snap.docs[0].data() as Omit<OrderDoc, 'id'>),
          };
          if (docData.deletedAt) {
            setCurrentYear(docData.year);
            setNotifDropdownOpen(false);
            setTrashModalOpen(true);
            showToast(`შეკვეთა #${orderNumber} (${docData.year} წ.) ამჟამად ნაგავშია`, 'info');
            return;
          }
          found = docData;
        }
      } catch {
        // Fall through to not-found toast
      }
    }
    if (!found) {
      setNotifDropdownOpen(false);
      showToast(`შეკვეთა #${orderNumber} ვერ მოიძებნა (შესაძლოა სამუდამოდ წაიშალა)`, 'info');
      return;
    }
    const switchedYear = found.year !== currentYear;
    if (switchedYear) {
      setCurrentYear(found.year);
    }
    const spam = isOrderSpam(found);
    const visibleInFilter =
      (orderFilter === 'all' && !spam) ||
      (orderFilter === 'unconfirmed' && !found.confirmed && !spam) ||
      (orderFilter === 'awaiting_cut' && found.confirmed && !found.completed) ||
      (orderFilter === 'completed' && found.completed) ||
      (orderFilter === 'spam' && spam);
    if (!visibleInFilter) {
      setOrderFilter(spam ? 'spam' : 'all');
    }
    setCncTabActive(false);
    setActiveTab('orders');
    setHighlightedOrderNumber(orderNumber);
    setNotifDropdownOpen(false);
    setTimeout(
      () => {
        const row = document.getElementById(`order-row-${orderNumber}`);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
      switchedYear ? 450 : 150
    );
    setTimeout(() => setHighlightedOrderNumber(null), 3200);
  };

  // Catalog CRUD (Admin & Accountant)
  const handleSaveCatalogItem = async (
    data: { name: string; category: CatalogCategory; price: number },
    existing: CatalogItemDoc | null
  ) => {
    if (!uid || !(isRealAdmin || realRole === 'accountant')) return;
    if (existing) {
      try {
        await updateDoc(doc(db, 'catalog', existing.id), {
          name: data.name,
          category: data.category,
          price: data.price,
          sortOrder: existing.sortOrder ?? 0,
          updatedAt: serverTimestamp(),
        });
        await logActivity(
          `შეცვალა კატალოგის ფასი: ${data.name} -> ${formatGel(data.price)}`,
          0,
          'catalog'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `catalog/${existing.id}`);
      }
    } else {
      const id = generateSafeId('cat');
      const maxSortOrder = catalog.reduce(
        (m, c) => Math.max(m, Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : 0),
        0
      );
      try {
        await setDoc(doc(db, 'catalog', id), {
          workspaceId: WORKSPACE_ID,
          name: data.name,
          category: data.category,
          price: data.price,
          sortOrder: maxSortOrder + 1,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logActivity(
          `დაამატა ახალი ფილა კატალოგში: ${data.name} (${formatGel(data.price)})`,
          0,
          'catalog'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `catalog/${id}`);
      }
    }
  };

  const handleDeleteCatalogItem = async (item: CatalogItemDoc) => {
    if (!(isRealAdmin || realRole === 'accountant')) return;
    try {
      await deleteDoc(doc(db, 'catalog', item.id));
      await logActivity(`წაშალა კატალოგიდან: ${item.name}`, 0, 'catalog');
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `catalog/${item.id}`, 'კატალოგიდან წაშლა ვერ მოხერხდა');
    }
  };

  const handleUpdateRateSettings = async (patch: RatePatch, activityText: string) => {
    if (!isRealAdmin) return;
    const cleanPatch: RatePatch = {};
    if (patch.rate1 !== undefined) cleanPatch.rate1 = clampNum(Number(patch.rate1), 0, 100);
    if (patch.rate2 !== undefined) cleanPatch.rate2 = clampNum(Number(patch.rate2), 0, 100);
    if (patch.rate3 !== undefined) cleanPatch.rate3 = clampNum(Number(patch.rate3), 0, 100);
    if (patch.rate4 !== undefined) cleanPatch.rate4 = clampNum(Number(patch.rate4), 0, 100);
    if (patch.rate5 !== undefined) cleanPatch.rate5 = clampNum(Number(patch.rate5), 0, 100);
    if (patch.rate1Label !== undefined) cleanPatch.rate1Label = clampStr(patch.rate1Label, 40).trim();
    if (patch.rate2Label !== undefined) cleanPatch.rate2Label = clampStr(patch.rate2Label, 40).trim();
    if (patch.rate3Label !== undefined) cleanPatch.rate3Label = clampStr(patch.rate3Label, 40).trim();
    if (patch.rate4Label !== undefined) cleanPatch.rate4Label = clampStr(patch.rate4Label, 40).trim();
    if (patch.rate5Label !== undefined) cleanPatch.rate5Label = clampStr(patch.rate5Label, 40).trim();
    if (patch.rate3Enabled !== undefined) cleanPatch.rate3Enabled = Boolean(patch.rate3Enabled);
    if (patch.rate4Enabled !== undefined) cleanPatch.rate4Enabled = Boolean(patch.rate4Enabled);
    if (patch.rate5Enabled !== undefined) cleanPatch.rate5Enabled = Boolean(patch.rate5Enabled);
    if (Object.keys(cleanPatch).length === 0) return;

    try {
      await saveWorkspaceSettingsPatch(cleanPatch);
      await logActivity(activityText, 0, 'summary');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'settings/workspace');
    }
  };

  // Inventory CRUD (Admin & Operator)
  const handleAdjustInventoryQty = async (item: InventoryItemDoc, newQty: number) => {
    const cleanQty = clampNum(newQty, 0, 100000);
    if (cleanQty === item.qty) return;

    const actor = memberProfile ? ROLE_META[memberProfile.role].label : 'სისტემა';
    const patch: Record<string, unknown> = {
      qty: cleanQty,
      updatedAtText: getNowFormatted(),
      updatedBy: clampStr(actor, 80),
      updatedAt: serverTimestamp(),
    };

    try {
      await updateDoc(doc(db, 'inventory', item.id), patch);
      await logActivity(`განაახლა მარაგი: ${item.name} -> ${cleanQty} ცალი`, 0, 'inventory');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `inventory/${item.id}`);
    }
  };

  const handleAddTool = async (data: {
    type: ToolType;
    toolId: string;
    code: string;
    name: string;
    specs: string;
    qty: number;
    minQty: number;
  }) => {
    if (!uid) return;
    const id = generateSafeId('inv');
    const actor = memberProfile ? ROLE_META[memberProfile.role].label : 'სისტემა';
    const maxSort = inventory.reduce(
      (m, i) => Math.max(m, Number.isFinite(Number(i.sortOrder)) ? Number(i.sortOrder) : 0),
      inventory.length
    );
    try {
      await setDoc(doc(db, 'inventory', id), {
        workspaceId: WORKSPACE_ID,
        ...data,
        sortOrder: maxSort + 1,
        updatedAtText: getNowFormatted(),
        updatedBy: clampStr(actor, 80),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const tag = [data.toolId, data.code].filter(Boolean).join(' / ');
      await logActivity(
        `დაამატა მარაგში${tag ? ` [${tag}]` : ''}: ${data.name} (${data.qty} ცალი)`,
        0,
        'inventory'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `inventory/${id}`);
    }
  };

  const handleUpdateTool = async (
    existing: InventoryItemDoc,
    data: {
      type: ToolType;
      toolId: string;
      code: string;
      name: string;
      specs: string;
      qty: number;
      minQty: number;
    }
  ) => {
    const actor = memberProfile ? ROLE_META[memberProfile.role].label : 'სისტემა';
    try {
      await updateDoc(doc(db, 'inventory', existing.id), {
        ...data,
        sortOrder: existing.sortOrder ?? 0,
        updatedAtText: getNowFormatted(),
        updatedBy: clampStr(actor, 80),
        updatedAt: serverTimestamp(),
      });
      await logActivity(`განაახლა ინსტრუმენტი: ${data.name} (${data.qty} ცალი)`, 0, 'inventory');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `inventory/${existing.id}`);
    }
  };

  const handleDeleteTool = async (item: InventoryItemDoc) => {
    try {
      await deleteDoc(doc(db, 'inventory', item.id));
      const linked = requisitions.filter((r) => r.invId === item.id);
      await Promise.allSettled(linked.map((r) => deleteDoc(doc(db, 'requisitions', r.id))));
      await logActivity(`წაშალა მარაგიდან: ${item.name}`, 0, 'inventory');
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `inventory/${item.id}`, 'ინსტრუმენტის წაშლა ვერ მოხერხდა');
    }
  };

  const handleAddRequisition = async (tool: InventoryItemDoc, qty: number) => {
    if (!uid) return;
    const existing = requisitions.find((r) => r.invId === tool.id);
    if (existing) {
      const nextQty = clampNum(existing.qty + qty, 1, 10000);
      try {
        await updateDoc(doc(db, 'requisitions', existing.id), {
          qty: nextQty,
          updatedAt: serverTimestamp(),
        });
        showToast(`განახლდა გამოსაწერი სია: ${tool.name} (${nextQty} ცალი)`, 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `requisitions/${existing.id}`);
      }
    } else {
      const id = generateSafeId('req');
      try {
        await setDoc(doc(db, 'requisitions', id), {
          workspaceId: WORKSPACE_ID,
          invId: tool.id,
          toolId: tool.toolId,
          code: tool.code,
          name: tool.name,
          qty,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast(`დაემატა გამოსაწერ სიაში: ${tool.name} (${qty} ცალი)`, 'success');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `requisitions/${id}`);
      }
    }
  };

  const handleUpdateRequisitionQty = async (req: RequisitionItemDoc, qty: number) => {
    try {
      await updateDoc(doc(db, 'requisitions', req.id), {
        qty,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `requisitions/${req.id}`);
    }
  };

  const handleDeleteRequisition = async (req: RequisitionItemDoc) => {
    try {
      await deleteDoc(doc(db, 'requisitions', req.id));
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `requisitions/${req.id}`, 'გამოსაწერი სიიდან წაშლა ვერ მოხერხდა');
    }
  };

  const handleClearRequisitions = async () => {
    if (requisitions.length === 0) return;
    try {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < requisitions.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const r of requisitions.slice(i, i + CHUNK_SIZE)) {
          batch.delete(doc(db, 'requisitions', r.id));
        }
        await batch.commit();
      }
      showToast('გამოსაწერი სია გასუფთავდა', 'info');
    } catch (err) {
      reportActionError(err, OperationType.DELETE, 'requisitions', 'გამოსაწერი სიის გასუფთავება ვერ მოხერხდა');
    }
  };

  const handleSendChat = async (text: string, orderRef: string) => {
    if (!uid || !memberProfile) return;
    const id = generateSafeId('msg');
    const senderPhotoUrl = sanitizePhotoUrl(memberProfile.photoURL || firebaseUser?.photoURL);
    try {
      await setDoc(doc(db, 'chatMessages', id), {
        workspaceId: WORKSPACE_ID,
        senderUid: uid,
        senderRole: memberProfile.role,
        senderName: clampStr(memberProfile.displayName, 100),
        senderPhotoUrl,
        text,
        orderRef,
        timeText: getTimeShort(),
        createdAt: serverTimestamp(),
      });
      playNotificationChime(soundEnabled);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `chatMessages/${id}`);
    }
  };

  const persistPrivateChatState = async (nextHiddenIds: string[], nextClearedMs: number) => {
    if (!uid) return;
    const boundedHidden = nextHiddenIds.slice(-WORKSPACE_LIMITS.hiddenChatIds);
    setHiddenChatIds(boundedHidden);
    setChatClearedBeforeMs(nextClearedMs);
    try {
      localStorage.setItem(`GEODECOR_CHAT_HIDDEN_${uid}`, JSON.stringify(boundedHidden));
      localStorage.setItem(`GEODECOR_CHAT_CLEARED_${uid}`, String(nextClearedMs));
    } catch {}

    const ref = doc(db, 'memberPrivate', uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          hiddenChatIds: boundedHidden,
          chatClearedBeforeMs: nextClearedMs,
          updatedAt: serverTimestamp(),
        });
      } else {
        const emailLower = (firebaseUser?.email || '').trim().toLowerCase();
        if (emailLower) {
          await setDoc(ref, {
            uid,
            workspaceId: WORKSPACE_ID,
            email: emailLower,
            hiddenChatIds: boundedHidden,
            chatClearedBeforeMs: nextClearedMs,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `memberPrivate/${uid}`);
    }
  };

  const handleDeleteChatForMe = async (msg: ChatMessageDoc) => {
    if (!uid) return;
    const nextHidden = Array.from(new Set([...hiddenChatIds, msg.id])).slice(
      -WORKSPACE_LIMITS.hiddenChatIds
    );
    await persistPrivateChatState(nextHidden, chatClearedBeforeMs);
    showToast('მესიჯი წაიშალა მხოლოდ თქვენთან', 'info');
  };

  const handleDeleteChatForEveryone = async (msg: ChatMessageDoc) => {
    if (!isRealAdmin) return;
    try {
      await deleteDoc(doc(db, 'chatMessages', msg.id));
      showToast('მესიჯი წაიშალა ყველასთან', 'info');
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `chatMessages/${msg.id}`, 'მესიჯის წაშლა ვერ მოხერხდა');
    }
  };

  const deleteAllInWorkspace = async (colName: 'chatMessages' | 'notifications'): Promise<number> => {
    const FETCH_LIMIT = 2000;
    const CHUNK_SIZE = 400;
    const MAX_LOOPS = 50;
    let totalDeleted = 0;

    for (let loop = 0; loop < MAX_LOOPS; loop += 1) {
      const snap = await getDocs(
        query(collection(db, colName), where('workspaceId', '==', WORKSPACE_ID), limit(FETCH_LIMIT))
      );
      if (snap.empty) break;

      for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + CHUNK_SIZE)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }

      totalDeleted += snap.docs.length;
      if (snap.docs.length < FETCH_LIMIT) break;
    }

    return totalDeleted;
  };

  const handleClearChatForMe = async () => {
    if (!uid) return;
    const maxMsgMs = chatMessages.reduce(
      (max, m) => Math.max(max, m.createdAt?.toMillis?.() ?? 0),
      0
    );
    const cutoffMs =
      maxMsgMs > 0
        ? Math.max(maxMsgMs, chatClearedBeforeMs)
        : Math.max(Date.now(), chatClearedBeforeMs);
    await persistPrivateChatState([], cutoffMs);
    setLastChatSeenMs(cutoffMs);
    try {
      localStorage.setItem(LAST_CHAT_SEEN_KEY, String(cutoffMs));
    } catch {}
    showToast('ჩათი გასუფთავდა მხოლოდ თქვენთან', 'info');
  };

  const handleClearChatForEveryone = async () => {
    if (!isRealAdmin) return;
    try {
      const deletedCount = await deleteAllInWorkspace('chatMessages');
      if (deletedCount > 0) {
        showToast(`ჩათი სრულად წაიშალა ყველასთან (${deletedCount})`, 'info');
      }
    } catch (err) {
      reportActionError(err, OperationType.DELETE, 'chatMessages', 'ჩათის გასუფთავება ვერ მოხერხდა');
    }
  };

  // Team management (Admin)
  const handleCreateInvite = async (email: string, displayName: string, role: RoleId) => {
    if (!uid || !isRealAdmin) return;
    const id = generateSafeId('invt');
    try {
      await setDoc(doc(db, 'invites', id), {
        workspaceId: WORKSPACE_ID,
        email,
        displayName,
        role,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
      showToast(`თანამშრომელი დამატებულია: ${email} (${ROLE_META[role].label})`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `invites/${id}`);
    }
  };

  const handleDeleteInvite = async (invite: TeamInvite) => {
    try {
      await deleteDoc(doc(db, 'invites', invite.id));
      showToast(`მოწვევა გაუქმდა: ${invite.email}`, 'info');
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `invites/${invite.id}`, 'მოწვევის გაუქმება ვერ მოხერხდა');
    }
  };

  const handleUpdateMemberName = async (member: MemberProfile, newName: string) => {
    if (!uid || !isRealAdmin) return;
    const cleanName = clampStr(newName, 100);
    if (!cleanName || cleanName === member.displayName) return;
    try {
      await updateDoc(doc(db, 'members', member.uid), {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
      if (member.uid === uid) {
        setMemberProfile((prev) => (prev ? { ...prev, displayName: cleanName } : prev));
      }
      showToast(`სახელი განახლდა: ${cleanName}`, 'success');
    } catch (err) {
      reportActionError(err, OperationType.UPDATE, `members/${member.uid}`, 'სახელის შეცვლა ვერ მოხერხდა');
      throw err;
    }
  };

  const handleSaveOwnDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !memberProfile || savingProfileName) return;
    const cleanName = clampStr(profileNameInput, 100);
    if (!cleanName) {
      toast.error('გთხოვთ მიუთითოთ სახელი და გვარი.');
      return;
    }
    if (cleanName === memberProfile.displayName) {
      setProfileNameModalOpen(false);
      return;
    }
    setSavingProfileName(true);
    try {
      await updateDoc(doc(db, 'members', uid), {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
      setMemberProfile((prev) => (prev ? { ...prev, displayName: cleanName } : prev));
      setProfileNameModalOpen(false);
      showToast(`სახელი განახლდა: ${cleanName}`, 'success');
    } catch (err) {
      reportActionError(err, OperationType.UPDATE, `members/${uid}`, 'სახელის შეცვლა ვერ მოხერხდა');
    } finally {
      setSavingProfileName(false);
    }
  };

  const handleUpdateInviteName = async (invite: TeamInvite, newName: string) => {
    if (!uid || !isRealAdmin) return;
    const cleanName = clampStr(newName, 100);
    if (!cleanName || cleanName === invite.displayName) return;
    try {
      await updateDoc(doc(db, 'invites', invite.id), {
        displayName: cleanName,
      });
      showToast(`მოწვევის სახელი განახლდა: ${cleanName}`, 'success');
    } catch (err) {
      reportActionError(err, OperationType.UPDATE, `invites/${invite.id}`, 'სახელის შეცვლა ვერ მოხერხდა');
      throw err;
    }
  };

  const handleUpdateMemberRole = async (member: MemberProfile, newRole: RoleId) => {
    try {
      await updateDoc(doc(db, 'members', member.uid), {
        role: newRole,
        avatar: ROLE_META[newRole].avatar,
        updatedAt: serverTimestamp(),
      });
      showToast(`${member.displayName} — როლი შეიცვალა: ${ROLE_META[newRole].label}`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `members/${member.uid}`);
    }
  };

  const handleRemoveMember = async (member: MemberProfile) => {
    try {
      await deleteDoc(doc(db, 'members', member.uid));
      await deleteDoc(doc(db, 'memberPrivate', member.uid)).catch(() => {});
      showToast(`თანამშრომელს გაუუქმდა წვდომა: ${member.displayName}`, 'info');
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `members/${member.uid}`, 'თანამშრომლის წაშლა ვერ მოხერხდა');
    }
  };

  const handleClearNotifications = async () => {
    if (!isRealAdmin) return;
    try {
      const deletedCount = await deleteAllInWorkspace('notifications');
      if (deletedCount > 0) {
        showToast(`შეტყობინებების ისტორია სრულად გასუფთავდა (${deletedCount})`, 'info');
      }
    } catch (err) {
      reportActionError(err, OperationType.DELETE, 'notifications', 'შეტყობინებების გასუფთავება ვერ მოხერხდა');
    }
  };

  const getOrderMonthKey = (o: OrderDoc) =>
    monthKeyFromIsoDate(o.createdDate) ||
    monthKeyFromMs(o.createdAt?.toMillis?.()) ||
    monthKeyFromSafeId(o.id);

  const getCreatedMonthKey = (item: { id: string; createdAt?: { toMillis?: () => number } }) =>
    monthKeyFromMs(item.createdAt?.toMillis?.()) || monthKeyFromSafeId(item.id);

  const getTrashAuditMonthKey = (item: TrashAuditDoc) =>
    monthKeyFromMs(item.deletedAt?.toMillis?.()) || monthKeyFromSafeId(item.id);

  const trashAuditList = useMemo(() => Object.values(trashAuditMap), [trashAuditMap]);
  const memberPrivateList = useMemo(() => Object.values(memberEmailsMap), [memberEmailsMap]);

  const summaryOrders = useMemo(() => {
    const byId = new Map<string, OrderDoc>();
    for (const o of crossYearSummaryOrders) {
      if (!o.deletedAt && o.completed) byId.set(o.id, o);
    }
    for (const o of currentYearOrders) {
      if (o.deletedAt) {
        byId.delete(o.id);
      } else {
        byId.set(o.id, o);
      }
    }
    for (const o of yearCompletedExtraOrders) {
      if (!byId.has(o.id)) byId.set(o.id, o);
    }
    return Array.from(byId.values());
  }, [crossYearSummaryOrders, yearCompletedExtraOrders, currentYearOrders]);

  const handleCheckCrossYearSummary = async () => {
    if (!(isRealAdmin || realRole === 'operator') || checkingCrossYear) return;
    setCheckingCrossYear(true);
    const safeQueryYear = /^\d{4}$/.test(currentYear)
      ? currentYear
      : String(new Date().getFullYear());
    const yearPrefix = `${safeQueryYear}-`;
    try {
      const snap = await getDocs(
        query(
          collection(db, 'orders'),
          where('workspaceId', '==', WORKSPACE_ID),
          where('completed', '==', true),
          limit(WORKSPACE_LIMITS.orders)
        )
      );
      const extras: OrderDoc[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Omit<OrderDoc, 'id'>;
        if (data.deletedAt || data.year === safeQueryYear) continue;
        if (typeof data.completedDate === 'string' && data.completedDate.startsWith(yearPrefix)) {
          extras.push({ id: d.id, ...data });
        }
      }
      setCrossYearSummaryOrders(extras);
      setCrossYearCheckedYear(safeQueryYear);
      showToast(
        extras.length > 0
          ? `ნაპოვნია ${extras.length} შეკვეთა სხვა წლიდან (${safeQueryYear}-ში დასრულებული)`
          : `სხვა წლიდან ${safeQueryYear}-ში დასრულებული შეკვეთები არ მოიძებნა`,
        'info'
      );
    } catch (err) {
      reportActionError(err, OperationType.LIST, 'orders', 'სხვა წლის შემოწმება ვერ მოხერხდა');
    } finally {
      setCheckingCrossYear(false);
    }
  };

  const fetchAllOrdersForYear = async (year: string): Promise<OrderDoc[]> => {
    const snap = await getDocs(
      query(
        collection(db, 'orders'),
        where('workspaceId', '==', WORKSPACE_ID),
        where('year', '==', year),
        limit(WORKSPACE_LIMITS.orders)
      )
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }));
  };

  const fetchYearArchiveDoc = async (year: string): Promise<YearArchiveDoc | null> => {
    const snap = await getDoc(doc(db, 'yearArchives', year));
    return snap.exists()
      ? ({ id: snap.id, ...(snap.data() as Omit<YearArchiveDoc, 'id'>) } as YearArchiveDoc)
      : null;
  };

  const handleExportYearExcel = async () => {
    if (!(isRealAdmin || realRole === 'operator')) return;
    const safeYear = /^\d{4}$/.test(currentYear) ? currentYear : String(new Date().getFullYear());
    try {
      const [yearOrders, freshArch] = await Promise.all([
        fetchAllOrdersForYear(safeYear),
        fetchYearArchiveDoc(safeYear),
      ]);
      const activeRateConfigs = getSummaryRateSlots(settings)
        .filter((r) => r.enabled)
        .map((r) => ({ label: r.label, percent: r.percent }));
      await exportYearOrdersToExcel(
        safeYear,
        yearOrders,
        settings.rate1,
        settings.rate2,
        freshArch,
        activeRateConfigs
      );
      showToast(`${safeYear} წლის შეკვეთები ჩამოიტვირთა Excel ფაილად`, 'success');
    } catch (err) {
      reportActionError(err, OperationType.LIST, 'orders', 'Excel ექსპორტი ვერ მოხერხდა');
    }
  };

  const handleArchiveYear = async (carryOverUnfinished = true) => {
    if (!uid || !isRealAdmin || archivingYear) return;
    setArchivingYear(true);
    const safeYear = /^\d{4}$/.test(currentYear) ? currentYear : String(new Date().getFullYear());
    const targetNextYear = String(Number(safeYear) + 1);
    try {
      const [yearOrders, existingArch] = await Promise.all([
        fetchAllOrdersForYear(safeYear),
        fetchYearArchiveDoc(safeYear),
      ]);
      if (yearOrders.length === 0) {
        showToast(`${safeYear} წელს საარქივო შეკვეთები არ არის`, 'info');
        return;
      }

      const unfinishedOrders = carryOverUnfinished
        ? yearOrders.filter((o) => !o.deletedAt && !o.completed)
        : [];
      const ordersToArchive = carryOverUnfinished
        ? yearOrders.filter((o) => !!o.deletedAt || !!o.completed)
        : yearOrders;

      // 1. Export formatted Excel backup using FRESH archive totals BEFORE changing anything
      const activeRateConfigs = getSummaryRateSlots(settings)
        .filter((r) => r.enabled)
        .map((r) => ({ label: r.label, percent: r.percent }));
      await exportYearOrdersToExcel(
        safeYear,
        yearOrders,
        settings.rate1,
        settings.rate2,
        existingArch,
        activeRateConfigs
      );

      // 2. Group completed totals by ACTUAL completion year so cross-year orders stay in Summary
      const totalsByYear = computeMonthlyCompletedTotalsByYear(ordersToArchive, safeYear);
      const hasArchiveableActive = ordersToArchive.some((o) => !o.deletedAt);
      const safeBucket = totalsByYear[safeYear] || {
        monthCounts: new Array<number>(12).fill(0),
        monthCncTotals: new Array<number>(12).fill(0),
        orderCount: 0,
      };
      const mergedSafe = mergeArchiveArrays(
        existingArch,
        safeBucket.monthCounts,
        safeBucket.monthCncTotals
      );
      const nextSafeArchivedCount = Math.min(
        1000000,
        (Number(existingArch?.archivedOrdersCount) || 0) +
          ordersToArchive.filter((o) => !o.deletedAt).length
      );
      if (hasArchiveableActive || safeBucket.orderCount > 0) {
        const safeArchRef = doc(db, 'yearArchives', safeYear);
        const safeArchivePayload = {
          workspaceId: WORKSPACE_ID,
          year: safeYear,
          monthCounts: mergedSafe.monthCounts,
          monthCncTotals: mergedSafe.monthCncTotals,
          archivedOrdersCount: nextSafeArchivedCount,
          archivedBy: uid,
          archivedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (existingArch) {
          await updateDoc(safeArchRef, safeArchivePayload);
        } else {
          await setDoc(safeArchRef, safeArchivePayload);
        }
      }

      // 3. Preserve cross-year completed orders (e.g. created in 2025, completed in 2026) in targetYear archive
      const crossYears = Object.keys(totalsByYear).filter((y) => y !== safeYear);
      let transferredCount = 0;
      for (const targetYear of crossYears) {
        const bucket = totalsByYear[targetYear];
        const targetRef = doc(db, 'yearArchives', targetYear);
        const targetExisting = await fetchYearArchiveDoc(targetYear);
        const mergedTarget = mergeArchiveArrays(
          targetExisting,
          bucket.monthCounts,
          bucket.monthCncTotals
        );
        const targetCount = Math.min(
          1000000,
          (Number(targetExisting?.archivedOrdersCount) || 0) + bucket.orderCount
        );
        const targetPayload = {
          workspaceId: WORKSPACE_ID,
          year: targetYear,
          monthCounts: mergedTarget.monthCounts,
          monthCncTotals: mergedTarget.monthCncTotals,
          archivedOrdersCount: targetCount,
          archivedBy: uid,
          archivedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (targetExisting) {
          await updateDoc(targetRef, targetPayload);
        } else {
          await setDoc(targetRef, targetPayload);
        }
        transferredCount += bucket.orderCount;
      }

      // 4. Carry over unfinished orders to next year (year field only; createdDate remains immutable)
      if (unfinishedOrders.length > 0) {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < unfinishedOrders.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          for (const o of unfinishedOrders.slice(i, i + CHUNK_SIZE)) {
            batch.update(doc(db, 'orders', o.id), {
              year: targetNextYear,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        if (!settings.years.includes(targetNextYear)) {
          const nextYears = [...settings.years, targetNextYear]
            .sort((a, b) => Number(a) - Number(b))
            .slice(0, 30);
          await saveWorkspaceSettingsPatch({ years: nextYears });
        }
      }

      // 5. Delete archived year's completed/trashed orders and matching trashAudit records
      if (ordersToArchive.length > 0) {
        await commitBatchDeletes(ordersToArchive.map((o) => doc(db, 'orders', o.id)));
        await Promise.allSettled(
          ordersToArchive
            .filter((o) => o.deletedAt)
            .map((o) => deleteDoc(doc(db, 'trashAudit', o.id)))
        );
      }

      if (hasArchiveableActive || safeBucket.orderCount > 0) {
        setYearArchive({
          id: safeYear,
          workspaceId: WORKSPACE_ID,
          year: safeYear,
          monthCounts: mergedSafe.monthCounts,
          monthCncTotals: mergedSafe.monthCncTotals,
          archivedOrdersCount: nextSafeArchivedCount,
          archivedBy: uid,
        });
      }
      setYearCompletedExtraOrders([]);
      const crossMsg =
        transferredCount > 0
          ? ` (${transferredCount} სხვა წელში დასრულებული შეკვეთის ჯამი გადატანილია: ${crossYears.join(', ')})`
          : '';
      const carryMsg =
        unfinishedOrders.length > 0
          ? `, ${unfinishedOrders.length} შეუსრულებელი შეკვეთა გადავიდა ${targetNextYear} წელში`
          : '';
      showToast(
        `${safeYear} წელი დაარქივდა: Excel ჩამოიტვირთა, წაიშალა ${ordersToArchive.length} შეკვეთა${carryMsg}${crossMsg}`,
        'success'
      );
    } catch (err) {
      reportActionError(err, OperationType.DELETE, `orders/${safeYear}`, 'წლის არქივაცია ვერ მოხერხდა');
    } finally {
      setArchivingYear(false);
    }
  };

  const limitAlerts = useMemo<LimitAlertItem[]>(() => {
    if (!isEffectiveAdmin) return [];
    const candidates: Array<LimitAlertItem | null> = [
      buildLimitAlert({
        key: 'orders',
        label: `შეკვეთები (${currentYear} წ.)`,
        count: orders.length,
        max: WORKSPACE_LIMITS.orders,
        items: orders,
        getMonthKey: getOrderMonthKey,
      }),
      buildLimitAlert({
        key: 'catalog',
        label: 'ფასების კატალოგი',
        count: catalog.length,
        max: WORKSPACE_LIMITS.catalog,
        items: catalog,
        getMonthKey: getCreatedMonthKey,
      }),
      buildLimitAlert({
        key: 'inventory',
        label: 'მარაგი (ფრეზები და ცანგები)',
        count: inventory.length,
        max: WORKSPACE_LIMITS.inventory,
        items: inventory,
        getMonthKey: getCreatedMonthKey,
      }),
      buildLimitAlert({
        key: 'requisitions',
        label: 'გამოსაწერი სია',
        count: requisitions.length,
        max: WORKSPACE_LIMITS.requisitions,
        items: requisitions,
        getMonthKey: getCreatedMonthKey,
      }),
      buildLimitAlert({
        key: 'chatMessages',
        label: 'ჩათის შეტყობინებები',
        count: chatMessages.length,
        max: WORKSPACE_LIMITS.chatMessages,
        items: chatMessages,
        getMonthKey: getCreatedMonthKey,
      }),
      buildLimitAlert({
        key: 'notifications',
        label: 'ცვლილებების ისტორია',
        count: notifications.length,
        max: WORKSPACE_LIMITS.notifications,
        items: notifications,
        getMonthKey: getCreatedMonthKey,
      }),
      buildLimitAlert({
        key: 'trashAudit',
        label: 'ნაგვის აუდიტი',
        count: trashAuditList.length,
        max: WORKSPACE_LIMITS.trashAudit,
        items: trashAuditList,
        getMonthKey: getTrashAuditMonthKey,
      }),
      buildLimitAlert({
        key: 'invites',
        label: 'მოწვევები',
        count: invitesList.length,
        max: WORKSPACE_LIMITS.invites,
        items: invitesList,
        getMonthKey: getCreatedMonthKey,
      }),
      buildLimitAlert({
        key: 'memberPrivate',
        label: 'თანამშრომელთა პირადი პროფილები',
        count: memberPrivateList.length,
        max: WORKSPACE_LIMITS.memberPrivate,
        deletable: false,
        readOnlyHint:
          'თანამშრომელთა პროფილების უსაფრთხოდ წასაშლელად გამოიყენეთ „გუნდი“ მენიუ.',
      }),
      buildLimitAlert({
        key: 'hiddenChatIds',
        label: 'თქვენი დამალული ჩათის მესიჯები',
        count: hiddenChatIds.length,
        max: WORKSPACE_LIMITS.hiddenChatIds,
        items: hiddenChatIds,
        getMonthKey: (id) => monthKeyFromSafeId(id),
      }),
    ];
    return candidates.filter((item): item is LimitAlertItem => item !== null);
  }, [
    isEffectiveAdmin,
    currentYear,
    orders,
    catalog,
    inventory,
    requisitions,
    chatMessages,
    notifications,
    trashAuditList,
    invitesList,
    memberPrivateList,
    hiddenChatIds,
  ]);

  const commitBatchDeletes = async (refs: Array<ReturnType<typeof doc>>) => {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const r of refs.slice(i, i + CHUNK_SIZE)) {
        batch.delete(r);
      }
      await batch.commit();
    }
  };

  const handleDeleteOldestMonth = async (category: LimitCategoryKey) => {
    if (!isRealAdmin || limitBusyKey) return;
    setLimitBusyKey(category);
    try {
      let deletedCount = 0;
      let monthLabel = '';
      let catLabel = '';

      if (category === 'orders') {
        catLabel = `შეკვეთები (${currentYear} წ.)`;
        const bucket = findOldestMonthBucket(orders, getOrderMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((o) => doc(db, 'orders', o.id)));
        await Promise.allSettled(
          bucket.items.filter((o) => o.deletedAt).map((o) => deleteDoc(doc(db, 'trashAudit', o.id)))
        );
        deletedCount = bucket.items.length;
      } else if (category === 'catalog') {
        catLabel = 'ფასების კატალოგი';
        const bucket = findOldestMonthBucket(catalog, getCreatedMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((c) => doc(db, 'catalog', c.id)));
        deletedCount = bucket.items.length;
      } else if (category === 'inventory') {
        catLabel = 'მარაგი';
        const bucket = findOldestMonthBucket(inventory, getCreatedMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        const invIds = new Set(bucket.items.map((i) => i.id));
        const refs = [
          ...bucket.items.map((i) => doc(db, 'inventory', i.id)),
          ...requisitions.filter((r) => invIds.has(r.invId)).map((r) => doc(db, 'requisitions', r.id)),
        ];
        await commitBatchDeletes(refs);
        deletedCount = bucket.items.length;
      } else if (category === 'requisitions') {
        catLabel = 'გამოსაწერი სია';
        const bucket = findOldestMonthBucket(requisitions, getCreatedMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((r) => doc(db, 'requisitions', r.id)));
        deletedCount = bucket.items.length;
      } else if (category === 'chatMessages') {
        catLabel = 'ჩათის შეტყობინებები';
        const bucket = findOldestMonthBucket(chatMessages, getCreatedMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((m) => doc(db, 'chatMessages', m.id)));
        deletedCount = bucket.items.length;
      } else if (category === 'notifications') {
        catLabel = 'ცვლილებების ისტორია';
        const bucket = findOldestMonthBucket(notifications, getCreatedMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((n) => doc(db, 'notifications', n.id)));
        deletedCount = bucket.items.length;
      } else if (category === 'trashAudit') {
        catLabel = 'ნაგვის აუდიტი';
        const bucket = findOldestMonthBucket(trashAuditList, getTrashAuditMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((a) => doc(db, 'trashAudit', a.id)));
        deletedCount = bucket.items.length;
      } else if (category === 'invites') {
        catLabel = 'მოწვევები';
        const bucket = findOldestMonthBucket(invitesList, getCreatedMonthKey);
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        await commitBatchDeletes(bucket.items.map((inv) => doc(db, 'invites', inv.id)));
        deletedCount = bucket.items.length;
      } else if (category === 'hiddenChatIds') {
        catLabel = 'დამალული ჩათის მესიჯები';
        const bucket = findOldestMonthBucket(hiddenChatIds, (id) => monthKeyFromSafeId(id));
        if (!bucket) return;
        monthLabel = bucket.monthLabel;
        const removeSet = new Set(bucket.items);
        const remaining = hiddenChatIds.filter((id) => !removeSet.has(id));
        await persistPrivateChatState(remaining, chatClearedBeforeMs);
        deletedCount = bucket.items.length;
      }

      if (deletedCount > 0) {
        showToast(
          `${catLabel}: წაიშალა ${monthLabel} (${deletedCount} ჩანაწერი)`,
          'success'
        );
      }
    } catch (err) {
      reportActionError(err, OperationType.DELETE, category, 'ყველაზე ძველი თვის წაშლა ვერ მოხერხდა');
    } finally {
      setLimitBusyKey(null);
    }
  };

  const handleSeedCatalogOnly = async () => {
    if (!uid || !(isRealAdmin || realRole === 'accountant') || seedingBusy) return;
    setSeedingBusy(true);
    try {
      const existingIds = new Set(catalog.map((c) => c.id));
      const batch = writeBatch(db);
      let addedCount = 0;
      STARTER_CATALOG.forEach((item, idx) => {
        const docId = `cat_seed_${idx + 1}`;
        if (!existingIds.has(docId)) {
          batch.set(doc(db, 'catalog', docId), {
            workspaceId: WORKSPACE_ID,
            name: item.name,
            category: item.category,
            price: item.price,
            sortOrder: idx + 1,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          addedCount += 1;
        }
      });
      if (settingsDocExists && isRealAdmin) {
        batch.update(doc(db, 'settings', 'workspace'), {
          seeded: true,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      if (addedCount > 0) {
        showToast(`${addedCount} სტანდარტული MDF ფილა ჩაიტვირთა ბაზაში`, 'success');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'catalog');
    } finally {
      setSeedingBusy(false);
    }
  };
  // Auto-seed the 22 standard catalog boards exactly once per workspace (guarded by settings.seeded)
  useEffect(() => {
    if (
      accessState !== 'granted' ||
      !isRealAdmin ||
      !uid ||
      !settingsDocExists ||
      !catalogLoaded ||
      settings.seeded ||
      seedingBusy ||
      autoCatalogSeedAttemptedRef.current
    ) {
      return;
    }

    autoCatalogSeedAttemptedRef.current = true;
    if (catalog.length === 0) {
      void handleSeedCatalogOnly();
    } else {
      void saveWorkspaceSettingsPatch({ seeded: true }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessState, isRealAdmin, uid, settingsDocExists, catalogLoaded, settings.seeded, seedingBusy, catalog.length]);

  const handleImportInventoryRows = async (
    rows: ParsedInventoryRow[],
    mode: 'merge' | 'replace'
  ) => {
    if (!uid || !isRealFullStaff || seedingBusy || rows.length === 0) return;
    setSeedingBusy(true);
    const actor = memberProfile ? ROLE_META[memberProfile.role].label : 'ადმინი';
    const nowText = getNowFormatted();

    try {
      const ops: Array<
        | { kind: 'delete'; col: 'inventory' | 'requisitions'; id: string }
        | { kind: 'set'; id: string; data: Record<string, unknown> }
        | { kind: 'update'; id: string; data: Record<string, unknown> }
      > = [];

      if (mode === 'replace') {
        for (const oldInv of inventory) {
          ops.push({ kind: 'delete', col: 'inventory', id: oldInv.id });
        }
        for (const reqItem of requisitions) {
          ops.push({ kind: 'delete', col: 'requisitions', id: reqItem.id });
        }
        rows.forEach((row, idx) => {
          const docId = generateSafeId('inv_xls');
          ops.push({
            kind: 'set',
            id: docId,
            data: {
              workspaceId: WORKSPACE_ID,
              toolId: clampStr(row.toolId, 40),
              type: row.type,
              code: clampStr(row.code, 60),
              name: clampStr(row.name, 200) || 'ინსტრუმენტი',
              specs: clampStr(row.specs, 300),
              qty: clampNum(row.qty, 0, 100000),
              minQty: clampNum(row.minQty, 0, 100000),
              sortOrder: idx + 1,
              updatedAtText: nowText,
              updatedBy: clampStr(actor, 80),
              createdBy: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        });
      } else {
        const byKey = new Map<string, InventoryItemDoc>();
        for (const inv of inventory) {
          byKey.set(`${inv.type}:${inv.name.trim().toLowerCase()}`, inv);
        }
        let maxSort = inventory.reduce(
          (m, i) => Math.max(m, Number.isFinite(Number(i.sortOrder)) ? Number(i.sortOrder) : 0),
          inventory.length
        );

        for (const row of rows) {
          const key = `${row.type}:${row.name.trim().toLowerCase()}`;
          const existing = byKey.get(key);
          if (existing) {
            ops.push({
              kind: 'update',
              id: existing.id,
              data: {
                toolId: clampStr(row.toolId || existing.toolId, 40),
                type: row.type,
                code: clampStr(row.code || existing.code, 60),
                name: clampStr(row.name, 200) || existing.name,
                specs: clampStr(row.specs || existing.specs, 300),
                qty: clampNum(row.qty, 0, 100000),
                minQty: clampNum(row.minQty, 0, 100000),
                sortOrder: existing.sortOrder ?? row.sortOrder,
                updatedAtText: nowText,
                updatedBy: clampStr(actor, 80),
                updatedAt: serverTimestamp(),
              },
            });
          } else {
            maxSort += 1;
            const docId = generateSafeId('inv_xls');
            ops.push({
              kind: 'set',
              id: docId,
              data: {
                workspaceId: WORKSPACE_ID,
                toolId: clampStr(row.toolId, 40),
                type: row.type,
                code: clampStr(row.code, 60),
                name: clampStr(row.name, 200) || 'ინსტრუმენტი',
                specs: clampStr(row.specs, 300),
                qty: clampNum(row.qty, 0, 100000),
                minQty: clampNum(row.minQty, 0, 100000),
                sortOrder: maxSort,
                updatedAtText: nowText,
                updatedBy: clampStr(actor, 80),
                createdBy: uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            });
          }
        }
      }

      const CHUNK_SIZE = 400;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const op of ops.slice(i, i + CHUNK_SIZE)) {
          if (op.kind === 'delete') {
            batch.delete(doc(db, op.col, op.id));
          } else if (op.kind === 'set') {
            batch.set(doc(db, 'inventory', op.id), op.data);
          } else {
            batch.update(doc(db, 'inventory', op.id), op.data);
          }
        }
        await batch.commit();
      }

      await logActivity(
        `Excel-დან იმპორტირებულია ${rows.length} პოზიცია (${mode === 'replace' ? 'ჩანაცვლებით' : 'განახლება/დამატებით'})`,
        0,
        'inventory'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'inventory');
    } finally {
      setSeedingBusy(false);
    }
  };

  const handleImportExcelOrders = async (
    rows: ParsedOrderRow[],
    mode: 'add' | 'prepend' | 'replace'
  ) => {
    if (!uid || !isRealAdmin || seedingBusy || rows.length === 0) return;
    setSeedingBusy(true);
    try {
      const allTargetYears = Array.from(
        new Set(rows.map((r) => (/^\d{4}$/.test(r.year) ? r.year : currentYear)))
      );
      const yearsToFetch =
        mode === 'prepend'
          ? allTargetYears
          : allTargetYears.filter((y) => y !== currentYear);
      const fetchedOrders: OrderDoc[] = [];
      for (const y of yearsToFetch) {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('workspaceId', '==', WORKSPACE_ID),
            where('year', '==', y),
            limit(WORKSPACE_LIMITS.orders)
          )
        );
        snap.docs.forEach((d) => {
          fetchedOrders.push({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) });
        });
      }
      const combinedById = new Map<string, OrderDoc>();
      for (const ord of mode === 'prepend' ? [...fetchedOrders, ...orders] : [...orders, ...fetchedOrders]) {
        combinedById.set(ord.id, ord);
      }
      const combinedOrders = Array.from(combinedById.values());
      const combinedActiveOrders = combinedOrders.filter((o) => !o.deletedAt);

      const { newRows, duplicateCount } =
        mode === 'add' || mode === 'prepend'
          ? partitionExcelOrderRows(rows, combinedActiveOrders, currentYear)
          : { newRows: rows, duplicateCount: 0 };

      if ((mode === 'add' || mode === 'prepend') && newRows.length === 0) {
        showToast('ატვირთულ მონაცემებში ყველა შეკვეთა უკვე ბაზაშია', 'info');
        return;
      }

      const orderedRows =
        mode === 'prepend'
          ? newRows
              .map((row, idx) => ({ row, idx }))
              .sort((a, b) => {
                const da = /^\d{4}-\d{2}-\d{2}$/.test(a.row.createdDate)
                  ? a.row.createdDate
                  : '9999-99-99';
                const dbDate = /^\d{4}-\d{2}-\d{2}$/.test(b.row.createdDate)
                  ? b.row.createdDate
                  : '9999-99-99';
                if (da !== dbDate) return da.localeCompare(dbDate);
                const ca = /^\d{4}-\d{2}-\d{2}$/.test(a.row.completedDate)
                  ? a.row.completedDate
                  : da;
                const cb = /^\d{4}-\d{2}-\d{2}$/.test(b.row.completedDate)
                  ? b.row.completedDate
                  : dbDate;
                if (ca !== cb) return ca.localeCompare(cb);
                return a.idx - b.idx;
              })
              .map((entry) => entry.row)
          : newRows;

      const catalogByName = new Map<string, CatalogItemDoc>();
      for (const c of catalog) {
        catalogByName.set(c.name.trim().toLowerCase(), c);
      }

      const targetYears = new Set(
        orderedRows.map((r) => (/^\d{4}$/.test(r.year) ? r.year : currentYear))
      );

      const ops: Array<
        | { kind: 'delete'; id: string }
        | { kind: 'update'; id: string; data: Record<string, unknown> }
        | { kind: 'set'; id: string; data: Record<string, unknown> }
      > = [];

      let remainingOrders = combinedOrders;
      if (mode === 'replace') {
        const toDelete = combinedOrders.filter((o) => !o.deletedAt && targetYears.has(o.year));
        remainingOrders = combinedOrders.filter((o) => o.deletedAt || !targetYears.has(o.year));
        for (const oldOrd of toDelete) {
          ops.push({ kind: 'delete', id: oldOrd.id });
        }
      }

      const remainingActiveOrders = remainingOrders.filter((o) => !o.deletedAt);
      const prependCount = mode === 'prepend' ? orderedRows.length : 0;

      let nextNum = 1;
      let maxShiftedNum = 0;
      const usedOrderNumbers = new Set<number>();

      if (mode === 'prepend') {
        // Shift existing active orders upward first so #1..#K opens cleanly at the bottom
        const ordersToShift = remainingActiveOrders
          .filter((o) => targetYears.has(o.year))
          .sort((a, b) => (Number(a.orderNumber) || 0) - (Number(b.orderNumber) || 0));
        let fallbackShiftCursor = prependCount + 1;
        for (const existingOrd of ordersToShift) {
          const oldNum = Number(existingOrd.orderNumber);
          const shiftedNum =
            Number.isFinite(oldNum) && oldNum >= 1 && !usedOrderNumbers.has(Math.round(oldNum) + prependCount)
              ? Math.round(oldNum) + prependCount
              : (() => {
                  while (usedOrderNumbers.has(fallbackShiftCursor)) fallbackShiftCursor += 1;
                  return fallbackShiftCursor;
                })();
          usedOrderNumbers.add(shiftedNum);
          fallbackShiftCursor = Math.max(fallbackShiftCursor, shiftedNum + 1);
          maxShiftedNum = Math.max(maxShiftedNum, shiftedNum);
          ops.push({
            kind: 'update',
            id: existingOrd.id,
            data: {
              orderNumber: clampNum(shiftedNum, 1, 10000000),
              updatedAt: serverTimestamp(),
            },
          });
        }
        nextNum = 1;
      } else {
        const maxRemainingNum = remainingActiveOrders.reduce(
          (m, o) => Math.max(m, Number.isFinite(Number(o.orderNumber)) ? Number(o.orderNumber) : 0),
          0
        );
        nextNum = maxRemainingNum + 1;
        remainingActiveOrders.forEach((o) => {
          const n = Number(o.orderNumber);
          if (Number.isFinite(n) && n >= 1) usedOrderNumbers.add(n);
        });
      }

      for (const row of orderedRows) {
        const safeYear = /^\d{4}$/.test(row.year) ? row.year : currentYear;
        const safeItems = (
          row.items.length > 0
            ? row.items
            : [{ name: 'CNC სამუშაო', qty: 0, rowTotal: row.totalCost }]
        )
          .slice(0, 30)
          .map((it) => {
            const cleanName = clampStr(it.name, 200) || 'CNC სამუშაო';
            const cleanQty = clampNum(it.qty, 0, 10000);
            if (typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice)) {
              const catMatch = catalogByName.get(cleanName.toLowerCase());
              return {
                name: cleanName,
                qty: cleanQty,
                unitPrice: clampNum(it.unitPrice, 0, 1000000),
                isCustom:
                  typeof it.isCustom === 'boolean' ? it.isCustom : !catMatch,
              };
            }
            const catMatch = catalogByName.get(cleanName.toLowerCase());
            if (catMatch) {
              return {
                name: catMatch.name,
                qty: cleanQty,
                unitPrice: clampNum(catMatch.price, 0, 1000000),
                isCustom: false,
              };
            }
            const inferredTotal =
              row.items.length === 1
                ? Math.max(0, row.totalCost - row.cncCost)
                : Math.max(0, it.rowTotal);
            const unitPrice =
              cleanQty > 0
                ? clampNum(Number((inferredTotal / cleanQty).toFixed(2)), 0, 1000000)
                : 0;
            return {
              name: cleanName,
              qty: cleanQty,
              unitPrice,
              isCustom: true,
            };
          });

        const cleanCnc = clampNum(row.cncCost, 0, 10000000);
        const cleanTotal = clampNum(row.totalCost, 0, 100000000);
        const expectedSum = Number(
          (safeItems.reduce((s, i) => s + i.qty * i.unitPrice, 0) + cleanCnc).toFixed(2)
        );
        const manualTotal =
          typeof row.manualTotal === 'boolean'
            ? row.manualTotal
            : Math.abs(expectedSum - cleanTotal) > 0.05;

        const createdDate = /^\d{4}-\d{2}-\d{2}$/.test(row.createdDate)
          ? row.createdDate
          : getTodayIso();

        const preferredNum =
          mode === 'replace' &&
          typeof row.orderNumber === 'number' &&
          Number.isFinite(row.orderNumber) &&
          row.orderNumber >= 1 &&
          !usedOrderNumbers.has(Math.round(row.orderNumber))
            ? Math.round(row.orderNumber)
            : null;
        const orderNum = preferredNum ?? nextNum;
        usedOrderNumbers.add(orderNum);
        nextNum = Math.max(nextNum, orderNum + 1);

        ops.push({
          kind: 'set',
          id: generateSafeId('ord_xls'),
          data: {
            workspaceId: WORKSPACE_ID,
            orderNumber: orderNum,
            year: safeYear,
            clientName: clampStr(row.clientName, 150) || 'დამკვეთი',
            phone: clampStr(row.phone, 60),
            email: clampStr(row.email, 150),
            items: safeItems,
            cncCost: cleanCnc,
            totalCost: cleanTotal,
            manualTotal,
            createdDate,
            confirmed: !!row.confirmed,
            confirmedDate:
              row.confirmed && /^\d{4}-\d{2}-\d{2}$/.test(row.confirmedDate)
                ? row.confirmedDate
                : '',
            completed: !!row.completed,
            completedDate:
              row.completed && /^\d{4}-\d{2}-\d{2}$/.test(row.completedDate)
                ? row.completedDate
                : '',
            needsInvoice: !!row.needsInvoice,
            taxId: clampStr(row.taxId || '', 40),
            note: clampStr(row.note, 1000),
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }

      const CHUNK_SIZE = 350;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const op of ops.slice(i, i + CHUNK_SIZE)) {
          if (op.kind === 'delete') {
            batch.delete(doc(db, 'orders', op.id));
          } else if (op.kind === 'update') {
            batch.update(doc(db, 'orders', op.id), op.data);
          } else {
            batch.set(doc(db, 'orders', op.id), op.data);
          }
        }
        await batch.commit();
      }

      const mergedYears = Array.from(
        new Set([...(settings.years || DEFAULT_YEARS), ...Array.from(targetYears)])
      )
        .filter((y) => /^\d{4}$/.test(y))
        .slice(0, 30);

      const finalNextSeq =
        mode === 'prepend'
          ? Math.max(nextNum, maxShiftedNum + 1)
          : Math.max(1, nextNum);

      await saveWorkspaceSettingsPatch({
        years: mergedYears,
        seeded: true,
        nextOrderSeq: finalNextSeq,
      });

      const summaryText =
        mode === 'replace'
          ? `Excel-დან იმპორტირებულია ${orderedRows.length} შეკვეთა (ჩანაცვლებით)`
          : mode === 'prepend'
            ? duplicateCount > 0
              ? `ბოლოში დაემატა ${orderedRows.length} ძველი შეკვეთა გადანომვრით (${duplicateCount} დუბლიკატი გამოტოვდა)`
              : `ბოლოში დაემატა ${orderedRows.length} ძველი შეკვეთა გადანომვრით (#1–#${orderedRows.length})`
            : duplicateCount > 0
              ? `Excel-დან დაემატა ${orderedRows.length} ახალი შეკვეთა (${duplicateCount} დუბლიკატი გამოტოვდა)`
              : `Excel-დან იმპორტირებულია ${orderedRows.length} შეკვეთა (დამატებით)`;

      await logActivity(summaryText, 0, 'orders');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'orders');
    } finally {
      setSeedingBusy(false);
    }
  };

  const handleRollbackImportedOrders = async (targetIds: string[]) => {
    if (!uid || !isRealAdmin || seedingBusy) return;
    const safeYear = /^\d{4}$/.test(currentYear) ? currentYear : String(new Date().getFullYear());
    setSeedingBusy(true);
    try {
      const targetIdSet = new Set(targetIds.filter((id) => typeof id === 'string' && id.trim().length > 0));
      const allYearOrders = await fetchAllOrdersForYear(safeYear);
      const toDelete = allYearOrders.filter((o) => !o.deletedAt && targetIdSet.has(o.id));
      const deletedIdSet = new Set(toDelete.map((o) => o.id));
      const remainingActive = allYearOrders
        .filter((o) => !o.deletedAt && !deletedIdSet.has(o.id))
        .sort((a, b) => {
          const na = Number.isFinite(Number(a.orderNumber)) ? Number(a.orderNumber) : Number.MAX_SAFE_INTEGER;
          const nb = Number.isFinite(Number(b.orderNumber)) ? Number(b.orderNumber) : Number.MAX_SAFE_INTEGER;
          if (na !== nb) return na - nb;
          const da = /^\d{4}-\d{2}-\d{2}$/.test(a.createdDate) ? a.createdDate : '9999-99-99';
          const dbDate = /^\d{4}-\d{2}-\d{2}$/.test(b.createdDate) ? b.createdDate : '9999-99-99';
          if (da !== dbDate) return da.localeCompare(dbDate);
          return a.id.localeCompare(b.id);
        });

      const CHUNK_SIZE = 350;
      for (let i = 0; i < toDelete.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const ord of toDelete.slice(i, i + CHUNK_SIZE)) {
          batch.delete(doc(db, 'orders', ord.id));
        }
        await batch.commit();
      }

      const renumberUpdates: Array<{ id: string; orderNumber: number }> = [];
      remainingActive.forEach((ord, idx) => {
        const nextOrderNumber = idx + 1;
        if (Number(ord.orderNumber) !== nextOrderNumber) {
          renumberUpdates.push({ id: ord.id, orderNumber: nextOrderNumber });
        }
      });

      for (let i = 0; i < renumberUpdates.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const upd of renumberUpdates.slice(i, i + CHUNK_SIZE)) {
          batch.update(doc(db, 'orders', upd.id), {
            orderNumber: clampNum(upd.orderNumber, 1, 10000000),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      const nextSeq = remainingActive.length + 1;
      await saveWorkspaceSettingsPatch({ nextOrderSeq: Math.max(1, nextSeq) });

      const msg =
        toDelete.length > 0
          ? `წაიშალა ${toDelete.length} შეკვეთა · დარჩენილი ${remainingActive.length} გადაინომრა (#1–#${remainingActive.length})`
          : `ნომრები გასწორდა (#1–#${remainingActive.length})`;
      await logActivity(msg, 0, 'orders');
      showToast(msg, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'orders');
    } finally {
      setSeedingBusy(false);
    }
  };
  const handleImportFromLocalStorage = async () => {
    if (!uid || !isRealAdmin || seedingBusy) return;
    const raw = localStorage.getItem(LEGACY_LOCAL_KEY);
    if (!raw) return;

    setSeedingBusy(true);
    try {
      const parsed = JSON.parse(raw);
      let maxOrderNum = settings.nextOrderSeq || 1;
      const legacyOrdersByYear = parsed.ordersByYear || {};
      const ops: Array<{ id: string; data: Record<string, unknown> }> = [];

      for (const [yr, list] of Object.entries(legacyOrdersByYear)) {
        if (!/^\d{4}$/.test(yr) || !Array.isArray(list)) continue;
        for (const o of list) {
          const num = clampNum(Number(o.id), 1, 10000000);
          maxOrderNum = Math.max(maxOrderNum, num + 1);
          const safeItems =
            Array.isArray(o.items) && o.items.length > 0
              ? o.items.slice(0, 30).map((it: Record<string, unknown>) => ({
                  name: clampStr(String(it.name || 'ფილა'), 200) || 'ფილა',
                  qty: clampNum(Number(it.qty), 1, 10000),
                  unitPrice: clampNum(Number(it.unitPrice), 0, 1000000),
                  isCustom: !!it.isCustom,
                }))
              : [{ name: '18მმ გოლი', qty: 1, unitPrice: 0, isCustom: true }];

          ops.push({
            id: generateSafeId('imp_ord'),
            data: {
              workspaceId: WORKSPACE_ID,
              orderNumber: num,
              year: yr,
              clientName: clampStr(String(o.clientName || 'დამკვეთი'), 150) || 'დამკვეთი',
              phone: clampStr(String(o.phone || ''), 60),
              email: clampStr(String(o.email || ''), 150),
              items: safeItems,
              cncCost: clampNum(Number(o.cncCost), 0, 10000000),
              totalCost: clampNum(Number(o.totalCost), 0, 100000000),
              manualTotal: !!o.manualTotal,
              createdDate: /^\d{4}-\d{2}-\d{2}$/.test(String(o.createdDate || ''))
                ? String(o.createdDate)
                : getTodayIso(),
              confirmed: !!o.confirmed,
              confirmedDate: /^\d{4}-\d{2}-\d{2}$/.test(String(o.confirmedDate || ''))
                ? String(o.confirmedDate)
                : '',
              completed: !!o.completed,
              completedDate: /^\d{4}-\d{2}-\d{2}$/.test(String(o.completedDate || ''))
                ? String(o.completedDate)
                : '',
              note: clampStr(String(o.note || ''), 1000),
              createdBy: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        }
      }

      const CHUNK_SIZE = 400;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const chunk = ops.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const item of chunk) {
          batch.set(doc(db, 'orders', item.id), item.data);
        }
        await batch.commit();
      }

      const validYears = Array.isArray(parsed.years)
        ? parsed.years.filter((y: unknown) => typeof y === 'string' && /^\d{4}$/.test(y)).slice(0, 30)
        : settings.years;

      await saveWorkspaceSettingsPatch({
        years: validYears.length ? validYears : settings.years,
        rate1: clampNum(Number(parsed.rates?.rate1 ?? settings.rate1), 0, 100),
        rate2: clampNum(Number(parsed.rates?.rate2 ?? settings.rate2), 0, 100),
        seeded: true,
        nextOrderSeq: maxOrderNum,
      });

      try {
        localStorage.setItem(`${LEGACY_LOCAL_KEY}_IMPORTED`, raw);
        localStorage.removeItem(LEGACY_LOCAL_KEY);
      } catch {}
      setHasLegacyBackup(false);
      showToast(`ძველი ბაზიდან გადმოტანილია ${ops.length} შეკვეთა`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'legacy_import');
    } finally {
      setSeedingBusy(false);
    }
  };

  // =========================================================================
  // Render Gate: Loading / Auth / Email Verification / Access Pending / App
  // =========================================================================

  if (!authReady || (firebaseUser && firebaseUser.emailVerified && accessState === 'loading')) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="px-6 py-5 flex flex-col sm:flex-row items-center gap-3.5 border border-border">
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
            <span className="text-sm font-semibold text-foreground">
              მიმდინარეობს ბაზასთან დაკავშირება...
            </span>
          </div>
          {firebaseUser && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleSignOut()}
              className="h-8 px-3 text-xs text-muted-foreground"
            >
              გამოსვლა
            </Button>
          )}
        </Card>
      </div>
    );
  }

  if (firebaseUser && firebaseUser.emailVerified && accessState === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="max-w-md w-full p-6 text-center space-y-4 border border-border">
          <div
            className="w-12 h-12 rounded-xl border flex items-center justify-center mx-auto"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger)',
            }}
          >
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">ბაზასთან კავშირის შეცდომა</h2>
            <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
              {accessError || 'ბაზასთან დაკავშირება ვერ მოხერხდა.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            <Button
              type="button"
              onClick={async () => {
                try {
                  await firebaseUser.reload();
                  await firebaseUser.getIdToken(true);
                } catch {}
                setVerificationCheckCount((c) => c + 1);
              }}
              className="h-10 px-5 text-sm font-bold gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>ხელახლა ცდა</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleSignOut()}
              className="h-10 px-5 text-sm font-semibold"
            >
              გამოსვლა
            </Button>
          </div>
        </Card>
        <Toaster position="top-right" theme={isDarkTheme ? 'dark' : 'light'} />
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <>
        <AuthScreen />
        <Toaster position="top-right" theme={isDarkTheme ? 'dark' : 'light'} />
      </>
    );
  }

  // Email Verification Gate (for Email/Password accounts)
  if (!firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="max-w-md w-full p-6 sm:p-7 space-y-5 text-center border border-border">
          <div className="w-12 h-12 rounded-xl bg-secondary border border-border flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6 text-foreground" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">დაადასტურეთ ელ-ფოსტა</h2>
            <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
              უსაფრთხოების მიზნით გახსენით ელ-ფოსტა{' '}
              <strong className="text-foreground font-mono">{firebaseUser.email}</strong> და
              დააჭირეთ დამადასტურებელ ბმულს.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <Button
              type="button"
              disabled={checkingVerify}
              onClick={async () => {
                if (checkingVerify) return;
                setCheckingVerify(true);
                try {
                  await firebaseUser.reload();
                  if (auth.currentUser?.emailVerified) {
                    await auth.currentUser.getIdToken(true);
                    setVerificationCheckCount((c) => c + 1);
                  } else {
                    showToast('ელ-ფოსტა ჯერ არ არის დადასტურებული', 'warning');
                  }
                } catch {
                  showToast('შემოწმება ვერ მოხერხდა — სცადეთ თავიდან', 'warning');
                } finally {
                  setCheckingVerify(false);
                }
              }}
              className="w-full h-11 text-sm font-bold gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${checkingVerify ? 'animate-spin' : ''}`} />
              <span>{checkingVerify ? 'მოწმდება...' : 'დადასტურების შემოწმება'}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={resendingVerify}
              onClick={async () => {
                setResendingVerify(true);
                try {
                  await sendEmailVerification(firebaseUser);
                  showToast('დამადასტურებელი წერილი ხელახლა გაიგზავნა', 'success');
                } catch {
                  showToast('წერილი უკვე გაიგზავნა — სცადეთ ცოტა ხანში', 'warning');
                } finally {
                  setResendingVerify(false);
                }
              }}
              className="w-full h-11 text-sm font-semibold"
            >
              წერილის ხელახლა გაგზავნა
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void handleSignOut()}
              className="w-full h-10 text-sm"
            >
              გამოსვლა
            </Button>
          </div>
        </Card>
        <Toaster position="top-right" theme={isDarkTheme ? 'dark' : 'light'} />
      </div>
    );
  }

  // Access Pending Screen (Uninvited Account)
  if (accessState === 'pending' || !memberProfile) {
    const userEmail = firebaseUser.email || '';
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="max-w-md w-full p-6 sm:p-7 space-y-5 text-center border border-border">
          <div
            className="w-12 h-12 rounded-xl border flex items-center justify-center mx-auto"
            style={{
              backgroundColor: 'var(--status-warn-bg)',
              borderColor: 'var(--status-warn-border)',
              color: 'var(--status-warn)',
            }}
          >
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">წვდომა მოლოდინშია</h2>
            <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
              ბაზაზე წვდომა აქვთ მხოლოდ ადმინის მიერ დამატებულ თანამშრომლებს. გადაეცით თქვენი
              ელ-ფოსტა ადმინს:
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="font-mono text-sm text-foreground truncate">{userEmail}</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                void navigator.clipboard.writeText(userEmail);
                showToast('ელ-ფოსტა დაკოპირდა', 'success');
              }}
              title="კოპირება"
              className="h-9 w-9 shrink-0"
            >
              <Copy className="w-4 h-4" />
            </Button>
          </div>
          <div className="flex items-center justify-center gap-2.5">
            <Button
              type="button"
              onClick={() => window.location.reload()}
              className="h-11 px-5 text-sm font-bold"
            >
              ხელახლა შემოწმება
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleSignOut()}
              className="h-11 px-5 text-sm font-semibold"
            >
              გამოსვლა
            </Button>
          </div>
        </Card>
        <Toaster position="top-right" theme={isDarkTheme ? 'dark' : 'light'} />
      </div>
    );
  }

  // Strictly admin-only /cnc-test page
  if (isCncTestRoute && isCncTestAdmin) {
    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-[#F4F6F8] text-[#0F172A] text-sm font-medium">
            იტვირთება CNC ბლანკი...
          </div>
        }
      >
        <CncTestApp
          onBack={closeCncTest}
          catalogItems={cncCatalogItems}
          onSendToMainSite={handleSendCncDraftToMainSite}
        />
      </React.Suspense>
    );
  }

  // Main Application Shell
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground print:min-h-0 print:h-auto print:bg-white print:text-black">
      <Toaster
        position="top-right"
        offset={{ top: 68, right: 16 }}
        mobileOffset={{ top: 68, left: 12, right: 12 }}
        theme={isDarkTheme ? 'dark' : 'light'}
      />

      {/* Clean Single-Row Top Bar */}
      <header className="sticky top-0 z-40 bg-card border-b border-border print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Zone 1: Brand Logo */}
          <button
            type="button"
            onClick={() => {
              setCncTabActive(false);
              setActiveTab('orders');
              setOrderFilter('all');
            }}
            title="მთავარი გვერდი — ყველა შეკვეთა"
            className="text-base font-bold tracking-tight text-foreground whitespace-nowrap shrink-0 rounded-md px-1.5 py-1 -ml-1.5 cursor-pointer transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            GeoDecor CNC
          </button>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-1" aria-label="მთავარი მენიუ">
            {allowedTabs.map((tabKey) => {
              const isActive = !cncTabActive && activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    setCncTabActive(false);
                    setActiveTab(tabKey);
                  }}
                  className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'nav-tab-active'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                  }`}
                >
                  {TAB_META[tabKey].label}
                </button>
              );
            })}
            {isEffectiveAdmin && isCncTestAdmin && (
              <button
                type="button"
                onClick={() => setCncTabActive(true)}
                className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  cncTabActive
                    ? 'nav-tab-active'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                CNC ბლანკი
              </button>
            )}
          </nav>

          {/* Zone 3: Online Users + Year Selector + Notifications + Account Menu */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Online Staff Avatars */}
            {onlineMembers.length > 0 && (
              <div
                className="hidden sm:flex items-center -space-x-1.5 pr-0.5"
                aria-label="ონლაინ მომხმარებლები"
              >
                {onlineMembers.slice(0, 6).map((m) => {
                  const photoUrl = memberPhotos[m.uid] || m.photoURL || '';
                  const showPhoto = Boolean(photoUrl && !failedOnlinePhotos[photoUrl]);
                  const isSelf = m.uid === uid;
                  const roleLabel = ROLE_META[m.role]?.label || '';
                  return (
                    <div
                      key={m.uid}
                      className="relative group hover:z-20"
                      title={`${m.displayName}${isSelf ? ' (თქვენ)' : ''} — ${roleLabel}`}
                    >
                      {showPhoto ? (
                        <img
                          src={photoUrl}
                          alt={m.displayName}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedOnlinePhotos((prev) =>
                              prev[photoUrl] ? prev : { ...prev, [photoUrl]: true }
                            )
                          }
                          className="size-7 rounded-full object-cover ring-2 ring-card border border-border bg-secondary transition-transform duration-150 group-hover:scale-105"
                        />
                      ) : (
                        <div className="size-7 rounded-full ring-2 ring-card border border-border bg-secondary text-foreground text-[11px] font-semibold flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
                          {getNameInitial(m.displayName, m.avatar)}
                        </div>
                      )}
                      <span
                        className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card"
                        style={{ backgroundColor: 'var(--status-success)' }}
                        aria-hidden="true"
                      />
                      {/* Hover Name Tooltip */}
                      <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-1/2 -translate-x-1/2 top-full mt-2 px-2.5 py-1 rounded-md bg-popover text-popover-foreground border border-border shadow-lg whitespace-nowrap z-50 text-xs">
                        <div className="font-semibold leading-tight">
                          {m.displayName}
                          {isSelf ? ' (თქვენ)' : ''}
                        </div>
                        <div className="text-[10px] text-muted-foreground leading-tight mt-0.5">
                          {roleLabel} · ონლაინ
                        </div>
                      </div>
                    </div>
                  );
                })}
                {onlineMembers.length > 6 && (
                  <div
                    className="size-7 rounded-full ring-2 ring-card border border-border bg-muted text-muted-foreground text-[11px] font-semibold flex items-center justify-center tabular-nums"
                    title={`კიდევ ${onlineMembers.length - 6} ონლაინ`}
                  >
                    +{onlineMembers.length - 6}
                  </div>
                )}
              </div>
            )}

            {/* Year Switcher */}
            <div className="flex items-center rounded-md border border-border bg-background h-8 pl-2 pr-0.5 gap-1">
              <Calendar className="size-3.5 text-muted-foreground hidden sm:block" />
              <Select
                value={currentYear}
                onValueChange={(val) => {
                  if (!val) return;
                  setCurrentYear(val);
                  showToast(`გადართულია ${val} წელზე`, 'info');
                }}
              >
                <SelectTrigger className="h-7 border-0 bg-transparent shadow-none px-1 text-xs font-semibold tabular-nums focus-visible:ring-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {sortedYears.map((y) => (
                    <SelectItem key={y} value={y} className="text-xs tabular-nums">
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  const maxY = Math.max(...sortedYears.map(Number));
                  setNewYearInput(String(maxY + 1));
                  setAddYearModalOpen(true);
                }}
                title="ახალი წლის დამატება"
                className="size-6"
              >
                <Plus className="size-3.5" />
              </Button>
            </div>

            {/* Admin-only 90% Limit Warning Menu (hidden when all limits are below 90%) */}
            <LimitAlertsMenu
              isAdmin={isEffectiveAdmin}
              alerts={limitAlerts}
              busyKey={limitBusyKey}
              onDeleteOldestMonth={handleDeleteOldestMonth}
            />

            {/* Notifications Bell */}
            <div className="relative" data-notif-wrap>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => {
                  const willOpen = !notifDropdownOpen;
                  setNotifDropdownOpen(willOpen);
                  if (willOpen) {
                    const now = Date.now();
                    setLastNotifSeenMs(now);
                    try {
                      localStorage.setItem(LAST_NOTIF_SEEN_KEY, String(now));
                    } catch {}
                  }
                }}
                title="ცვლილებების ისტორია"
                className="size-8 relative"
              >
                <Bell className="size-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifCount}
                  </span>
                )}
              </Button>

              {notifDropdownOpen && (
                <Card className="absolute right-0 mt-1.5 w-72 sm:w-80 p-3 z-50 border border-border shadow-2xl">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                    <span className="font-bold text-xs text-foreground">ცვლილებების ისტორია</span>
                    <div className="flex items-center gap-2">
                      {browserNotifPermission === 'default' && (
                        <button
                          type="button"
                          onClick={() => void handleEnableBrowserNotifications()}
                          className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                        >
                          ბრაუზერის შეტყობინება
                        </button>
                      )}
                      {isRealAdmin && visibleNotifications.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleClearNotifications()}
                          className="text-[11px] font-semibold text-destructive hover:underline cursor-pointer"
                        >
                          გასუფთავება
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-border mt-0.5">
                    {visibleNotifications.length === 0 ? (
                      <div className="py-5 text-center text-xs text-muted-foreground">
                        შეტყობინებები არ არის
                      </div>
                    ) : (
                      visibleNotifications.map((n) => (
                        <div
                          key={n.id}
                          className="py-2 px-0.5 flex items-start justify-between gap-2"
                        >
                          <div className="text-[11px] min-w-0">
                            <div className="font-semibold text-foreground leading-snug">
                              {n.actorLabel}{' '}
                              <span className="font-mono text-[10px] text-muted-foreground font-normal ml-1 tabular-nums">
                                {n.timeText}
                              </span>
                            </div>
                            <div className="text-muted-foreground mt-0.5 leading-snug break-words">
                              {n.text}
                            </div>
                          </div>
                          {n.orderNumber > 0 && (
                            <button
                              type="button"
                              onClick={() => handleJumpToOrder(n.orderNumber)}
                              className="text-[11px] font-semibold text-primary hover:underline shrink-0 mt-0.5 cursor-pointer"
                            >
                              ნახვა
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </Card>
              )}
            </div>

            {/* Clean Account & Settings Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 px-2.5 gap-1.5 font-medium text-xs"
                  />
                }
              >
                {!previewRole && (memberProfile.photoURL || firebaseUser.photoURL) ? (
                  <img
                    src={memberProfile.photoURL || firebaseUser.photoURL || ''}
                    alt={memberProfile.displayName}
                    referrerPolicy="no-referrer"
                    className="size-5 rounded-full object-cover border border-border"
                  />
                ) : (
                  <span className="size-5 rounded bg-secondary border border-border flex items-center justify-center text-[11px] font-semibold">
                    {previewRole
                      ? ROLE_META[effectiveRole].avatar
                      : getNameInitial(memberProfile.displayName, ROLE_META[effectiveRole].avatar)}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[115px] xl:max-w-[140px] truncate">
                  {ROLE_META[effectiveRole].label}
                </span>
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56 p-1">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-2 py-1.5">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {memberProfile.displayName}
                    </div>
                    <div className="text-[11px] text-muted-foreground font-normal truncate">
                      {ROLE_META[memberProfile.role].label}
                      {previewRole ? ` · ხედვა: ${ROLE_META[previewRole].label}` : ''}
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    onClick={() => {
                      setProfileNameInput(memberProfile.displayName);
                      setProfileNameModalOpen(true);
                    }}
                    className="h-8 px-2 text-xs font-medium gap-2 cursor-pointer"
                  >
                    <Pencil className="size-3.5" />
                    <span>სახელის შეცვლა</span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>

                {isRealAdmin && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        onClick={() => setTeamModalOpen(true)}
                        className="h-8 px-2 text-xs font-medium gap-2 cursor-pointer"
                      >
                        <Users className="size-3.5" />
                        <span>გუნდი და როლები</span>
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </>
                )}

                {/* Theme Picker available to ALL roles (Admin, Operator, Accountant) */}
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-2 py-1 text-[11px] text-muted-foreground flex items-center gap-1.5">
                    <Palette className="size-3" />
                    <span>დიზაინის თემა</span>
                  </DropdownMenuLabel>
                  {THEME_OPTIONS.map((opt) => (
                    <DropdownMenuItem
                      key={opt.key}
                      onClick={() => handleThemeChange(opt.key)}
                      className="h-8 px-2 text-xs justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <span className={`size-3 rounded-full border ${opt.dotClass}`} />
                        <span>{opt.label}</span>
                      </span>
                      {activeTheme === opt.key && <Check className="size-3.5 text-primary" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>

                {isRealAdmin && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="px-2 py-1 text-[11px] text-muted-foreground flex items-center gap-1.5">
                        <Eye className="size-3" />
                        <span>როლის ხედვის შემოწმება</span>
                      </DropdownMenuLabel>
                      {(['admin', 'operator', 'accountant'] as RoleId[]).map((r) => (
                        <DropdownMenuItem
                          key={r}
                          onClick={() => {
                            setPreviewRole(r === 'admin' ? null : r);
                            showToast(`ხედვის რეჟიმი: ${ROLE_META[r].label}`, 'info');
                          }}
                          className="h-8 px-2 text-xs justify-between cursor-pointer"
                        >
                          <span>{ROLE_META[r].label}</span>
                          {effectiveRole === r && <Check className="size-3.5 text-primary" />}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </>
                )}

                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onClick={() => setTrashModalOpen(true)}
                    className="h-8 px-2 text-xs justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Trash2 className="size-3.5 text-muted-foreground" />
                      <span>ნაგავი</span>
                    </span>
                    {trashedOrders.length > 0 && (
                      <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                        {trashedOrders.length}
                      </span>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      const next = !soundEnabled;
                      setSoundEnabled(next);
                      try {
                        localStorage.setItem(SOUND_PREF_KEY, String(next));
                      } catch {}
                      showToast(
                        next ? 'ხმოვანი სიგნალი ჩართულია' : 'ხმოვანი სიგნალი გამორთულია',
                        'info'
                      );
                    }}
                    className="h-8 px-2 text-xs gap-2 cursor-pointer"
                  >
                    {soundEnabled ? (
                      <Volume2 className="size-3.5" style={{ color: 'var(--status-success)' }} />
                    ) : (
                      <VolumeX className="size-3.5 text-muted-foreground" />
                    )}
                    <span>{soundEnabled ? 'ხმა: ჩართულია' : 'ხმა: გამორთულია'}</span>
                  </DropdownMenuItem>
                  <PWAInstallMenuItem />
                  <DropdownMenuItem
                    onClick={() => void handleSignOut()}
                    variant="destructive"
                    className="h-8 px-2 text-xs font-medium gap-2 cursor-pointer"
                  >
                    <LogOut className="size-3.5" />
                    <span>სისტემიდან გამოსვლა</span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Mobile Nav (only on small screens) */}
        <nav className="flex md:hidden items-center gap-1.5 px-4 pb-2.5 overflow-x-auto">
          {allowedTabs.map((tabKey) => {
            const isActive = !cncTabActive && activeTab === tabKey;
            return (
              <button
                key={tabKey}
                type="button"
                onClick={() => {
                  setCncTabActive(false);
                  setActiveTab(tabKey);
                }}
                className={`h-9 px-3.5 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary text-secondary-foreground'
                }`}
              >
                {TAB_META[tabKey].label}
              </button>
            );
          })}
          {isEffectiveAdmin && isCncTestAdmin && (
            <button
              type="button"
              onClick={() => setCncTabActive(true)}
              className={`h-9 px-3.5 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 ${
                cncTabActive
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary text-secondary-foreground'
              }`}
            >
              CNC ბლანკი
            </button>
          )}
        </nav>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 pb-24 print:max-w-none print:p-0 print:m-0">
        {cncTabActive && isEffectiveAdmin && isCncTestAdmin ? (
          <React.Suspense
            fallback={
              <div className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
                იტვირთება CNC ბლანკი...
              </div>
            }
          >
            <CncTestApp
              embedded
              catalogItems={cncCatalogItems}
              onSendToMainSite={handleSendCncDraftToMainSite}
            />
          </React.Suspense>
        ) : (
          <>
            {activeTab === 'orders' && (
              <OrdersTab
                currentYear={currentYear}
                orders={visibleOrdersTabList}
                allActiveOrders={activeOrders}
                filter={orderFilter}
                onFilterChange={setOrderFilter}
                isAdmin={isEffectiveAdmin}
                hasLocalStorageBackup={hasLegacyBackup}
                highlightedOrderNumber={highlightedOrderNumber}
                onOpenNewOrder={() => {
                  setEditingOrder(null);
                  setOrderModalOpen(true);
                }}
                onEditOrder={(order) => {
                  setEditingOrder(order);
                  setOrderModalOpen(true);
                }}
                onActivateDraft={
                  isEffectiveAdmin
                    ? (order) => void handleActivateDraftOrder(order)
                    : undefined
                }
                onQuickToggleStatus={(order, field) => void handleQuickToggleOrderStatus(order, field)}
                onDeleteOrder={(order) => void handleDeleteOrder(order)}
                onBulkDeleteOrders={(list) => void handleBulkDeleteOrders(list)}
                onRestoreFromSpam={(order) => void handleRestoreOrderFromSpam(order)}
                onClearSpam={(spamList) => void handleClearSpamOrders(spamList)}
                onImportLocalStorage={() => void handleImportFromLocalStorage()}
                onImportExcelOrders={handleImportExcelOrders}
                onRollbackImportedOrders={handleRollbackImportedOrders}
                onToast={showToast}
                seedingBusy={seedingBusy}
                hasMoreOrders={orders.length >= ordersPageLimit && ordersPageLimit < WORKSPACE_LIMITS.orders}
                ordersPageLimit={ordersPageLimit}
                onLoadMoreOrders={() =>
                  setOrdersPageLimit((prev) => Math.min(WORKSPACE_LIMITS.orders, prev + ORDERS_PAGE_SIZE))
                }
              />
            )}

            {activeTab === 'catalog' && allowedTabs.includes('catalog') && (
              <CatalogTab
                catalog={catalog}
                canEdit={isEffectiveAdmin || effectiveRole === 'accountant'}
                onSaveItem={handleSaveCatalogItem}
                onDeleteItem={handleDeleteCatalogItem}
                onSeedCatalog={handleSeedCatalogOnly}
                seedingBusy={seedingBusy}
              />
            )}

            {activeTab === 'summary' && allowedTabs.includes('summary') && (
              <SummaryTab
                currentYear={currentYear}
                canEdit={isEffectiveAdmin}
                orders={summaryOrders}
                yearArchive={yearArchive}
                activeOrderCountInYear={currentYearOrders.length}
                hasMoreOrdersInYear={orders.length >= ordersPageLimit}
                rateSlots={getSummaryRateSlots(settings)}
                archiving={archivingYear}
                checkingCrossYear={checkingCrossYear}
                crossYearChecked={crossYearCheckedYear === currentYear}
                onUpdateRateSettings={handleUpdateRateSettings}
                onExportYearExcel={handleExportYearExcel}
                onArchiveYear={handleArchiveYear}
                onCheckCrossYear={handleCheckCrossYearSummary}
              />
            )}

            {activeTab === 'inventory' && allowedTabs.includes('inventory') && (
              <InventoryTab
                inventory={inventory}
                requisitions={requisitions}
                onAdjustQty={handleAdjustInventoryQty}
                onAddTool={handleAddTool}
                onUpdateTool={handleUpdateTool}
                onDeleteTool={handleDeleteTool}
                onAddRequisition={handleAddRequisition}
                onUpdateRequisitionQty={handleUpdateRequisitionQty}
                onDeleteRequisition={handleDeleteRequisition}
                onClearRequisitions={handleClearRequisitions}
                onImportExcelInventory={handleImportInventoryRows}
                onToast={showToast}
                seedingBusy={seedingBusy}
              />
            )}
          </>
        )}
      </main>

      {/* Order Create / Edit Dialog */}
      <OrderModal
        open={orderModalOpen}
        editingOrder={editingOrder}
        currentYear={currentYear}
        availableYears={settings.years?.length ? settings.years : DEFAULT_YEARS}
        canChangeYear={isEffectiveAdmin}
        catalog={catalog}
        allOrders={activeOrders}
        onClose={() => setOrderModalOpen(false)}
        onSave={handleSaveOrder}
        onActivateDraft={isEffectiveAdmin ? handleActivateDraftOrder : undefined}
      />

      {/* Add Year Dialog */}
      <Dialog open={addYearModalOpen} onOpenChange={setAddYearModalOpen}>
        <DialogContent className="sm:max-w-xs p-0 gap-0">
          <DialogHeader className="px-5 pt-5 pb-3.5 border-b border-border">
            <DialogTitle className="text-base font-semibold">ახალი წლის დამატება</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              მიუთითეთ წელი (მაგ: 2029, 2030).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddYear}>
            <div className="px-5 py-4 space-y-1.5">
              <Label htmlFor="new-year-input" className="text-xs font-medium text-muted-foreground">
                წელი
              </Label>
              <Input
                id="new-year-input"
                type="number"
                min={2020}
                max={2099}
                required
                value={newYearInput}
                onChange={(e) => setNewYearInput(e.target.value)}
                className="h-9 text-sm font-semibold tabular-nums"
              />
            </div>
            <DialogFooter className="mx-0 mb-0 px-5 py-3 border-t border-border bg-muted">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddYearModalOpen(false)}
                className="h-9 px-3.5 text-sm"
              >
                გაუქმება
              </Button>
              <Button type="submit" className="h-9 px-4 text-sm font-medium">
                დამატება
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Self-service Profile Name Dialog (all roles) */}
      <Dialog
        open={profileNameModalOpen}
        onOpenChange={(next) => {
          if (!savingProfileName) setProfileNameModalOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-xs p-0 gap-0">
          <DialogHeader className="px-5 pt-5 pb-3.5 border-b border-border">
            <DialogTitle className="text-base font-semibold">სახელი და გვარი</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              განაახლეთ თქვენი სახელი და გვარი, რომელიც ჩატსა და აქტივობაში ჩანს.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveOwnDisplayName}>
            <div className="px-5 py-4 space-y-1.5">
              <Label
                htmlFor="own-display-name-input"
                className="text-xs font-medium text-muted-foreground"
              >
                სახელი და გვარი
              </Label>
              <Input
                id="own-display-name-input"
                type="text"
                required
                maxLength={100}
                value={profileNameInput}
                onChange={(e) => setProfileNameInput(e.target.value)}
                placeholder="მაგ: გიორგი ბერიძე"
                className="h-9 text-sm"
              />
            </div>
            <DialogFooter className="mx-0 mb-0 px-5 py-3 border-t border-border bg-muted">
              <Button
                type="button"
                variant="outline"
                disabled={savingProfileName}
                onClick={() => setProfileNameModalOpen(false)}
                className="h-9 px-3.5 text-sm"
              >
                გაუქმება
              </Button>
              <Button
                type="submit"
                disabled={savingProfileName}
                className="h-9 px-4 text-sm font-medium"
              >
                {savingProfileName ? 'ინახება...' : 'შენახვა'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Admin Team Management Dialog */}
      <TeamModal
        open={teamModalOpen}
        currentUid={uid || ''}
        members={membersList}
        memberEmails={memberEmailsMap}
        invites={invitesList}
        onClose={() => setTeamModalOpen(false)}
        onCreateInvite={handleCreateInvite}
        onDeleteInvite={handleDeleteInvite}
        onUpdateInviteName={handleUpdateInviteName}
        onUpdateMemberName={handleUpdateMemberName}
        onUpdateMemberRole={handleUpdateMemberRole}
        onRemoveMember={handleRemoveMember}
      />

      {/* Trash Modal (30-day deleted orders; deleter identity visible only to Admin) */}
      <TrashModal
        open={trashModalOpen}
        isAdmin={isEffectiveAdmin}
        trashedOrders={trashedOrders}
        trashAuditMap={isEffectiveAdmin ? trashAuditMap : {}}
        onClose={() => setTrashModalOpen(false)}
        onRestoreOrder={handleRestoreOrderFromTrash}
        onPermanentDeleteOrder={handlePermanentDeleteOrder}
        onEmptyTrash={handleEmptyTrash}
      />

      {/* Floating Internal Team Chat */}
      <ChatWidget
        messages={visibleChatMessages}
        currentUid={uid || ''}
        isAdmin={isEffectiveAdmin}
        orders={currentYearOrders}
        allOrders={activeOrders}
        memberPhotos={memberPhotos}
        unreadCount={unreadChatCount}
        isOpen={chatOpen}
        onToggle={() => {
          const willOpen = !chatOpen;
          setChatOpen(willOpen);
          if (willOpen) {
            const now = Date.now();
            setLastChatSeenMs(now);
            try {
              localStorage.setItem(LAST_CHAT_SEEN_KEY, String(now));
            } catch {}
          }
        }}
        onSendMessage={handleSendChat}
        onDeleteForMe={handleDeleteChatForMe}
        onDeleteForEveryone={handleDeleteChatForEveryone}
        onClearForMe={handleClearChatForMe}
        onClearForEveryone={handleClearChatForEveryone}
        onJumpToOrder={handleJumpToOrder}
      />
      <OfflineBanner />
    </div>
  );
}
