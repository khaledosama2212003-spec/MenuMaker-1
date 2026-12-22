import {
  AppliedDiscountInfo,
  BranchRecord,
  DeliveryZoneRecord,
  DiscountCodeRecord,
  DiscountType,
  MenuAnalyticsSummary,
  MenuData,
  MenuOrder,
  MenuStatus,
  OrderPaymentMethod,
  OrderStatus,
  OrderType,
  OwnerAdminProfile,
  TemplateSettings,
  TrashedMenuItem,
} from '../types/menu';

// Admin session token held strictly in JS memory (never in localStorage or sessionStorage)
let adminSessionToken: string | null = null;

export function setAdminSessionToken(token: string | null): void {
  adminSessionToken = token;
}

export function getAdminSessionToken(): string | null {
  return adminSessionToken;
}

export function getAdminAuthHeaders(
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (adminSessionToken) {
    headers.Authorization = `Bearer ${adminSessionToken}`;
  }
  return headers;
}

export interface BackendHealthStatus {
  ok: boolean;
  dbMode: 'd1' | 'file' | 'offline';
  d1Configured?: boolean;
  r2Configured?: boolean;
  error?: string;
}

export interface AdminAuthStatus {
  configured: boolean;
  envPasswordSet: boolean;
  envEmailSet?: boolean;
  ownerEmailConfigured?: boolean;
  authenticated: boolean;
  sessionToken?: string;
  owner?: OwnerAdminProfile;
}

export interface BackupReminderStatus {
  lastBackupAt: string | null;
  dismissedUntil: string | null;
  daysSinceLastBackup: number | null;
  shouldRemind: boolean;
}

export async function apiGetHealth(): Promise<BackendHealthStatus> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error('Health check failed');
    return (await res.json()) as BackendHealthStatus;
  } catch {
    return {
      ok: false,
      dbMode: 'offline',
      r2Configured: false,
    };
  }
}

async function parseJsonSafe<T>(res: Response): Promise<{
  data: T | null;
  isJson: boolean;
}> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return { data: null, isJson: false };
  }
  try {
    return { data: (await res.json()) as T, isJson: true };
  } catch {
    return { data: null, isJson: false };
  }
}

function buildNonJsonApiError(status: number): string {
  if (status === 404 || status === 405) {
    return 'مسار الخادم /api غير متاح على هذا النشر — تأكد من نشر مجلد functions على Cloudflare Pages.';
  }
  if (status === 503) {
    return 'قاعدة البيانات Cloudflare D1 (الربط: DB) غير مربوطة أو غير متاحة حالياً.';
  }
  return `استجابة غير متوقعة من الخادم (HTTP ${status}) — تأكد من إعدادات Cloudflare Pages وربط D1 (DB).`;
}

export async function apiGetAdminStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/admin/status', {
    credentials: 'include',
    headers: getAdminAuthHeaders(),
  });
  const parsed = await parseJsonSafe<AdminAuthStatus & { error?: string }>(res);
  if (!parsed.isJson || !parsed.data) {
    throw new Error(buildNonJsonApiError(res.status));
  }
  if (!res.ok) {
    throw new Error(parsed.data.error || buildNonJsonApiError(res.status));
  }
  const data = parsed.data;
  if (data.authenticated && data.sessionToken && !adminSessionToken) {
    setAdminSessionToken(data.sessionToken);
  }
  return data;
}

export async function apiSetupAdminPassword(params: {
  email: string;
  password: string;
  name?: string;
}): Promise<{
  ok: boolean;
  token?: string;
  owner?: OwnerAdminProfile;
  error?: string;
}> {
  const res = await fetch('/api/admin/setup', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const parsed = await parseJsonSafe<{
    ok: boolean;
    token?: string;
    owner?: OwnerAdminProfile;
    error?: string;
  }>(res);
  if (!parsed.isJson || !parsed.data) {
    return { ok: false, error: buildNonJsonApiError(res.status) };
  }
  const data = parsed.data;
  if (data.ok && data.token) {
    setAdminSessionToken(data.token);
  }
  return data;
}

export async function apiLoginAdmin(params: {
  email: string;
  password: string;
}): Promise<{
  ok: boolean;
  token?: string;
  owner?: OwnerAdminProfile;
  error?: string;
}> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const parsed = await parseJsonSafe<{
    ok: boolean;
    token?: string;
    owner?: OwnerAdminProfile;
    error?: string;
  }>(res);
  if (!parsed.isJson || !parsed.data) {
    return { ok: false, error: buildNonJsonApiError(res.status) };
  }
  const data = parsed.data;
  if (data.ok && data.token) {
    setAdminSessionToken(data.token);
  }
  return data;
}

