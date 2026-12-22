import {
  d1CountUsers,
  d1CreateBranch,
  d1CreateDeliveryZone,
  d1CreateDiscountCode,
  d1CreateOrder,
  d1DeleteBranch,
  d1DeleteDeliveryZone,
  d1DeleteDiscountCode,
  d1DeleteImage,
  d1GetAdminCredential,
  d1GetAllTemplateSettings,
  d1GetDiscountCodeByCode,
  d1GetMenuByShortCode,
  d1GetOrderedSizeIds,
  d1GetOwnerAdmin,
  d1GetPublicDeliveryOptions,
  d1GetSetting,
  d1ListBranches,
  d1ListDeliveryZones,
  d1ListDiscountCodes,
  d1ListMenus,
  d1ListOrders,
  d1PermanentDeleteMenu,
  d1ResolveOrderDeliverySelection,
  d1ResolveOrderItemsPricing,
  d1RestoreMenu,
  d1SaveTemplateSettings,
  d1SetAdminCredential,
  d1SetSetting,
  d1ToggleBranch,
  d1ToggleDeliveryZone,
  d1ToggleDiscountCode,
  d1TrashMenus,
  d1UpdateBranch,
  d1UpdateDeliveryZone,
  d1UpdateDiscountCode,
  d1UpdateMenuStatus,
  d1UpdateOrderStatus,
  d1UpsertMenu,
  d1UpsertOwnerAdmin,
  ensureD1Schema,
  isD1Configured,
  setCloudflareEnv,
  type CloudflareEnv,
} from './d1.js';
import { deleteMediaObject, isR2Configured } from './r2.js';

export type ServerMenuStatus = 'active' | 'paused' | 'closed';

const D1_NOT_CONFIGURED_ERROR =
  'Cloudflare D1 binding (DB) is not configured. Bind your D1 database as DB in Cloudflare Pages/Workers settings.';

function requireD1Configured(env?: CloudflareEnv): void {
  if (env) {
    setCloudflareEnv(env);
  }
  if (!isD1Configured(env)) {
    throw new Error(D1_NOT_CONFIGURED_ERROR);
  }
}

export function resolveServerMenuStatus(menu: any): ServerMenuStatus {
  if (
    menu?.menuStatus === 'active' ||
    menu?.menuStatus === 'paused' ||
    menu?.menuStatus === 'closed'
  ) {
    return menu.menuStatus;
  }
  return menu?.isActive === false ? 'closed' : 'active';
}

export async function ensureMigrated(env?: CloudflareEnv): Promise<{
  mode: 'd1';
  connected: boolean;
}> {
  requireD1Configured(env);
  await ensureD1Schema(env);
  return { mode: 'd1', connected: true };
}

export function extractImagesFromMenu(menu: any): Array<{
  id: string;
  menu_id: string;
  entity_type: string;
  entity_id: string;
  folder: string;
  secure_url: string;
  public_id: string;
  caption: string;
  slot: number | null;
}> {
  const menuId = menu.id || menu.shortCode || 'client-1';
  const list: Array<any> = [];

  if (menu.logoPublicId && menu.logo) {
    list.push({
      id: `logo-${menuId}`,
      menu_id: menuId,
      entity_type: 'avatar',
      entity_id: menuId,
      folder: 'avatars',
      secure_url: menu.logo,
      public_id: menu.logoPublicId,
      caption: 'Logo',
      slot: null,
    });
  }
  if (menu.brandBgImagePublicId && menu.brandBgImage) {
    list.push({
      id: `brand-bg-${menuId}`,
      menu_id: menuId,
      entity_type: 'brand_bg',
      entity_id: menuId,
      folder: 'uploads',
      secure_url: menu.brandBgImage,
      public_id: menu.brandBgImagePublicId,
      caption: 'Brand Background',
      slot: null,
    });
  }
  if (menu.menuBgImagePublicId && menu.menuBgImage) {
    list.push({
      id: `menu-bg-${menuId}`,
      menu_id: menuId,
      entity_type: 'menu_bg',
      entity_id: menuId,
      folder: 'uploads',
      secure_url: menu.menuBgImage,
      public_id: menu.menuBgImagePublicId,
      caption: 'Menu Background',
      slot: null,
    });
  }
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) {
      if (item.imagePublicId && item.image) {
        list.push({
          id: `prod-${item.id}`,
          menu_id: menuId,
          entity_type: 'product',
          entity_id: item.id,
          folder: 'products',
          secure_url: item.image,
          public_id: item.imagePublicId,
          caption: item.nameEn || item.nameAr || '',
          slot: null,
        });
      }
    }
  }
  for (const g of menu.galleryPhotos || []) {
    if (g.publicId && g.image) {
      list.push({
        id: `gal-${menuId}-${g.slot}`,
        menu_id: menuId,
        entity_type: 'gallery',
        entity_id: String(g.slot),
        folder: 'uploads',
        secure_url: g.image,
        public_id: g.publicId,
        caption: g.caption || '',
        slot: g.slot,
      });
    }
  }
  return list;
}

