import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  LayoutGrid,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Palette,
  Pencil,
  Phone,
  Plus,
  Power,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  Language,
  MenuData,
  MenuOrder,
  MenuStatus,
  OrderStatus,
  SelectiveColorPartKey,
  TemplateColors,
  TemplateSettings,
  TrashedMenuItem,
  resolveMenuStatus,
} from '../types/menu';
import { getCopy } from '../utils/i18n';
import { MENU_THEMES } from '../utils/themes';
import {
  COLOR_PALETTES_LIBRARY,
  ColorPalettePreset,
  buildDefaultTemplateSettings,
} from '../utils/themeLibrary';
import { SELECTIVE_COLOR_PARTS } from '../utils/colorUtils';
import {
  checkMenuLinkHealth,
  getTrashDaysRemaining,
} from '../utils/shortLink';
import {
  AdminAuthStatus,
  apiFetchOrders,
  apiGetAdminStatus,
  apiUpdateAdminAccount,
  apiUpdateOrderStatus,
} from '../utils/apiClient';
import {
  buildEgyptWhatsAppUrlFromMobile,
  buildSocialWhatsAppUrl,
  buildTelHref,
  formatOrderAmount,
} from '../utils/phone';
import { LanguageSwitch } from './LanguageSwitch';
import { CustomerMenuView } from './CustomerMenuView';
import { SelectivePartColorsEditor } from './SelectivePartColorsEditor';
import { AdminBranchesZonesPanel } from './AdminBranchesZonesPanel';
import { AdminDiscountCodesPanel } from './AdminDiscountCodesPanel';