export async function apiLogoutAdmin(): Promise<void> {
  setAdminSessionToken(null);
  try {
    await fetch('/api/admin/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
  } catch {
    // Ignore logout network error
  }
}

export async function apiUpdateAdminPassword(password: string): Promise<{
  ok: boolean;
  loggedOut?: boolean;
  error?: string;
}> {
  const res = await fetch('/api/admin/password', {
    method: 'POST',
    credentials: 'include',
    headers: getAdminAuthHeaders({
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    }),
    body: JSON.stringify({ password }),
  });
  const parsed = await parseJsonSafe<{
    ok: boolean;
    loggedOut?: boolean;
    error?: string;
  }>(res);
  if (!parsed.isJson || !parsed.data) {
    return { ok: false, error: buildNonJsonApiError(res.status) };
  }
  return parsed.data;
}

export async function apiUpdateAdminAccount(params: {
  newEmail?: string;
  currentPassword: string;
  newPassword?: string;
  confirmPassword?: string;
}): Promise<{
  ok: boolean;
  email?: string;
  loggedOut?: boolean;
  error?: string;
}> {
  const res = await fetch('/api/admin/account', {
    method: 'POST',
    credentials: 'include',
    headers: getAdminAuthHeaders({
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    }),
    body: JSON.stringify(params),
  });
  const parsed = await parseJsonSafe<{
    ok: boolean;
    email?: string;
    loggedOut?: boolean;
    error?: string;
  }>(res);
  if (!parsed.isJson || !parsed.data) {
    return { ok: false, error: buildNonJsonApiError(res.status) };
  }
  const data = parsed.data;
  if (data.ok) {
    setAdminSessionToken(null);
  }
  return data;
}

export async function apiGetBackupStatus(): Promise<BackupReminderStatus | null> {
  try {
    const res = await fetch('/api/backup/status', {
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as BackupReminderStatus;
  } catch {
    return null;
  }
}

export async function apiDownloadBackupSql(): Promise<{
  filename: string;
  sql: string;
}> {
  const res = await fetch('/api/backup/download', {
    headers: getAdminAuthHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Backup download failed' }));
    throw new Error(err.error || 'Backup download failed');
  }
  const sql = await res.text();
  const headerName = res.headers.get('X-Backup-Filename');
  const today = new Date().toISOString().slice(0, 10);
  const filename = headerName || `backup-${today}.sql`;
  return { filename, sql };
}

export async function apiRestoreBackupSql(sql: string): Promise<{
  ok: boolean;
  statementsExecuted?: number;
  tablesRestored?: string[];
  error?: string;
}> {
  const res = await fetch('/api/backup/restore', {
    method: 'POST',
    headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ sql }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Restore backup failed');
  }
  return data as {
    ok: boolean;
    statementsExecuted?: number;
    tablesRestored?: string[];
  };
}

export async function apiDismissBackupReminder(): Promise<{
  ok: boolean;
  dismissedUntil?: string;
}> {
  const res = await fetch('/api/backup/dismiss-reminder', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
  });
  if (!res.ok) return { ok: false };
  return (await res.json()) as { ok: boolean; dismissedUntil?: string };
}

export async function apiFetchMenus(): Promise<{
  menus: MenuData[];
  trashed: TrashedMenuItem[];
} | null> {
  try {
    const res = await fetch(`/api/menus?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: getAdminAuthHeaders({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data.menus)) return null;
    return {
      menus: data.menus,
      trashed: Array.isArray(data.trashed) ? data.trashed : [],
    };
  } catch {
    return null;
  }
}

export type FreshMenuFetchResult =
  | { outcome: 'ok'; menu: MenuData }
  | { outcome: 'not_found' }
  | { outcome: 'network_error' };

export async function apiFetchFreshMenuByShortCode(
  shortCode: string
): Promise<FreshMenuFetchResult> {
  try {
    const res = await fetch(
      `/api/menus/${encodeURIComponent(shortCode)}?_t=${Date.now()}`,
      {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      }
    );
    if (res.status === 404) {
      return { outcome: 'not_found' };
    }
    if (!res.ok) {
      return { outcome: 'network_error' };
    }
    const data = await res.json();
    if (!data?.menu) return { outcome: 'not_found' };
    return { outcome: 'ok', menu: data.menu as MenuData };
  } catch {
    return { outcome: 'network_error' };
  }
}

export async function apiFetchMenuByShortCode(
  shortCode: string
): Promise<MenuData | null> {
  const result = await apiFetchFreshMenuByShortCode(shortCode);
  return result.outcome === 'ok' ? result.menu : null;
}

export async function apiUpdateMenuStatus(
  idOrCode: string,
  menuStatus: MenuStatus,
  fallbackMenu?: MenuData
): Promise<{
  ok: boolean;
  menuStatus?: MenuStatus;
  menu?: MenuData;
  error?: string;
}> {
  try {
    const sanitizedMenu = fallbackMenu
      ? {
          ...fallbackMenu,
          menuStatus,
          isActive: menuStatus === 'active',
          heroVideoUrl:
            fallbackMenu.heroVideoUrl &&
            !fallbackMenu.heroVideoUrl.startsWith('blob:')
              ? fallbackMenu.heroVideoUrl
              : undefined,
        }
      : undefined;

    const res = await fetch(
      `/api/menus/${encodeURIComponent(idOrCode)}/status`,
      {
        method: 'PATCH',
        cache: 'no-store',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ menuStatus, menu: sanitizedMenu }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error || 'Failed to update menu status',
      };
    }
    return {
      ok: true,
      menuStatus: (data.menuStatus || menuStatus) as MenuStatus,
      menu: data.menu as MenuData | undefined,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Network error updating menu status',
    };
  }
}

export async function apiSaveMenu(menu: MenuData): Promise<MenuData | null> {
  try {
    const id = menu.id || menu.shortCode || `client-${Date.now()}`;
    const payload: MenuData = {
      ...menu,
      heroVideoUrl:
        menu.heroVideoUrl && !menu.heroVideoUrl.startsWith('blob:')
          ? menu.heroVideoUrl
          : undefined,
    };
    const res = await fetch(`/api/menus/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.menu || menu;
  } catch {
    return null;
  }
}

export async function apiTrashMenus(ids: string[]): Promise<boolean> {
  try {
    const res = await fetch('/api/menus/trash', {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ids }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiRestoreMenu(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/menus/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiPermanentDeleteMenu(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/menus/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAdminAuthHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiFetchAllTemplateSettings(): Promise<
  Record<string, TemplateSettings>
> {
  try {
    const res = await fetch('/api/templates/settings');
    if (!res.ok) return {};
    const data = await res.json();
    return (data.settings || {}) as Record<string, TemplateSettings>;
  } catch {
    return {};
  }
}

export async function apiSaveTemplateSettings(
  templateId: string,
  settings: TemplateSettings
): Promise<TemplateSettings | null> {
  try {
    const res = await fetch(
      `/api/templates/${encodeURIComponent(templateId)}/settings`,
      {
        method: 'PUT',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(settings),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return (data.settings || settings) as TemplateSettings;
  } catch {
    return null;
  }
}

export async function apiTrackMenuView(code: string): Promise<void> {
  if (!code) return;
  try {
    await fetch(`/api/analytics/${encodeURIComponent(code)}/view`, {
      method: 'POST',
      keepalive: true,
    });
  } catch {
    // Non-blocking analytics
  }
}

export async function apiTrackItemClick(
  code: string,
  item: { itemId: string; nameAr?: string; nameEn?: string }
): Promise<void> {
  if (!code || !item.itemId) return;
  try {
    await fetch(`/api/analytics/${encodeURIComponent(code)}/item-click`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(item),
    });
  } catch {
    // Non-blocking analytics
  }
}

export async function apiFetchMenuAnalytics(
  code: string
): Promise<MenuAnalyticsSummary | null> {
  if (!code) return null;
  try {
    const res = await fetch(
      `/api/analytics/${encodeURIComponent(code)}?_t=${Date.now()}`,
      {
        cache: 'no-store',
        headers: getAdminAuthHeaders(),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return (data.summary || null) as MenuAnalyticsSummary | null;
  } catch {
    return null;
  }
}

export async function apiSubmitOrder(payload: {
  menuId: string;
  shortCode: string;
  restaurantName: string;
  branchId?: string;
  deliveryZoneId?: string;
  discountCode?: string;
  customerName: string;
  customerPhone: string;
  secondaryPhone?: string;
  whatsappNumber?: string;
  landline?: string;
  customerAddress: string;
  customerLatitude?: number | null;
  customerLongitude?: number | null;
  orderType: OrderType;
  paymentMethod: OrderPaymentMethod;
  notes: string;
  whatsappUrl: string;
  items: Array<{
    itemId: string;
    sizeId?: string;
    quantity: number;
    notes?: string;
  }>;
}): Promise<{ ok: boolean; order?: MenuOrder; error?: string }> {
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر حفظ الطلب' };
    }
    return { ok: true, order: data.order as MenuOrder };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم أثناء حفظ الطلب' };
  }
}

export async function apiFetchOrderedSizeIds(): Promise<string[]> {
  try {
    const res = await fetch(`/api/product-sizes/ordered?_t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.sizeIds) ? (data.sizeIds as string[]) : [];
  } catch {
    return [];
  }
}

export async function apiFetchPublicDeliveryOptions(): Promise<{
  branches: BranchRecord[];
  zones: DeliveryZoneRecord[];
}> {
  try {
    const res = await fetch(`/api/delivery-options?_t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return { branches: [], zones: [] };
    const data = await res.json();
    return {
      branches: Array.isArray(data?.branches) ? (data.branches as BranchRecord[]) : [],
      zones: Array.isArray(data?.zones) ? (data.zones as DeliveryZoneRecord[]) : [],
    };
  } catch {
    return { branches: [], zones: [] };
  }
}

export async function apiFetchBranches(): Promise<BranchRecord[]> {
  try {
    const res = await fetch(`/api/branches?_t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.branches) ? (data.branches as BranchRecord[]) : [];
  } catch {
    return [];
  }
}

export async function apiSaveBranch(
  input: {
    id?: string;
    name: string;
    address: string;
    phone: string;
    googleMapsUrl?: string;
    latitude: number | null;
    longitude: number | null;
    isActive: boolean;
    sortOrder: number;
  }
): Promise<{ ok: boolean; branch?: BranchRecord; error?: string }> {
  try {
    const isEdit = Boolean(input.id);
    const res = await fetch(
      isEdit ? `/api/branches/${encodeURIComponent(input.id!)}` : '/api/branches',
      {
        method: isEdit ? 'PUT' : 'POST',
        credentials: 'include',
        headers: getAdminAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify(input),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر حفظ الفرع' };
    }
    return { ok: true, branch: data.branch as BranchRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiToggleBranch(
  id: string,
  isActive?: boolean
): Promise<{ ok: boolean; branch?: BranchRecord; error?: string }> {
  try {
    const res = await fetch(`/api/branches/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      }),
      body: JSON.stringify({ isActive }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر تحديث حالة الفرع' };
    }
    return { ok: true, branch: data.branch as BranchRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiDeleteBranch(id: string): Promise<{
  ok: boolean;
  blocked?: boolean;
  zonesCount?: number;
  ordersCount?: number;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/branches/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'X-Requested-With': 'XMLHttpRequest',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        blocked: Boolean(data?.blocked),
        zonesCount: data?.zonesCount,
        ordersCount: data?.ordersCount,
        error: data?.error || 'تعذر حذف الفرع',
      };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiFetchDeliveryZones(
  branchId?: string
): Promise<DeliveryZoneRecord[]> {
  try {
    const qs = branchId
      ? `branchId=${encodeURIComponent(branchId)}&_t=${Date.now()}`
      : `_t=${Date.now()}`;
    const res = await fetch(`/api/delivery-zones?${qs}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.zones) ? (data.zones as DeliveryZoneRecord[]) : [];
  } catch {
    return [];
  }
}

export async function apiSaveDeliveryZone(input: {
  id?: string;
  branchId: string;
  name: string;
  deliveryFee: number;
  estimatedMinutes: number;
  isActive: boolean;
  sortOrder: number;
}): Promise<{ ok: boolean; zone?: DeliveryZoneRecord; error?: string }> {
  try {
    const isEdit = Boolean(input.id);
    const res = await fetch(
      isEdit
        ? `/api/delivery-zones/${encodeURIComponent(input.id!)}`
        : '/api/delivery-zones',
      {
        method: isEdit ? 'PUT' : 'POST',
        credentials: 'include',
        headers: getAdminAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify(input),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر حفظ منطقة التوصيل' };
    }
    return { ok: true, zone: data.zone as DeliveryZoneRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiToggleDeliveryZone(
  id: string,
  isActive?: boolean
): Promise<{ ok: boolean; zone?: DeliveryZoneRecord; error?: string }> {
  try {
    const res = await fetch(`/api/delivery-zones/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      }),
      body: JSON.stringify({ isActive }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر تحديث حالة المنطقة' };
    }
    return { ok: true, zone: data.zone as DeliveryZoneRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiDeleteDeliveryZone(
  id: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/delivery-zones/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'X-Requested-With': 'XMLHttpRequest',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر حذف المنطقة' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiFetchOrders(): Promise<MenuOrder[]> {
  try {
    const res = await fetch(`/api/orders?_t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.orders) ? (data.orders as MenuOrder[]) : [];
  } catch {
    return [];
  }
}

export async function apiUpdateOrderStatus(
  orderId: string,
  status: OrderStatus
): Promise<boolean> {
  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      }),
      body: JSON.stringify({ status }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiValidateDiscountCode(params: {
  code: string;
  subtotal: number;
  branchId?: string;
}): Promise<{
  ok: boolean;
  applied?: AppliedDiscountInfo;
  reason?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/discount-codes/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data?.discountCode) {
      return {
        ok: false,
        reason: data?.reason,
        error: data?.error || 'كود الخصم غير صالح',
      };
    }
    return {
      ok: true,
      applied: {
        id: String(data.discountCode.id || ''),
        code: String(data.discountCode.code || ''),
        discountType: data.discountCode.discountType === 'fixed' ? 'fixed' : 'percent',
        discountValue: Number(data.discountCode.discountValue || 0),
        minOrderAmount:
          data.discountCode.minOrderAmount !== null &&
          data.discountCode.minOrderAmount !== undefined
            ? Number(data.discountCode.minOrderAmount)
            : null,
        maxDiscountAmount:
          data.discountCode.maxDiscountAmount !== null &&
          data.discountCode.maxDiscountAmount !== undefined
            ? Number(data.discountCode.maxDiscountAmount)
            : null,
        branchId: data.discountCode.branchId ? String(data.discountCode.branchId) : null,
        discountAmount: Number(data.discountAmount || 0),
      },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'تعذر الاتصال بالخادم للتحقق من الكود' };
  }
}

export async function apiFetchDiscountCodes(): Promise<DiscountCodeRecord[]> {
  try {
    const res = await fetch(`/api/discount-codes?_t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'include',
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.discountCodes)
      ? (data.discountCodes as DiscountCodeRecord[])
      : [];
  } catch {
    return [];
  }
}

export async function apiSaveDiscountCode(input: {
  id?: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  branchId: string | null;
  isActive: boolean;
}): Promise<{ ok: boolean; discountCode?: DiscountCodeRecord; error?: string }> {
  try {
    const isEdit = Boolean(input.id);
    const res = await fetch(
      isEdit
        ? `/api/discount-codes/${encodeURIComponent(input.id!)}`
        : '/api/discount-codes',
      {
        method: isEdit ? 'PUT' : 'POST',
        credentials: 'include',
        headers: getAdminAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify(input),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر حفظ كود الخصم' };
    }
    return { ok: true, discountCode: data.discountCode as DiscountCodeRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiToggleDiscountCode(
  id: string,
  isActive?: boolean
): Promise<{ ok: boolean; discountCode?: DiscountCodeRecord; error?: string }> {
  try {
    const res = await fetch(`/api/discount-codes/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      }),
      body: JSON.stringify({ isActive }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر تحديث حالة كود الخصم' };
    }
    return { ok: true, discountCode: data.discountCode as DiscountCodeRecord };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}

export async function apiDeleteDiscountCode(
  id: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/discount-codes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminAuthHeaders({
        'X-Requested-With': 'XMLHttpRequest',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'تعذر حذف كود الخصم' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'خطأ في الاتصال بالخادم' };
  }
}