export async function dbGetHealth(env?: CloudflareEnv) {
  if (env) {
    setCloudflareEnv(env);
  }
  if (!isD1Configured(env)) {
    return {
      ok: false,
      dbMode: 'd1' as const,
      d1Configured: false,
      r2Configured: isR2Configured(env as { BUCKET?: any }),
      error: D1_NOT_CONFIGURED_ERROR,
    };
  }

  let connected = true;
  let error: string | undefined;
  try {
    const db = await ensureD1Schema(env);
    await db?.prepare('SELECT 1 AS ok').first();
  } catch (err: any) {
    connected = false;
    error = err?.message || 'Cloudflare D1 connection failed';
  }
  return {
    ok: connected,
    dbMode: 'd1' as const,
    d1Configured: true,
    r2Configured: isR2Configured(env as { BUCKET?: any }),
    error,
  };
}

export async function dbListMenus(): Promise<{
  menus: any[];
  trashed: Array<{ menu: any; deletedAt: number }>;
}> {
  requireD1Configured();
  return d1ListMenus();
}

export async function dbGetMenuByShortCode(
  shortCode: string
): Promise<any | null> {
  requireD1Configured();
  return d1GetMenuByShortCode(shortCode);
}

export async function dbUpdateMenuStatus(
  idOrCode: string,
  menuStatus: ServerMenuStatus,
  fallbackMenu?: any
): Promise<any | null> {
  requireD1Configured();
  const updated = await d1UpdateMenuStatus(idOrCode, menuStatus);
  if (updated) return updated;
  if (fallbackMenu) {
    return dbUpsertMenu({
      ...fallbackMenu,
      id: fallbackMenu.id || idOrCode,
      menuStatus,
      isActive: menuStatus === 'active',
    });
  }
  return null;
}

export async function dbUpsertMenu(menu: any): Promise<any> {
  requireD1Configured();
  const menuId = menu.id || menu.shortCode || `client-${Date.now()}`;
  const shortCode = menu.shortCode || menuId;
  const status = resolveServerMenuStatus(menu);
  const normalized = {
    ...menu,
    id: menuId,
    shortCode,
    menuStatus: status,
    isActive: status === 'active',
  };
  return d1UpsertMenu(normalized, extractImagesFromMenu(normalized));
}

export async function dbTrashMenus(menuIds: string[]): Promise<void> {
  if (menuIds.length === 0) return;
  requireD1Configured();
  await d1TrashMenus(menuIds);
}

export async function dbRestoreMenu(menuId: string): Promise<void> {
  requireD1Configured();
  await d1RestoreMenu(menuId);
}

export async function dbPermanentDeleteMenu(menuId: string): Promise<void> {
  requireD1Configured();
  await d1PermanentDeleteMenu(menuId);
}

export async function dbGetAllTemplateSettings(): Promise<Record<string, any>> {
  requireD1Configured();
  return d1GetAllTemplateSettings();
}

export async function dbSaveTemplateSettings(
  templateId: string,
  settings: any
): Promise<any> {
  requireD1Configured();
  const payload = {
    template_id: templateId,
    colors: settings.colors || {},
    fonts: settings.fonts || {},
    design: settings.design || {},
    layout_order: settings.layout_order || [],
    backgrounds: settings.backgrounds || {},
    updated_at: new Date().toISOString(),
  };
  return d1SaveTemplateSettings(templateId, payload);
}

export async function dbGetSiteSetting(key: string): Promise<string | null> {
  requireD1Configured();
  return d1GetSetting(key);
}

export async function dbSetSiteSetting(
  key: string,
  value: string
): Promise<void> {
  requireD1Configured();
  await d1SetSetting(key, value);
}

export async function dbGetAdminCredential(
  key: string,
  env?: CloudflareEnv
): Promise<string | null> {
  requireD1Configured(env);
  return d1GetAdminCredential(key);
}

export async function dbSetAdminCredential(
  key: string,
  value: string,
  env?: CloudflareEnv
): Promise<void> {
  requireD1Configured(env);
  await d1SetAdminCredential(key, value);
}