interface ClientDashboardProps {
  clients: MenuData[];
  trashedMenus: TrashedMenuItem[];
  deleteSuccessMsg: string | null;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onOpenEditor: (clientId: string) => void;
  onCreateNewMenu: () => void;
  onDuplicateClient: (clientId: string) => void;
  onChangeClientMenuStatus: (
    clientId: string,
    nextStatus: MenuStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteClients: (clientIds: string[]) => void;
  onRestoreFromTrash: (clientId: string) => void;
  onPermanentDelete: (clientId: string) => void;
  onFixClientLink: (clientId: string) => {
    shortUrl: string;
    testUrl: string;
    repaired: boolean;
  };
  onOpenClientQr: (client: MenuData) => void;
  onApplyPaletteToClient: (
    clientKey: string,
    palette: ColorPalettePreset
  ) => Promise<void> | void;
  onApplyCustomColorsToClient?: (
    clientKey: string,
    colors: TemplateColors
  ) => Promise<void> | void;
  onUpdateOwnerPassword: (
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onLockOwner: () => void;
}

type DashboardTab =
  | 'clients'
  | 'branches'
  | 'zones'
  | 'discounts'
  | 'orders'
  | 'themes';

const ORDER_STATUS_META: Record<
  OrderStatus,
  { labelAr: string; labelEn: string; badgeClass: string }
> = {
  new: {
    labelAr: 'جديد',
    labelEn: 'New',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  confirmed: {
    labelAr: 'مؤكد',
    labelEn: 'Confirmed',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  preparing: {
    labelAr: 'جاري التحضير',
    labelEn: 'Preparing',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  delivered: {
    labelAr: 'تم التوصيل',
    labelEn: 'Delivered',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  cancelled: {
    labelAr: 'ملغي',
    labelEn: 'Cancelled',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
};

export function ClientDashboard({
  clients,
  trashedMenus,
  deleteSuccessMsg,
  lang,
  onChangeLang,
  onOpenEditor,
  onCreateNewMenu,
  onDuplicateClient,
  onChangeClientMenuStatus,
  onDeleteClients,
  onRestoreFromTrash,
  onPermanentDelete,
  onFixClientLink,
  onOpenClientQr,
  onApplyPaletteToClient,
  onApplyCustomColorsToClient,
  onUpdateOwnerPassword,
  onLockOwner,
}: ClientDashboardProps) {
  const copy = getCopy(lang);
  const isRtl = lang === 'ar';

  const [activeTab, setActiveTab] = useState<DashboardTab>('clients');
  const [showTrashView, setShowTrashView] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);

  const [themesViewMode, setThemesViewMode] = useState<'selective' | 'palettes'>(
    'selective'
  );
  const [selectedPalette, setSelectedPalette] = useState<ColorPalettePreset>(
    COLOR_PALETTES_LIBRARY[0]
  );
  const [paletteCategory, setPaletteCategory] = useState<string>('all');
  const [paletteTargetClientKey, setPaletteTargetClientKey] = useState<string>(
    clients[0]?.id || clients[0]?.shortCode || ''
  );
  const [paletteAppliedNotice, setPaletteAppliedNotice] = useState(false);
  const [activeSelectivePart, setActiveSelectivePart] =
    useState<SelectiveColorPartKey | null>('heroOverlay');
  const [selectiveDraftColors, setSelectiveDraftColors] = useState<TemplateColors>(() => {
    const target = clients[0];
    if (!target) {
      return buildDefaultTemplateSettings('custom', 'black-gold').colors;
    }
    return (
      target.templateSettings?.colors ||
      buildDefaultTemplateSettings(target.templateId || 'custom', target.theme).colors
    );
  });
  const [selectiveSaving, setSelectiveSaving] = useState(false);
  const [selectiveSavedNotice, setSelectiveSavedNotice] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [fixingNoticeId, setFixingNoticeId] = useState<string | null>(null);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [currentAdminPw, setCurrentAdminPw] = useState('');
  const [newOwnerPw, setNewOwnerPw] = useState('');
  const [confirmNewOwnerPw, setConfirmNewOwnerPw] = useState('');
  const [accountSaving, setAccountSaving] = useState(false);
  const [pwSaved, setPwSaved] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const [adminStatus, setAdminStatus] = useState<AdminAuthStatus | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [statusToastMsg, setStatusToastMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [orders, setOrders] = useState<MenuOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [printingOrder, setPrintingOrder] = useState<MenuOrder | null>(null);

  const loadOrdersList = async () => {
    setOrdersLoading(true);
    try {
      const list = await apiFetchOrders();
      setOrders(list);
    } finally {
      setOrdersLoading(false);
    }
  };

  const handleRowMenuStatusChange = async (
    clientKey: string,
    nextStatus: MenuStatus
  ) => {
    setStatusUpdatingId(clientKey);
    try {
      const res = await onChangeClientMenuStatus(clientKey, nextStatus);
      if (res.ok) {
        setStatusToastMsg({
          type: 'success',
          text: 'تم تحديث حالة المنيو بنجاح',
        });
        window.setTimeout(() => setStatusToastMsg(null), 3200);
      } else {
        setStatusToastMsg({
          type: 'error',
          text: res.error || 'تعذر تحديث حالة المنيو',
        });
      }
    } finally {
      setStatusUpdatingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    apiGetAdminStatus()
      .then((st) => {
        if (active) setAdminStatus(st);
      })
      .catch(() => {
        // Ignore
      });
    apiFetchOrders()
      .then((list) => {
        if (active) setOrders(list);
      })
      .catch(() => {
        // Ignore
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-refresh orders list every 20s while viewing the Orders tab so new orders appear automatically
  useEffect(() => {
    if (activeTab !== 'orders') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        apiFetchOrders()
          .then((list) => setOrders(list))
          .catch(() => {
            // Keep existing list on transient poll failure
          });
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  const kpiStats = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const ordersToday = orders.filter((o) =>
      (o.createdAt || '').startsWith(todayPrefix)
    ).length;
    const totalRevenue = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    const totalMenus = clients.length;
    const totalItems = clients.reduce(
      (sum, m) =>
        sum +
        (m.categories || []).reduce(
          (catSum, c) => catSum + (c.items?.length || 0),
          0
        ),
      0
    );
    const newOrdersCount = orders.filter((o) => o.status === 'new').length;
    return {
      ordersToday,
      totalRevenue,
      totalMenus,
      totalItems,
      newOrdersCount,
    };
  }, [orders, clients]);

  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        (o.secondaryPhone || '').toLowerCase().includes(q) ||
        (o.whatsappNumber || '').toLowerCase().includes(q) ||
        (o.landline || '').toLowerCase().includes(q) ||
        (o.discountCode || '').toLowerCase().includes(q) ||
        o.restaurantName.toLowerCase().includes(q)
      );
    });
  }, [orders, orderStatusFilter, orderSearchQuery]);

  const handleOrderStatusChange = async (
    orderId: string,
    nextStatus: OrderStatus
  ) => {
    setUpdatingOrderId(orderId);
    try {
      const ok = await apiUpdateOrderStatus(orderId, nextStatus);
      if (ok) {
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
        );
      }
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const resolvedTargetClient =
    clients.find((c) => (c.id || c.shortCode) === paletteTargetClientKey) ||
    clients[0] ||
    null;

  useEffect(() => {
    if (!resolvedTargetClient) return;
    const targetKey = resolvedTargetClient.id || resolvedTargetClient.shortCode || '';
    if (targetKey && targetKey !== paletteTargetClientKey) {
      setPaletteTargetClientKey(targetKey);
    }
    const baseColors =
      resolvedTargetClient.templateSettings?.colors ||
      buildDefaultTemplateSettings(
        resolvedTargetClient.templateId || 'custom',
        resolvedTargetClient.theme
      ).colors;
    setSelectiveDraftColors(baseColors);
  }, [resolvedTargetClient, paletteTargetClientKey]);

  const filteredClients = clients.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.restaurantNameAr.toLowerCase().includes(q) ||
      c.restaurantNameEn.toLowerCase().includes(q) ||
      (c.shortCode || '').toLowerCase().includes(q)
    );
  });

  const allFilteredKeys = filteredClients.map((c) => c.id || c.shortCode || '');
  const isAllSelected =
    allFilteredKeys.length > 0 &&
    allFilteredKeys.every((key) => selectedIds.includes(key));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allFilteredKeys);
    }
  };

  const toggleSelectOne = (key: string) => {
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]
    );
  };

  const handleCopyVerifiedShort = async (client: MenuData) => {
    const clientKey = client.id || client.shortCode || '';
    const result = onFixClientLink(clientKey);
    if (result.repaired) {
      setFixingNoticeId(clientKey);
      setTimeout(() => setFixingNoticeId(null), 3000);
    }
    try {
      await navigator.clipboard.writeText(result.shortUrl);
      setCopiedId(clientKey);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore
    }
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteIds || pendingDeleteIds.length === 0) return;
    onDeleteClients(pendingDeleteIds);
    setSelectedIds((prev) => prev.filter((id) => !pendingDeleteIds.includes(id)));
    setPendingDeleteIds(null);
  };

  const handleSaveAdminAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSaved(false);

    const currentPw = currentAdminPw.trim();
    const nextEmail = newAdminEmail.trim().toLowerCase();
    const nextPw = newOwnerPw.trim();
    const confirmPw = confirmNewOwnerPw.trim();
    const currentEmail = (adminStatus?.owner?.email || '').trim().toLowerCase();

    if (!currentPw) {
      setPwError(
        isRtl ? 'اكتب الباسورد الحالي للتأكيد' : 'Enter your current password to confirm'
      );
      return;
    }

    const emailChanged = Boolean(nextEmail) && nextEmail !== currentEmail;
    if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      setPwError(isRtl ? 'الإيميل الجديد غير صالح' : 'Invalid new email address');
      return;
    }

    if (nextPw) {
      if (nextPw.length < 6) {
        setPwError(
          isRtl
            ? 'الباسورد الجديد لازم يكون 6 أحرف على الأقل'
            : copy.ownerPasswordMinLength
        );
        return;
      }
      if (confirmPw !== nextPw) {
        setPwError(
          isRtl
            ? 'تأكيد الباسورد الجديد مش مطابق'
            : 'New password confirmation does not match'
        );
        return;
      }
    }

    if (!emailChanged && !nextPw) {
      setPwError(
        isRtl
          ? 'اكتب إيميل جديد أو باسورد جديد للتعديل'
          : 'Enter a new email or new password to update'
      );
      return;
    }

    setAccountSaving(true);
    try {
      const result = await apiUpdateAdminAccount({
        newEmail: emailChanged ? nextEmail : undefined,
        currentPassword: currentPw,
        newPassword: nextPw || undefined,
        confirmPassword: nextPw ? confirmPw : undefined,
      });
      if (!result.ok) {
        setPwError(
          result.error ||
            (isRtl ? 'فشل تحديث بيانات الحساب' : 'Failed to update admin account')
        );
        return;
      }
      setNewAdminEmail('');
      setCurrentAdminPw('');
      setNewOwnerPw('');
      setConfirmNewOwnerPw('');
      setPwSaved(true);
      // Force logout immediately so user logs in again with the new credentials stored in D1
      setTimeout(() => {
        onLockOwner();
      }, 650);
    } finally {
      setAccountSaving(false);
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`min-h-screen bg-slate-100 flex flex-col ${
        isRtl ? 'font-ar' : 'font-en'
      }`}
    >
      {/* Top 3-Zone Navigation Header */}
      <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
            {copy.appName}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-extrabold whitespace-nowrap">
            <UserCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>{isRtl ? 'أهلا بيك يا Admin' : 'Welcome, Admin'}</span>
          </span>
        </div>

        <nav className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'clients'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {copy.navClients}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('orders');
              void loadOrdersList();
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'orders'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{isRtl ? 'الطلبات' : 'Orders'}</span>
            {kpiStats.newOrdersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-extrabold tabular-nums">
                {kpiStats.newOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('branches')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'branches'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 text-slate-700 shrink-0" />
            <span>{isRtl ? 'الفروع' : 'Branches'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('zones')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'zones'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Navigation className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>{isRtl ? 'مناطق التوصيل' : 'Delivery Zones'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('discounts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'discounts'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Tag className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{isRtl ? 'أكواد الخصم' : 'Discount Codes'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('themes')}
            className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'themes'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {copy.navThemeLibrary}
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <LanguageSwitch lang={lang} onChange={onChangeLang} />
          <button
            type="button"
            onClick={onLockOwner}
            title={isRtl ? 'تسجيل الخروج' : 'Logout'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-slate-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {isRtl ? 'تسجيل الخروج' : 'Logout'}
            </span>
          </button>
        </div>
      </header>

      <div className="no-print flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {/* 4 Summary KPI Cards on Clients & Orders Tabs */}
        {(activeTab === 'clients' || activeTab === 'orders') && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-500 truncate">
                  {isRtl ? 'طلبات اليوم' : "Today's Orders"}
                </p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {kpiStats.ordersToday}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Banknote className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-500 truncate">
                  {isRtl ? 'إجمالي الإيرادات' : 'Total Revenue'}
                </p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {kpiStats.totalRevenue.toLocaleString()} {isRtl ? 'ج.م' : 'EGP'}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <LayoutGrid className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-500 truncate">
                  {isRtl ? 'عدد المنيوهات' : 'Total Menus'}
                </p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {kpiStats.totalMenus}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-500 truncate">
                  {isRtl ? 'إجمالي الأصناف' : 'Total Items'}
                </p>
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {kpiStats.totalItems}
                </p>
              </div>
            </div>
          </div>
        )}
        {/* TAB 1: MULTI-CLIENT DASHBOARD + TRASH */}
        {activeTab === 'clients' && (
          <div className="space-y-6">

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {copy.dashboardTitle}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {copy.dashboardSubtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowTrashView((v) => !v)}
                  className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    showTrashView
                      ? 'bg-red-600 border-red-600 text-white'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>
                    {copy.trashTabLabel} ({trashedMenus.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onCreateNewMenu}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{copy.createNewClientBtn}</span>
                </button>
              </div>
            </div>

            {deleteSuccessMsg && (
              <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-extrabold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{deleteSuccessMsg}</span>
              </div>
            )}

            {statusToastMsg && (
              <div
                className={`px-4 py-3 rounded-xl border text-sm font-extrabold flex items-center gap-2 ${
                  statusToastMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {statusToastMsg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span>{statusToastMsg.text}</span>
              </div>
            )}

            {showTrashView ? (
              /* 7-DAY TRASH PANEL */
              <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <Trash2 className="w-4 h-4 text-red-600" />
                    <span>{copy.trashTabLabel}</span>
                  </h2>
                </div>

                {trashedMenus.length === 0 ? (
                  <div className="p-10 text-center text-sm font-semibold text-slate-500">
                    {copy.trashEmptyMsg}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {trashedMenus.map((entry) => {
                      const m = entry.menu;
                      const key = m.id || m.shortCode || '';
                      const daysLeft = getTrashDaysRemaining(entry.deletedAt);
                      return (
                        <div
                          key={key}
                          className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70"
                        >
                          <div className="min-w-0">
                            <p className="font-extrabold text-slate-900 text-sm">
                              {isRtl ? m.restaurantNameAr : m.restaurantNameEn}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                              /#/m/{m.shortCode} · {daysLeft} {copy.daysLeftSuffix}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onRestoreFromTrash(key)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                              <span>{copy.restoreBtn}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onPermanentDelete(key)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{copy.deleteForeverBtn}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Search + Select All + Bulk Delete Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[240px] max-w-md">
                    <Search
                      className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 ${
                        isRtl ? 'right-3.5' : 'left-3.5'
                      }`}
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={copy.searchPlaceholder}
                      className={`w-full h-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 ${
                        isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'
                      }`}
                    />
                  </div>

                  <div className="flex items-center gap-2.5">
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={toggleSelectAll}
                        className="w-4 h-4 accent-slate-900 rounded cursor-pointer"
                      />
                      <span>{copy.selectAllLabel}</span>
                    </label>

                    {selectedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteIds(selectedIds)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {copy.deleteSelectedBtn} ({selectedIds.length})
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Clients Table */}
                <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-start border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                          <th className="py-3.5 px-3 w-10 text-center">
                            <input
                              type="checkbox"
                              checked={isAllSelected}
                              onChange={toggleSelectAll}
                              aria-label={copy.selectAllLabel}
                              className="w-4 h-4 accent-slate-900 cursor-pointer"
                            />
                          </th>
                          <th className="py-3.5 px-4 text-start">{copy.colRestaurant}</th>
                          <th className="py-3.5 px-4 text-start">{copy.colType}</th>
                          <th className="py-3.5 px-4 text-start">{copy.colLink}</th>
                          <th className="py-3.5 px-4 text-start">{copy.colDate}</th>
                          <th className="py-3.5 px-4 text-start">{copy.colStatus}</th>
                          <th className="py-3.5 px-4 text-end">{copy.colActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredClients.map((client) => {
                          const code = client.shortCode || 'menu';
                          const health = checkMenuLinkHealth(client, clients);
                          const clientMenuStatus = resolveMenuStatus(client);
                          const isActive = clientMenuStatus === 'active';
                          const clientKey = client.id || code;
                          const isChecked = selectedIds.includes(clientKey);
                          const catCount = client.categories?.length || 0;
                          const itemCount = (client.categories || []).reduce(
                            (sum, c) => sum + (c.items?.length || 0),
                            0
                          );

                          return (
                            <tr
                              key={clientKey}
                              className="hover:bg-slate-50/80 transition-colors"
                            >
                              <td className="py-3.5 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelectOne(clientKey)}
                                  className="w-4 h-4 accent-slate-900 cursor-pointer"
                                />
                              </td>

                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-3">
                                  {client.logo ? (
                                    <img
                                      src={client.logo}
                                      alt={client.restaurantNameEn}
                                      className="w-10 h-10 rounded-xl object-contain border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center shrink-0">
                                      {(isRtl
                                        ? client.restaurantNameAr || client.restaurantNameEn
                                        : client.restaurantNameEn || client.restaurantNameAr
                                      ).slice(0, 1)}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate max-w-[190px]">
                                      {isRtl
                                        ? client.restaurantNameAr || client.restaurantNameEn
                                        : client.restaurantNameEn || client.restaurantNameAr}
                                    </div>
                                    <div className="text-xs text-slate-500 tabular-nums">
                                      {client.phone}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                                {catCount} {isRtl ? 'أقسام' : 'cats'} · {itemCount}{' '}
                                {isRtl ? 'صنف' : 'items'}
                              </td>

                              {/* Link Health Check Column */}
                              <td className="py-3.5 px-4">
                                <div className="space-y-1">
                                  <div
                                    dir="ltr"
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800"
                                  >
                                    <span
                                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                        health.healthy ? 'bg-emerald-500' : 'bg-red-500'
                                      }`}
                                    />
                                    <span className="truncate max-w-[175px]">
                                      {health.shortUrl.replace(/^https?:\/\//, '')}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyVerifiedShort(client)}
                                      title={copy.copyCorrectLinkBtn}
                                      className="p-1 rounded-md hover:bg-slate-200 text-slate-600 cursor-pointer"
                                    >
                                      {copiedId === clientKey ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <a
                                      href={health.testUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => {
                                        const fixed = onFixClientLink(clientKey);
                                        e.currentTarget.href = fixed.testUrl;
                                      }}
                                      title={copy.testMenuLinkBtn}
                                      className="p-1 rounded-md hover:bg-slate-200 text-slate-600"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`text-[11px] font-bold ${
                                        health.healthy
                                          ? 'text-emerald-700'
                                          : 'text-red-600'
                                      }`}
                                    >
                                      {health.healthy
                                        ? copy.linkWorksLabel
                                        : copy.linkBrokenLabel}
                                    </span>

                                    {!health.healthy && (
                                      <button
                                        type="button"
                                        onClick={() => onFixClientLink(clientKey)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold cursor-pointer"
                                      >
                                        <Wrench className="w-3 h-3" />
                                        <span>{copy.fixLinkBtn}</span>
                                      </button>
                                    )}

                                    {fixingNoticeId === clientKey && (
                                      <span className="text-[10px] font-bold text-red-600">
                                        {copy.linkBrokenFixingMsg}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {client.createdAt || '2026-12-01'}
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold ${
                                    clientMenuStatus === 'active'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : clientMenuStatus === 'paused'
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-red-50 text-red-700 border border-red-200'
                                  }`}
                                >
                                  <span>
                                    {clientMenuStatus === 'active'
                                      ? '🟢 شغال'
                                      : clientMenuStatus === 'paused'
                                      ? '🟡 متوقف مؤقتاً'
                                      : '🔴 مغلق'}
                                  </span>
                                </span>
                              </td>

                              <td className="py-3.5 px-4">
                                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => onOpenEditor(clientKey)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    <Pencil className="w-3 h-3 shrink-0" />
                                    <span>{copy.openEditorBtn}</span>
                                  </button>

                                  {client.showQrCode === true && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenClientQr(client)}
                                      title={copy.qrModalTitle}
                                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                                    >
                                      <QrCode className="w-4 h-4" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => onDuplicateClient(clientKey)}
                                    title={copy.duplicateBtn}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    <Copy className="w-3 h-3 shrink-0" />
                                    <span>{copy.duplicateBtn}</span>
                                  </button>

                                  <select
                                    aria-label="حالة المنيو"
                                    disabled={statusUpdatingId === clientKey}
                                    value={clientMenuStatus}
                                    onChange={(e) =>
                                      void handleRowMenuStatusChange(
                                        clientKey,
                                        e.target.value as MenuStatus
                                      )
                                    }
                                    className={`h-8 px-2 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-60 ${
                                      clientMenuStatus === 'active'
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                        : clientMenuStatus === 'paused'
                                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                                        : 'border-red-300 bg-red-50 text-red-800'
                                    }`}
                                  >
                                    <option value="active">🟢 شغال</option>
                                    <option value="paused">🟡 متوقف مؤقتاً</option>
                                    <option value="closed">🔴 مغلق</option>
                                  </select>

                                  <button
                                    type="button"
                                    disabled={statusUpdatingId === clientKey}
                                    onClick={() =>
                                      void handleRowMenuStatusChange(
                                        clientKey,
                                        isActive ? 'closed' : 'active'
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                                      isActive
                                        ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                    }`}
                                  >
                                    <Power className="w-3 h-3 shrink-0" />
                                    <span>
                                      {isActive ? copy.deactivateBtn : copy.activateBtn}
                                    </span>
                                  </button>

                                  {/* FEATURE 1: RED Delete Menu Button */}
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteIds([clientKey])}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3 h-3 shrink-0" />
                                    <span>{copy.deleteMenuBtn}</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {/* Admin Account Section (حساب الأدمن - محفوظ في Cloudflare D1) */}
            <form
              onSubmit={handleSaveAdminAccount}
              className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                      {isRtl ? 'حساب الأدمن' : 'Admin Account'}
                    </h3>
                    <p className="text-[11px] sm:text-xs text-slate-500">
                      {isRtl
                        ? 'بيتحفظ مباشرة في Cloudflare D1 مشفر. بعد الحفظ هيخرجك وتدخل بالبيانات الجديدة.'
                        : 'Saved hashed directly to Cloudflare D1. You will be logged out after saving.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isRtl ? 'الإيميل الحالي' : 'Current Email'}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    readOnly
                    value={adminStatus?.owner?.email || ''}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-100 text-xs sm:text-sm font-semibold text-slate-600 cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isRtl ? 'إيميل جديد' : 'New Email'}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={newAdminEmail}
                    onChange={(e) => {
                      setNewAdminEmail(e.target.value);
                      if (pwError) setPwError(null);
                    }}
                    placeholder="new-admin@example.com"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isRtl ? 'الباسورد الحالي للتأكيد' : 'Current Password (Required)'}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    required
                    value={currentAdminPw}
                    onChange={(e) => {
                      setCurrentAdminPw(e.target.value);
                      if (pwError) setPwError(null);
                    }}
                    placeholder={isRtl ? 'اكتب الباسورد الحالي' : 'Enter current password'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div className="hidden md:block" />

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isRtl ? 'باسورد جديد' : 'New Password'}
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={newOwnerPw}
                    onChange={(e) => {
                      setNewOwnerPw(e.target.value);
                      if (pwError) setPwError(null);
                    }}
                    placeholder={isRtl ? '6 أحرف على الأقل (اختياري)' : 'Min 6 characters (optional)'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {isRtl ? 'تأكيد الباسورد الجديد' : 'Confirm New Password'}
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={confirmNewOwnerPw}
                    onChange={(e) => {
                      setConfirmNewOwnerPw(e.target.value);
                      if (pwError) setPwError(null);
                    }}
                    placeholder={isRtl ? 'أعد كتابة الباسورد الجديد' : 'Re-enter new password'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              </div>

              {pwError && (
                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {pwError}
                </p>
              )}

              {pwSaved && (
                <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                  {isRtl
                    ? 'تم حفظ بيانات الحساب في D1 بنجاح — جاري تسجيل الخروج لتدخل بالبيانات الجديدة...'
                    : 'Saved to D1 — logging you out to sign in with your new credentials...'}
                </p>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={accountSaving}
                  className="h-10 px-6 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
                >
                  {accountSaving
                    ? isRtl
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isRtl
                    ? 'حفظ'
                    : 'Save'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 2B: الهوية البصرية وتخصيص الألوان (تخصيص الأجزاء + مكتبة الباليتات) */}
        {activeTab === 'themes' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 flex items-center gap-2.5">
                  <Palette className="w-7 h-7 text-slate-900" />
                  <span>
                    {isRtl
                      ? 'الهوية البصرية وتخصيص الألوان'
                      : copy.themeLibraryTitle}
                  </span>
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {themesViewMode === 'selective'
                    ? isRtl
                      ? 'غيّر لون كل جزء لوحده بدرجاته من فاتح لغامق وشوف النتيجة فوراً في المعاينة'
                      : 'Customize each section color and shade independently with live mobile preview'
                    : copy.themeLibrarySubtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200 shadow-xs">
                  <button
                    type="button"
                    onClick={() => setThemesViewMode('selective')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                      themesViewMode === 'selective'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isRtl ? 'تخصيص ألوان الأجزاء' : 'Customize Each Part'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setThemesViewMode('palettes')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                      themesViewMode === 'palettes'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isRtl ? 'مكتبة الباليتات الجاهزة' : 'Preset Palettes'}
                  </button>
                </div>

                {clients.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-xl border border-slate-200">
                    <span className="text-xs font-bold text-slate-600 px-1">
                      {copy.selectTargetMenuLabel}
                    </span>
                    <select
                      value={
                        paletteTargetClientKey ||
                        clients[0].id ||
                        clients[0].shortCode ||
                        ''
                      }
                      onChange={(e) => setPaletteTargetClientKey(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold"
                    >
                      {clients.map((c) => {
                        const key = c.id || c.shortCode || '';
                        return (
                          <option key={key} value={key}>
                            {isRtl
                              ? c.restaurantNameAr || c.restaurantNameEn
                              : c.restaurantNameEn || c.restaurantNameAr}
                          </option>
                        );
                      })}
                    </select>

                    {themesViewMode === 'selective' ? (
                      <button
                        type="button"
                        disabled={selectiveSaving}
                        onClick={async () => {
                          const targetKey =
                            paletteTargetClientKey ||
                            clients[0].id ||
                            clients[0].shortCode ||
                            '';
                          if (!targetKey || !onApplyCustomColorsToClient) return;
                          setSelectiveSaving(true);
                          try {
                            await onApplyCustomColorsToClient(
                              targetKey,
                              selectiveDraftColors
                            );
                            setSelectiveSavedNotice(true);
                            setTimeout(() => setSelectiveSavedNotice(false), 2600);
                          } finally {
                            setSelectiveSaving(false);
                          }
                        }}
                        className="h-9 px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
                      >
                        {selectiveSavedNotice
                          ? isRtl
                            ? 'تم حفظ ألوان الأجزاء'
                            : 'Section colors saved'
                          : isRtl
                            ? 'حفظ ألوان الأجزاء'
                            : 'Save Section Colors'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          const targetKey =
                            paletteTargetClientKey ||
                            clients[0].id ||
                            clients[0].shortCode ||
                            '';
                          if (!targetKey) return;
                          await onApplyPaletteToClient(targetKey, selectedPalette);
                          setPaletteAppliedNotice(true);
                          setTimeout(() => setPaletteAppliedNotice(false), 2500);
                        }}
                        className="h-9 px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
                      >
                        {paletteAppliedNotice
                          ? copy.menuSavedSuccess
                          : copy.applyToCurrentMenuBtn}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Enforce LTR on split grid so Controls sit on the LEFT and Live Mobile Phone Mockup sits visually on the RIGHT */}
            <div
              dir="ltr"
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              <div
                dir={isRtl ? 'rtl' : 'ltr'}
                className="lg:col-span-6 space-y-4"
              >
                {themesViewMode === 'selective' ? (
                  resolvedTargetClient ? (
                    <SelectivePartColorsEditor
                      menu={resolvedTargetClient}
                      colors={selectiveDraftColors}
                      lang={lang}
                      activePart={activeSelectivePart}
                      onSelectPart={setActiveSelectivePart}
                      onChangeColors={setSelectiveDraftColors}
                    />
                  ) : (
                    <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-600">
                      {isRtl
                        ? 'أضف منيو أولاً لتخصيص ألوان أجزائه'
                        : 'Create a menu first to customize its section colors'}
                    </div>
                  )
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          'all',
                          'luxury',
                          'grill',
                          'cafe',
                          'fresh',
                          'vibrant',
                          'minimal',
                        ] as const
                      ).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setPaletteCategory(cat)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                            paletteCategory === cat
                              ? 'bg-slate-900 text-white'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[680px] overflow-y-auto custom-scrollbar pe-1">
                      {COLOR_PALETTES_LIBRARY.filter(
                        (p) =>
                          paletteCategory === 'all' || p.category === paletteCategory
                      ).map((pal) => {
                        const isSelected = selectedPalette.id === pal.id;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            onClick={() => setSelectedPalette(pal)}
                            className={`p-3 rounded-xl border text-start transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'border-slate-900 bg-slate-900 text-white shadow-md'
                                : 'border-slate-200 bg-white hover:border-slate-400 text-slate-900'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold truncate">
                                {isRtl ? pal.nameAr : pal.nameEn}
                              </div>
                              <div
                                className={`text-[10px] capitalize ${
                                  isSelected ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {pal.category}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                className="w-5 h-5 rounded-md border border-black/15"
                                style={{ backgroundColor: pal.background }}
                              />
                              <span
                                className="w-5 h-5 rounded-md border border-black/15"
                                style={{ backgroundColor: pal.primary }}
                              />
                              <span
                                className="w-5 h-5 rounded-md border border-black/15"
                                style={{ backgroundColor: pal.button }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Right Column: Live Mobile Phone Mockup */}
              <div
                dir={isRtl ? 'rtl' : 'ltr'}
                className="lg:col-span-6 flex flex-col items-center lg:sticky lg:top-24"
              >
                {themesViewMode === 'selective' && activeSelectivePart && (
                  <div className="mb-2.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-extrabold">
                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    <span>
                      {(() => {
                        const def = SELECTIVE_COLOR_PARTS.find(
                          (p) => p.key === activeSelectivePart
                        );
                        return isRtl
                          ? `الجزء المحدد في المعاينة: ${def?.labelAr || ''}`
                          : `Highlighted part: ${def?.labelEn || ''}`;
                      })()}
                    </span>
                  </div>
                )}

                <div className="w-full max-w-[390px] rounded-[2.25rem] border-[6px] border-slate-900 bg-slate-900 shadow-2xl overflow-hidden">
                  <div className="h-5 bg-slate-900 flex items-center justify-center">
                    <div className="w-16 h-1.5 rounded-full bg-slate-700" />
                  </div>
                  <div className="max-h-[700px] overflow-y-auto custom-scrollbar bg-white">
                    {(() => {
                      const targetMenu = resolvedTargetClient;
                      if (!targetMenu) return null;
                      const baseSettings =
                        targetMenu.templateSettings ||
                        buildDefaultTemplateSettings(
                          targetMenu.templateId || 'palette-preview',
                          targetMenu.theme
                        );

                      if (themesViewMode === 'selective') {
                        const previewSettings: TemplateSettings = {
                          ...baseSettings,
                          colors: selectiveDraftColors,
                          backgrounds: {
                            ...baseSettings.backgrounds,
                            menuBackgroundColor:
                              selectiveDraftColors.pageBg ||
                              selectiveDraftColors.background ||
                              baseSettings.backgrounds?.menuBackgroundColor,
                          },
                        };
                        const previewMenuWithFallback: MenuData = {
                          ...targetMenu,
                          subtitleAr:
                            targetMenu.subtitleAr ||
                            targetMenu.subtitleEn ||
                            'أشهى المأكولات والمشروبات الطازجة يومياً',
                          subtitleEn:
                            targetMenu.subtitleEn ||
                            targetMenu.subtitleAr ||
                            'Freshly prepared signature dishes daily',
                          menuBgColor:
                            selectiveDraftColors.pageBg ||
                            selectiveDraftColors.background ||
                            targetMenu.menuBgColor,
                          templateSettings: previewSettings,
                        };
                        return (
                          <CustomerMenuView
                            menu={previewMenuWithFallback}
                            lang={lang}
                            onChangeLang={onChangeLang}
                            shortCode={`selective-live-${targetMenu.shortCode || targetMenu.id || 'preview'}`}
                            customSettingsOverride={previewSettings}
                            highlightedPart={activeSelectivePart}
                          />
                        );
                      }

                      const previewSettings: TemplateSettings = {
                        ...baseSettings,
                        colors: {
                          primary: selectedPalette.primary,
                          secondary: selectedPalette.secondary,
                          background: selectedPalette.background,
                          text: selectedPalette.text,
                          button: selectedPalette.button,
                          paletteId: selectedPalette.id,
                        },
                        backgrounds: {
                          ...baseSettings.backgrounds,
                          menuBackgroundColor: selectedPalette.background,
                        },
                      };
                      return (
                        <CustomerMenuView
                          menu={{
                            ...targetMenu,
                            menuBgColor: selectedPalette.background,
                            templateSettings: previewSettings,
                          }}
                          lang={lang}
                          onChangeLang={onChangeLang}
                          shortCode={`palette-live-${selectedPalette.id}`}
                          customSettingsOverride={previewSettings}
                        />
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: WHATSAPP ORDERS MANAGEMENT */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {isRtl ? 'إدارة الطلبات' : 'Orders Management'}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {isRtl
                    ? 'متابعة جميع طلبات العملاء عبر واتساب وتحديث حالتها أولاً بأول'
                    : 'Track all WhatsApp customer orders and update their fulfillment status'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void loadOrdersList()}
                disabled={ordersLoading}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold cursor-pointer self-start sm:self-auto"
              >
                <RefreshCw
                  className={`w-4 h-4 ${ordersLoading ? 'animate-spin' : ''}`}
                />
                <span>{isRtl ? 'تحديث الطلبات' : 'Refresh Orders'}</span>
              </button>
            </div>

            {/* Filter Chips + Search */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  ['all', 'new', 'confirmed', 'preparing', 'delivered', 'cancelled'] as const
                ).map((st) => {
                  const count =
                    st === 'all'
                      ? orders.length
                      : orders.filter((o) => o.status === st).length;
                  const label =
                    st === 'all'
                      ? isRtl
                        ? 'الكل'
                        : 'All'
                      : isRtl
                      ? ORDER_STATUS_META[st].labelAr
                      : ORDER_STATUS_META[st].labelEn;
                  const active = orderStatusFilter === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOrderStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {label} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full md:w-72">
                <Search
                  className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 ${
                    isRtl ? 'right-3.5' : 'left-3.5'
                  }`}
                />
                <input
                  type="text"
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  placeholder={
                    isRtl
                      ? 'ابحث بالاسم أو الموبايل أو رقم الطلب...'
                      : 'Search name, phone, or order #...'
                  }
                  className={`w-full h-10 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 ${
                    isRtl ? 'pr-10 pl-3' : 'pl-10 pr-3'
                  }`}
                />
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
                <ClipboardList className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm font-extrabold text-slate-700">
                  {isRtl ? 'لا توجد طلبات مطابقة حالياً' : 'No matching orders yet'}
                </p>
                <p className="text-xs text-slate-500">
                  {isRtl
                    ? 'أي عميل يضغط «اطلب عبر واتساب» من رابط المنيو سيظهر طلبه هنا فوراً'
                    : 'Orders placed via WhatsApp on any public menu appear here automatically'}
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredOrders.map((order) => {
                  const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.new;
                  const payLabel =
                    order.paymentMethod === 'vodafone_cash'
                      ? isRtl
                        ? 'فودافون كاش'
                        : 'Vodafone Cash'
                      : order.paymentMethod === 'instapay'
                      ? isRtl
                        ? 'إنستاباي'
                        : 'InstaPay'
                      : isRtl
                      ? 'كاش عند الاستلام'
                      : 'Cash';
                  const typeLabel =
                    order.orderType === 'pickup'
                      ? isRtl
                        ? 'استلام من المطعم'
                        : 'Pickup'
                      : isRtl
                      ? 'توصيل دليفري'
                      : 'Delivery';
                  const toOrderWaHref = (mobileNum: string) =>
                    buildEgyptWhatsAppUrlFromMobile(mobileNum) ||
                    buildSocialWhatsAppUrl(mobileNum);
                  const customerWaUrl = toOrderWaHref(order.customerPhone);
                  const secondaryWaUrl = order.secondaryPhone
                    ? toOrderWaHref(order.secondaryPhone)
                    : '';
                  const explicitWaUrl = order.whatsappNumber
                    ? toOrderWaHref(order.whatsappNumber)
                    : '';
                  const customerMapHref =
                    (order.customerMapsUrl || '').trim() ||
                    (order.customerLatitude !== null &&
                    order.customerLatitude !== undefined &&
                    order.customerLongitude !== null &&
                    order.customerLongitude !== undefined
                      ? `https://www.google.com/maps?q=${order.customerLatitude},${order.customerLongitude}`
                      : '');

                  return (
                    <div
                      key={order.id}
                      className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              dir="ltr"
                              className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-xs font-extrabold tabular-nums"
                            >
                              #{order.id.slice(0, 12)}
                            </span>
                            <span className="text-sm sm:text-base font-extrabold text-slate-900">
                              {order.restaurantName}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${meta.badgeClass}`}
                            >
                              {isRtl ? meta.labelAr : meta.labelEn}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {new Date(order.createdAt).toLocaleString(
                              isRtl ? 'ar-EG' : 'en-US'
                            )}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={isRtl ? 'حالة الطلب' : 'Order Status'}
                            disabled={updatingOrderId === order.id}
                            value={order.status}
                            onChange={(e) =>
                              void handleOrderStatusChange(
                                order.id,
                                e.target.value as OrderStatus
                              )
                            }
                            className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-900 cursor-pointer disabled:opacity-60"
                          >
                            {(
                              ['new', 'confirmed', 'preparing', 'delivered', 'cancelled'] as const
                            ).map((st) => (
                              <option key={st} value={st}>
                                {isRtl
                                  ? ORDER_STATUS_META[st].labelAr
                                  : ORDER_STATUS_META[st].labelEn}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => setPrintingOrder(order)}
                            className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'طباعة' : 'Print'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-100">
                        <div className="space-y-1.5">
                          <span className="font-bold text-slate-500 block">
                            {isRtl ? 'بيانات العميل' : 'Customer'}
                          </span>
                          <p className="font-extrabold text-slate-900 text-sm">
                            {order.customerName}
                          </p>

                          {/* Primary Mobile */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[11px] font-bold text-slate-500">
                              {isRtl ? 'موبايل:' : 'Mobile:'}
                            </span>
                            <a
                              href={buildTelHref(order.customerPhone)}
                              dir="ltr"
                              className="inline-flex items-center gap-1 font-bold text-slate-800 hover:text-slate-950 tabular-nums"
                            >
                              <Phone className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{order.customerPhone}</span>
                            </a>
                            <a
                              href={buildTelHref(order.customerPhone)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold"
                            >
                              <Phone className="w-3 h-3 text-emerald-600" />
                              <span>{isRtl ? 'اتصال' : 'Call'}</span>
                            </a>
                            {customerWaUrl && (
                              <a
                                href={customerWaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>{isRtl ? 'واتساب' : 'WhatsApp'}</span>
                              </a>
                            )}
                          </div>

                          {/* Secondary Mobile */}
                          {order.secondaryPhone && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-500">
                                {isRtl ? 'إضافي:' : 'Extra:'}
                              </span>
                              <a
                                href={buildTelHref(order.secondaryPhone)}
                                dir="ltr"
                                className="inline-flex items-center gap-1 font-bold text-slate-800 hover:text-slate-950 tabular-nums"
                              >
                                <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                <span>{order.secondaryPhone}</span>
                              </a>
                              <a
                                href={buildTelHref(order.secondaryPhone)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold"
                              >
                                <Phone className="w-3 h-3 text-emerald-600" />
                                <span>{isRtl ? 'اتصال' : 'Call'}</span>
                              </a>
                              {secondaryWaUrl && (
                                <a
                                  href={secondaryWaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>{isRtl ? 'واتساب' : 'WhatsApp'}</span>
                                </a>
                              )}
                            </div>
                          )}

                          {/* WhatsApp Number */}
                          {order.whatsappNumber && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-500">
                                {isRtl ? 'واتساب:' : 'WhatsApp:'}
                              </span>
                              <a
                                href={buildTelHref(order.whatsappNumber)}
                                dir="ltr"
                                className="inline-flex items-center gap-1 font-bold text-slate-800 hover:text-slate-950 tabular-nums"
                              >
                                <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                                <span>{order.whatsappNumber}</span>
                              </a>
                              <a
                                href={buildTelHref(order.whatsappNumber)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold"
                              >
                                <Phone className="w-3 h-3 text-emerald-600" />
                                <span>{isRtl ? 'اتصال' : 'Call'}</span>
                              </a>
                              {explicitWaUrl && (
                                <a
                                  href={explicitWaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>{isRtl ? 'واتساب' : 'WhatsApp'}</span>
                                </a>
                              )}
                            </div>
                          )}

                          {/* Landline */}
                          {order.landline && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-500">
                                {isRtl ? 'أرضي:' : 'Landline:'}
                              </span>
                              <a
                                href={buildTelHref(order.landline)}
                                dir="ltr"
                                className="inline-flex items-center gap-1 font-bold text-slate-800 hover:text-slate-950 tabular-nums"
                              >
                                <Phone className="w-3.5 h-3.5 text-slate-600" />
                                <span>{order.landline}</span>
                              </a>
                              <a
                                href={buildTelHref(order.landline)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold"
                              >
                                <Phone className="w-3 h-3 text-slate-600" />
                                <span>{isRtl ? 'اتصال' : 'Call'}</span>
                              </a>
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <span className="font-bold text-slate-500 block">
                            {isRtl ? 'التوصيل والدفع' : 'Fulfillment & Payment'}
                          </span>
                          <p className="font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5 text-slate-700" />
                            <span>{typeLabel}</span>
                          </p>
                          <p className="font-bold text-slate-700">{payLabel}</p>
                          {(order.branchName || order.deliveryZoneName) && (
                            <p className="text-slate-700 font-bold pt-0.5">
                              {order.branchName && (
                                <span>
                                  {isRtl ? 'الفرع:' : 'Branch:'} {order.branchName}
                                </span>
                              )}
                              {order.branchName && order.deliveryZoneName && ' • '}
                              {order.deliveryZoneName && (
                                <span>
                                  {isRtl ? 'المنطقة:' : 'Zone:'}{' '}
                                  {order.deliveryZoneName}
                                </span>
                              )}
                            </p>
                          )}
                          {order.orderType === 'delivery' && order.customerAddress && (
                            <p className="text-slate-600 inline-flex items-start gap-1 pt-0.5">
                              <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span>{order.customerAddress}</span>
                            </p>
                          )}
                          {customerMapHref && (
                            <div className="pt-1">
                              <a
                                href={customerMapHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>
                                  {isRtl
                                    ? 'موقع العميل على الخريطة'
                                    : 'Customer Location on Map'}
                                </span>
                              </a>
                            </div>
                          )}
                        </div>

                        <div className="space-y-1 md:text-end">
                          <span className="font-bold text-slate-500 block">
                            {isRtl ? 'ملخص الحساب' : 'Payment Summary'}
                          </span>
                          <div className="space-y-0.5 text-[11px] text-slate-600 tabular-nums">
                            <p>
                              {isRtl ? 'مجموع الأصناف:' : 'Items Subtotal:'}{' '}
                              <span className="font-bold text-slate-800">
                                {formatOrderAmount(order.subtotal)} {isRtl ? 'جنيه' : 'EGP'}
                              </span>
                            </p>
                            {(order.discountAmount ?? 0) > 0 && (
                              <p className="text-emerald-700 font-bold">
                                {isRtl ? 'خصم' : 'Discount'}
                                {order.discountCode
                                  ? isRtl
                                    ? ` (كود: ${order.discountCode})`
                                    : ` (${order.discountCode})`
                                  : ''}
                                : -{formatOrderAmount(order.discountAmount ?? 0)} {isRtl ? 'جنيه' : 'EGP'}
                              </p>
                            )}
                            {order.orderType === 'delivery' && (
                              <p>
                                {isRtl ? 'التوصيل:' : 'Delivery:'}{' '}
                                <span className="font-bold text-slate-800">
                                  {formatOrderAmount(order.deliveryFee)} {isRtl ? 'جنيه' : 'EGP'}
                                </span>
                              </p>
                            )}
                          </div>
                          <p className="text-base sm:text-lg font-extrabold text-emerald-700 tabular-nums pt-0.5">
                            {isRtl ? 'الإجمالي الكلي:' : 'Total:'}{' '}
                            {formatOrderAmount(order.total)} {isRtl ? 'جنيه' : 'EGP'}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {order.items.map((it, idx) => {
                          const itemLabel = isRtl
                            ? it.nameAr || it.nameEn
                            : it.nameEn || it.nameAr;
                          const sizePart = it.sizeName ? ` - ${it.sizeName}` : '';
                          return (
                            <div
                              key={`${it.itemId || idx}-${it.sizeId || idx}`}
                              className="flex items-center justify-between gap-2 text-xs sm:text-sm py-1 border-b border-slate-100 last:border-b-0"
                            >
                              <div className="min-w-0">
                                <span className="font-extrabold text-slate-900">
                                  {itemLabel}
                                  {sizePart} × {it.quantity}
                                </span>
                                {it.notes && (
                                  <span className="ms-2 text-xs text-amber-700 font-semibold">
                                    ({it.notes})
                                  </span>
                                )}
                              </div>
                              <span className="font-bold text-slate-700 tabular-nums shrink-0">
                                = {formatOrderAmount(it.lineTotal)} {isRtl ? 'جنيه' : 'EGP'}
                              </span>
                            </div>
                          );
                        })}
                        {order.notes && (
                          <p className="text-xs font-semibold text-slate-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                            {isRtl ? 'ملاحظات العميل:' : 'Customer Notes:'} {order.notes}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB: BRANCHES */}
        {activeTab === 'branches' && (
          <AdminBranchesZonesPanel mode="branches" lang={lang} />
        )}

        {/* TAB: DELIVERY ZONES */}
        {activeTab === 'zones' && (
          <AdminBranchesZonesPanel
            mode="zones"
            lang={lang}
            onSwitchToBranches={() => setActiveTab('branches')}
          />
        )}

        {/* TAB: DISCOUNT CODES */}
        {activeTab === 'discounts' && <AdminDiscountCodesPanel lang={lang} />}
      </div>

      {/* Printable Order Receipt Modal */}
      {printingOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPrintingOrder(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {printingOrder.restaurantName}
                </h2>
                <p dir="ltr" className="text-xs text-slate-500 font-mono">
                  Order #{printingOrder.id.slice(0, 12)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintingOrder(null)}
                className="no-print p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs space-y-1 text-slate-700">
              <p>
                <strong>{isRtl ? 'العميل:' : 'Customer:'}</strong>{' '}
                {printingOrder.customerName}
              </p>
              <p>
                <strong>{isRtl ? 'الموبايل:' : 'Phone:'}</strong>{' '}
                <span dir="ltr">{printingOrder.customerPhone}</span>
              </p>
              {printingOrder.secondaryPhone && (
                <p>
                  <strong>{isRtl ? 'هاتف إضافي:' : 'Extra Phone:'}</strong>{' '}
                  <span dir="ltr">{printingOrder.secondaryPhone}</span>
                </p>
              )}
              {printingOrder.whatsappNumber && (
                <p>
                  <strong>{isRtl ? 'واتساب:' : 'WhatsApp:'}</strong>{' '}
                  <span dir="ltr">{printingOrder.whatsappNumber}</span>
                </p>
              )}
              {printingOrder.landline && (
                <p>
                  <strong>{isRtl ? 'أرضي:' : 'Landline:'}</strong>{' '}
                  <span dir="ltr">{printingOrder.landline}</span>
                </p>
              )}
              {printingOrder.branchName && (
                <p>
                  <strong>{isRtl ? 'الفرع:' : 'Branch:'}</strong>{' '}
                  {printingOrder.branchName}
                </p>
              )}
              {printingOrder.deliveryZoneName && (
                <p>
                  <strong>{isRtl ? 'منطقة التوصيل:' : 'Zone:'}</strong>{' '}
                  {printingOrder.deliveryZoneName}
                </p>
              )}
              {printingOrder.orderType === 'delivery' && printingOrder.customerAddress && (
                <p>
                  <strong>{isRtl ? 'العنوان:' : 'Address:'}</strong>{' '}
                  {printingOrder.customerAddress}
                </p>
              )}
              {printingOrder.customerMapsUrl && (
                <p>
                  <strong>{isRtl ? 'الموقع:' : 'Map:'}</strong>{' '}
                  <span dir="ltr" className="break-all">{printingOrder.customerMapsUrl}</span>
                </p>
              )}
              <p>
                <strong>{isRtl ? 'التاريخ:' : 'Date:'}</strong>{' '}
                {new Date(printingOrder.createdAt).toLocaleString(
                  isRtl ? 'ar-EG' : 'en-US'
                )}
              </p>
            </div>

            <div className="border-y border-slate-200 py-3 space-y-1.5 text-xs">
              {printingOrder.items.map((it, i) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <span>
                    {it.quantity}× {isRtl ? it.nameAr || it.nameEn : it.nameEn || it.nameAr}
                    {it.notes ? ` (${it.notes})` : ''}
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatOrderAmount(it.lineTotal)} {isRtl ? 'جنيه' : 'EGP'}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between font-bold text-slate-600">
                <span>{isRtl ? 'مجموع الأصناف' : 'Items Subtotal'}</span>
                <span className="tabular-nums">
                  {formatOrderAmount(printingOrder.subtotal)} {isRtl ? 'جنيه' : 'EGP'}
                </span>
              </div>
              {(printingOrder.discountAmount ?? 0) > 0 && (
                <div className="flex items-center justify-between font-bold text-emerald-700">
                  <span>
                    {isRtl ? 'خصم' : 'Discount'}
                    {printingOrder.discountCode
                      ? isRtl
                        ? ` (كود: ${printingOrder.discountCode})`
                        : ` (${printingOrder.discountCode})`
                      : ''}
                  </span>
                  <span className="tabular-nums">
                    -{formatOrderAmount(printingOrder.discountAmount ?? 0)} {isRtl ? 'جنيه' : 'EGP'}
                  </span>
                </div>
              )}
              {printingOrder.orderType === 'delivery' && (
                <div className="flex items-center justify-between font-bold text-slate-600">
                  <span>{isRtl ? 'التوصيل' : 'Delivery Fee'}</span>
                  <span className="tabular-nums">
                    {formatOrderAmount(printingOrder.deliveryFee)} {isRtl ? 'جنيه' : 'EGP'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-sm font-extrabold text-slate-900 border-t border-slate-200 pt-2">
              <span>{isRtl ? 'الإجمالي الكلي' : 'Final Total'}</span>
              <span className="tabular-nums">
                {formatOrderAmount(printingOrder.total)} {isRtl ? 'جنيه' : 'EGP'}
              </span>
            </div>

            <div className="no-print flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPrintingOrder(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                {copy.close}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isRtl ? 'طباعة الفاتورة' : 'Print Receipt'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FEATURE 1: Delete Confirmation Popup */}
      {pendingDeleteIds && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          onClick={() => setPendingDeleteIds(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-red-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {pendingDeleteIds.length > 1
                  ? copy.deleteBulkConfirmTitle
                  : copy.deleteConfirmTitle}
              </h2>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteIds(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {copy.yesDeleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