export async function dbDeleteMedia(publicId: string): Promise<{
  dbDeleted: boolean;
  r2Deleted: boolean;
  storageNote?: string;
}> {
  requireD1Configured();
  const dbDeleted = await d1DeleteImage(publicId);

  if (!publicId) {
    return { dbDeleted, r2Deleted: false, storageNote: 'No media key provided' };
  }

  try {
    const r2Deleted = await deleteMediaObject(publicId);
    return {
      dbDeleted,
      r2Deleted,
      storageNote: r2Deleted ? 'deleted' : 'not_found_or_external_url',
    };
  } catch (err: any) {
    return {
      dbDeleted,
      r2Deleted: false,
      storageNote: err?.message || 'R2 delete failed',
    };
  }
}

export interface ServerMenuAnalytics {
  menuKey: string;
  totalViews: number;
  totalItemClicks: number;
  itemClicks: Record<
    string,
    { itemId: string; nameAr: string; nameEn: string; clicks: number }
  >;
  dailyViews: Record<string, number>;
  updatedAt: string;
}

function normalizeAnalyticsKey(idOrCode: string): string {
  return idOrCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
}

function emptyAnalytics(menuKey: string): ServerMenuAnalytics {
  return {
    menuKey,
    totalViews: 0,
    totalItemClicks: 0,
    itemClicks: {},
    dailyViews: {},
    updatedAt: new Date().toISOString(),
  };
}

export async function dbGetMenuAnalytics(
  idOrCode: string
): Promise<ServerMenuAnalytics> {
  const safeKey = normalizeAnalyticsKey(idOrCode);
  if (!safeKey) return emptyAnalytics(idOrCode);
  const raw = await dbGetSiteSetting(`analytics:${safeKey}`);
  if (!raw) return emptyAnalytics(idOrCode);
  try {
    const parsed = JSON.parse(raw) as Partial<ServerMenuAnalytics>;
    return {
      menuKey: idOrCode,
      totalViews: Number(parsed.totalViews || 0),
      totalItemClicks: Number(parsed.totalItemClicks || 0),
      itemClicks:
        parsed.itemClicks && typeof parsed.itemClicks === 'object'
          ? parsed.itemClicks
          : {},
      dailyViews:
        parsed.dailyViews && typeof parsed.dailyViews === 'object'
          ? parsed.dailyViews
          : {},
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return emptyAnalytics(idOrCode);
  }
}

export async function dbTrackMenuAnalyticsEvent(
  idOrCode: string,
  event:
    | { type: 'view' }
    | { type: 'item_click'; itemId: string; nameAr?: string; nameEn?: string }
): Promise<ServerMenuAnalytics> {
  const safeKey = normalizeAnalyticsKey(idOrCode);
  const current = await dbGetMenuAnalytics(idOrCode);
  const today = new Date().toISOString().slice(0, 10);

  if (event.type === 'view') {
    current.totalViews += 1;
    current.dailyViews[today] = Number(current.dailyViews[today] || 0) + 1;
  } else if (event.type === 'item_click' && event.itemId) {
    const existing = current.itemClicks[event.itemId] || {
      itemId: event.itemId,
      nameAr: event.nameAr || '',
      nameEn: event.nameEn || '',
      clicks: 0,
    };
    existing.clicks += 1;
    if (event.nameAr) existing.nameAr = event.nameAr;
    if (event.nameEn) existing.nameEn = event.nameEn;
    current.itemClicks[event.itemId] = existing;
    current.totalItemClicks += 1;
  }

  current.updatedAt = new Date().toISOString();
  if (safeKey) {
    await dbSetSiteSetting(`analytics:${safeKey}`, JSON.stringify(current));
  }
  return current;
}

export interface ServerAdminRecord {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin';
  passwordHash: string;
}

export async function dbGetOwnerAdmin(
  env?: CloudflareEnv
): Promise<ServerAdminRecord | null> {
  requireD1Configured(env);
  return d1GetOwnerAdmin();
}

export async function dbCountUsers(env?: CloudflareEnv): Promise<number> {
  requireD1Configured(env);
  return d1CountUsers();
}

export async function dbUpsertOwnerAdmin(
  params: {
    email: string;
    name?: string;
    passwordHash: string;
  },
  env?: CloudflareEnv
): Promise<void> {
  requireD1Configured(env);
  const email = params.email.trim().toLowerCase();
  const name = (params.name || 'Admin').trim() || 'Admin';
  if (!email) return;

  await d1UpsertOwnerAdmin({
    email,
    name,
    passwordHash: params.passwordHash,
  });
}

export type ServerOrderStatus =
  | 'new'
  | 'confirmed'
  | 'preparing'
  | 'delivered'
  | 'cancelled';

export interface ServerOrderItemRecord {
  itemId: string;
  sizeId?: string;
  sizeName?: string;
  nameAr: string;
  nameEn: string;
  quantity: number;
  unitPrice: number;
  notes?: string;
  lineTotal: number;
}

export interface ServerOrderRecord {
  id: string;
  orderNumber: string;
  menuId: string;
  shortCode: string;
  restaurantName: string;
  branchId?: string;
  branchName?: string;
  deliveryZoneId?: string;
  deliveryZoneName?: string;
  discountCodeId?: string;
  discountCode?: string;
  discountAmount?: number;
  customerName: string;
  customerPhone: string;
  secondaryPhone?: string;
  whatsappNumber?: string;
  landline?: string;
  customerAddress: string;
  customerLatitude?: number | null;
  customerLongitude?: number | null;
  customerMapsUrl?: string;
  orderType: 'delivery' | 'pickup';
  paymentMethod: 'cash' | 'vodafone_cash' | 'instapay';
  notes: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: ServerOrderStatus;
  items: ServerOrderItemRecord[];
  whatsappUrl: string;
  createdAt: string;
  updatedAt: string;
}

export async function dbCreateOrder(
  order: ServerOrderRecord
): Promise<ServerOrderRecord> {
  requireD1Configured();
  return d1CreateOrder(order);
}

export async function dbListOrders(): Promise<ServerOrderRecord[]> {
  requireD1Configured();
  return d1ListOrders();
}

export async function dbUpdateOrderStatus(
  orderId: string,
  status: ServerOrderStatus
): Promise<boolean> {
  requireD1Configured();
  return d1UpdateOrderStatus(orderId, status);
}

export async function dbGetPublicDeliveryOptions() {
  requireD1Configured();
  return d1GetPublicDeliveryOptions();
}

export async function dbListBranches() {
  requireD1Configured();
  return d1ListBranches();
}

export async function dbCreateBranch(input: Parameters<typeof d1CreateBranch>[0]) {
  requireD1Configured();
  return d1CreateBranch(input);
}

export async function dbUpdateBranch(
  id: string,
  input: Parameters<typeof d1UpdateBranch>[1]
) {
  requireD1Configured();
  return d1UpdateBranch(id, input);
}

export async function dbToggleBranch(id: string, isActive?: boolean) {
  requireD1Configured();
  return d1ToggleBranch(id, isActive);
}

export async function dbDeleteBranch(id: string) {
  requireD1Configured();
  return d1DeleteBranch(id);
}

export async function dbListDeliveryZones(branchId?: string) {
  requireD1Configured();
  return d1ListDeliveryZones(branchId);
}

export async function dbCreateDeliveryZone(
  input: Parameters<typeof d1CreateDeliveryZone>[0]
) {
  requireD1Configured();
  return d1CreateDeliveryZone(input);
}

export async function dbUpdateDeliveryZone(
  id: string,
  input: Parameters<typeof d1UpdateDeliveryZone>[1]
) {
  requireD1Configured();
  return d1UpdateDeliveryZone(id, input);
}

export async function dbToggleDeliveryZone(id: string, isActive?: boolean) {
  requireD1Configured();
  return d1ToggleDeliveryZone(id, isActive);
}

export async function dbDeleteDeliveryZone(id: string) {
  requireD1Configured();
  return d1DeleteDeliveryZone(id);
}

export async function dbResolveOrderDeliverySelection(
  params: Parameters<typeof d1ResolveOrderDeliverySelection>[0]
) {
  requireD1Configured();
  return d1ResolveOrderDeliverySelection(params);
}

export async function dbListDiscountCodes() {
  requireD1Configured();
  return d1ListDiscountCodes();
}

export async function dbGetDiscountCodeByCode(code: string) {
  requireD1Configured();
  return d1GetDiscountCodeByCode(code);
}

export async function dbCreateDiscountCode(
  input: Parameters<typeof d1CreateDiscountCode>[0]
) {
  requireD1Configured();
  return d1CreateDiscountCode(input);
}

export async function dbUpdateDiscountCode(
  id: string,
  input: Parameters<typeof d1UpdateDiscountCode>[1]
) {
  requireD1Configured();
  return d1UpdateDiscountCode(id, input);
}

export async function dbToggleDiscountCode(id: string, isActive?: boolean) {
  requireD1Configured();
  return d1ToggleDiscountCode(id, isActive);
}

export async function dbDeleteDiscountCode(id: string) {
  requireD1Configured();
  return d1DeleteDiscountCode(id);
}

export async function dbGetOrderedSizeIds(): Promise<string[]> {
  requireD1Configured();
  return d1GetOrderedSizeIds();
}

export async function dbResolveOrderItemsPricing(
  params: Parameters<typeof d1ResolveOrderItemsPricing>[0]
) {
  requireD1Configured();
  return d1ResolveOrderItemsPricing(params);
}


