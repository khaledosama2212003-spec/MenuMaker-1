import fs from 'fs';
import path from 'path';
import {
  d1CountUsers,
  d1CreateOrder,
  d1DeleteImage,
  d1GetAdminCredential,
  d1GetAllTemplateSettings,
  d1GetMenuByShortCode,
  d1GetOwnerAdmin,
  d1GetSetting,
  d1ListMenus,
  d1ListOrders,
  d1PermanentDeleteMenu,
  d1RestoreMenu,
  d1SaveTemplateSettings,
  d1SetAdminCredential,
  d1SetSetting,
  d1TrashMenus,
  d1UpdateMenuStatus,
  d1UpdateOrderStatus,
  d1UpsertMenu,
  d1UpsertOwnerAdmin,
  ensureD1Schema,
  isD1Configured,
} from './d1.js';
import { deleteMediaObject, isR2Configured } from './r2.js';

export type ServerMenuStatus = 'active' | 'paused' | 'closed';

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

export async function ensureMigrated(): Promise<{
  mode: 'd1' | 'file';
  connected: boolean;
}> {
  if (isD1Configured()) {
    await ensureD1Schema();
    return { mode: 'd1', connected: true };
  }
  return { mode: 'file', connected: true };
}

// Local JSON file persistence fallback ONLY when Cloudflare D1 (env.DB) is not bound (e.g. local Vite preview)
interface LocalStoreShape {
  menus: Record<string, any>;
  trashed: Record<string, { menu: any; deletedAt: number }>;
  templateSettings: Record<string, any>;
  images: Record<string, any>;
  siteSettings: Record<string, string>;
  adminCredentials: Record<string, string>;
  users?: Array<{
    id: string;
    email: string;
    name: string;
    role: 'owner' | 'admin';
    passwordHash: string;
  }>;
  admins?: Array<{
    id: string;
    email: string;
    name: string;
    role: 'owner' | 'admin';
    passwordHash: string;
  }>;
  orders?: ServerOrderRecord[];
}

function getLocalStorePath(): string {
  const preferTmp = process.env.VERCEL === '1' || process.env.VERCEL === 'true';
  if (preferTmp) return '/tmp/menu_maker_db.json';
  const dir = path.resolve(process.cwd(), '.data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'menu_maker_db.json');
}

export function readLocalStore(): LocalStoreShape {
  try {
    const file = getLocalStorePath();
    if (!fs.existsSync(file)) {
      return {
        menus: {},
        trashed: {},
        templateSettings: {},
        images: {},
        siteSettings: {},
        adminCredentials: {},
        users: [],
        admins: [],
        orders: [],
      };
    }
    const raw = fs.readFileSync(file, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      menus: parsed.menus || {},
      trashed: parsed.trashed || {},
      templateSettings: parsed.templateSettings || {},
      images: parsed.images || {},
      siteSettings: parsed.siteSettings || {},
      adminCredentials: parsed.adminCredentials || {},
      users: Array.isArray(parsed.users) ? parsed.users : [],
      admins: Array.isArray(parsed.admins) ? parsed.admins : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    };
  } catch {
    return {
      menus: {},
      trashed: {},
      templateSettings: {},
      images: {},
      siteSettings: {},
      adminCredentials: {},
      users: [],
      admins: [],
      orders: [],
    };
  }
}

export function writeLocalStore(store: LocalStoreShape): void {
  try {
    const file = getLocalStorePath();
    fs.writeFileSync(file, JSON.stringify(store, null, 2), 'utf-8');
  } catch {
    // Ignore write failure on read-only FS
  }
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

export async function dbGetHealth() {
  if (isD1Configured()) {
    let connected = true;
    let error: string | undefined;
    try {
      const db = await ensureD1Schema();
      await db?.prepare('SELECT 1 AS ok').first();
    } catch (err: any) {
      connected = false;
      error = err?.message || 'Cloudflare D1 connection failed';
    }
    return {
      ok: connected,
      dbMode: 'd1' as const,
      d1Configured: true,
      r2Configured: isR2Configured(),
      error,
    };
  }

  return {
    ok: true,
    dbMode: 'file' as const,
    d1Configured: false,
    r2Configured: isR2Configured(),
  };
}

export async function dbListMenus(): Promise<{
  menus: any[];
  trashed: Array<{ menu: any; deletedAt: number }>;
}> {
  if (isD1Configured()) {
    return d1ListMenus();
  }
  const store = readLocalStore();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const trashed = Object.values(store.trashed).filter(
    (entry) => now - entry.deletedAt < sevenDaysMs
  );
  return {
    menus: Object.values(store.menus),
    trashed,
  };
}

export async function dbGetMenuByShortCode(
  shortCode: string
): Promise<any | null> {
  if (isD1Configured()) {
    return d1GetMenuByShortCode(shortCode);
  }
  const store = readLocalStore();
  const found =
    Object.values(store.menus).find((m) => m.shortCode === shortCode) || null;
  if (!found) return null;
  const status = resolveServerMenuStatus(found);
  return { ...found, menuStatus: status, isActive: status === 'active' };
}

export async function dbUpdateMenuStatus(
  idOrCode: string,
  menuStatus: ServerMenuStatus,
  fallbackMenu?: any
): Promise<any | null> {
  if (isD1Configured()) {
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

  const store = readLocalStore();
  const matchKey = Object.keys(store.menus).find(
    (k) => k === idOrCode || store.menus[k]?.shortCode === idOrCode
  );
  if (matchKey) {
    const next = {
      ...store.menus[matchKey],
      menuStatus,
      isActive: menuStatus === 'active',
    };
    store.menus[matchKey] = next;
    writeLocalStore(store);
    return next;
  }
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

  if (isD1Configured()) {
    return d1UpsertMenu(normalized, extractImagesFromMenu(normalized));
  }

  const store = readLocalStore();
  store.menus[menuId] = normalized;
  delete store.trashed[menuId];
  for (const img of extractImagesFromMenu(normalized)) {
    store.images[img.public_id] = img;
  }
  writeLocalStore(store);
  return normalized;
}

export async function dbTrashMenus(menuIds: string[]): Promise<void> {
  if (menuIds.length === 0) return;
  if (isD1Configured()) {
    await d1TrashMenus(menuIds);
    return;
  }
  const now = Date.now();
  const store = readLocalStore();
  for (const id of menuIds) {
    if (store.menus[id]) {
      store.trashed[id] = { menu: store.menus[id], deletedAt: now };
      delete store.menus[id];
    }
  }
  writeLocalStore(store);
}

export async function dbRestoreMenu(menuId: string): Promise<void> {
  if (isD1Configured()) {
    await d1RestoreMenu(menuId);
    return;
  }
  const store = readLocalStore();
  if (store.trashed[menuId]) {
    store.menus[menuId] = store.trashed[menuId].menu;
    delete store.trashed[menuId];
    writeLocalStore(store);
  }
}

export async function dbPermanentDeleteMenu(menuId: string): Promise<void> {
  if (isD1Configured()) {
    await d1PermanentDeleteMenu(menuId);
    return;
  }
  const store = readLocalStore();
  delete store.trashed[menuId];
  delete store.menus[menuId];
  writeLocalStore(store);
}

export async function dbGetAllTemplateSettings(): Promise<Record<string, any>> {
  if (isD1Configured()) {
    return d1GetAllTemplateSettings();
  }
  const store = readLocalStore();
  return store.templateSettings;
}

export async function dbSaveTemplateSettings(
  templateId: string,
  settings: any
): Promise<any> {
  const payload = {
    template_id: templateId,
    colors: settings.colors || {},
    fonts: settings.fonts || {},
    design: settings.design || {},
    layout_order: settings.layout_order || [],
    backgrounds: settings.backgrounds || {},
    updated_at: new Date().toISOString(),
  };

  if (isD1Configured()) {
    return d1SaveTemplateSettings(templateId, payload);
  }

  const store = readLocalStore();
  store.templateSettings[templateId] = payload;
  writeLocalStore(store);
  return payload;
}

export async function dbGetSiteSetting(key: string): Promise<string | null> {
  if (isD1Configured()) {
    return d1GetSetting(key);
  }
  const store = readLocalStore();
  return store.siteSettings[key] ?? null;
}

export async function dbSetSiteSetting(
  key: string,
  value: string
): Promise<void> {
  if (isD1Configured()) {
    await d1SetSetting(key, value);
    return;
  }
  const store = readLocalStore();
  store.siteSettings[key] = value;
  writeLocalStore(store);
}

export async function dbGetAdminCredential(key: string): Promise<string | null> {
  if (isD1Configured()) {
    return d1GetAdminCredential(key);
  }
  const store = readLocalStore();
  return store.adminCredentials[key] ?? null;
}

export async function dbSetAdminCredential(
  key: string,
  value: string
): Promise<void> {
  if (isD1Configured()) {
    await d1SetAdminCredential(key, value);
    return;
  }
  const store = readLocalStore();
  store.adminCredentials[key] = value;
  writeLocalStore(store);
}

export async function dbDeleteMedia(publicId: string): Promise<{
  dbDeleted: boolean;
  r2Deleted: boolean;
  storageNote?: string;
}> {
  let dbDeleted = false;
  if (isD1Configured()) {
    dbDeleted = await d1DeleteImage(publicId);
  } else {
    const store = readLocalStore();
    if (store.images[publicId]) {
      delete store.images[publicId];
      writeLocalStore(store);
      dbDeleted = true;
    }
  }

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

export async function dbGetOwnerAdmin(): Promise<ServerAdminRecord | null> {
  if (isD1Configured()) {
    return d1GetOwnerAdmin();
  }
  const store = readLocalStore();
  return (
    (store.users || []).find((a) => a.role === 'owner') ||
    (store.admins || []).find((a) => a.role === 'owner') ||
    null
  );
}

export async function dbCountUsers(): Promise<number> {
  if (isD1Configured()) {
    return d1CountUsers();
  }
  const store = readLocalStore();
  return Math.max((store.users || []).length, (store.admins || []).length);
}

export async function dbUpsertOwnerAdmin(params: {
  email: string;
  name?: string;
  passwordHash: string;
}): Promise<void> {
  const email = params.email.trim().toLowerCase();
  const name = (params.name || 'Admin').trim() || 'Admin';
  if (!email) return;

  if (isD1Configured()) {
    await d1UpsertOwnerAdmin({
      email,
      name,
      passwordHash: params.passwordHash,
    });
    return;
  }

  const store = readLocalStore();
  const upsertInList = (
    source: Array<{
      id: string;
      email: string;
      name: string;
      role: 'owner' | 'admin';
      passwordHash: string;
    }>
  ) => {
    const ownerIdx = source.findIndex((a) => a.role === 'owner');
    if (ownerIdx >= 0) {
      const ownerId = source[ownerIdx].id;
      return source
        .filter((a, i) => i === ownerIdx || a.email.toLowerCase() !== email)
        .map((a) =>
          a.id === ownerId
            ? {
                ...a,
                email,
                name,
                role: 'owner' as const,
                passwordHash: params.passwordHash || a.passwordHash,
              }
            : a
        );
    }
    const list = source.map((a) => ({
      ...a,
      role:
        a.email.toLowerCase() === email
          ? ('owner' as const)
          : ('admin' as const),
    }));
    const idx = list.findIndex((a) => a.email.toLowerCase() === email);
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        name,
        role: 'owner',
        passwordHash: params.passwordHash || list[idx].passwordHash,
      };
    } else {
      list.push({
        id: 'owner-admin',
        email,
        name,
        role: 'owner',
        passwordHash: params.passwordHash,
      });
    }
    return list;
  };
  store.admins = upsertInList(store.admins || []);
  store.users = upsertInList(store.users || []);
  writeLocalStore(store);
}

export type ServerOrderStatus =
  | 'new'
  | 'confirmed'
  | 'preparing'
  | 'delivered'
  | 'cancelled';

export interface ServerOrderItemRecord {
  itemId: string;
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
  customerName: string;
  customerPhone: string;
  customerAddress: string;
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
  if (isD1Configured()) {
    return d1CreateOrder(order);
  }
  const store = readLocalStore();
  store.orders = [order, ...(store.orders || [])].slice(0, 500);
  writeLocalStore(store);
  return order;
}

export async function dbListOrders(): Promise<ServerOrderRecord[]> {
  if (isD1Configured()) {
    return d1ListOrders();
  }
  const store = readLocalStore();
  return (store.orders || [])
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function dbUpdateOrderStatus(
  orderId: string,
  status: ServerOrderStatus
): Promise<boolean> {
  if (isD1Configured()) {
    return d1UpdateOrderStatus(orderId, status);
  }
  const store = readLocalStore();
  const list = store.orders || [];
  let found = false;
  store.orders = list.map((o) => {
    if (o.id === orderId || o.orderNumber === orderId) {
      found = true;
      return { ...o, status, updatedAt: new Date().toISOString() };
    }
    return o;
  });
  if (found) writeLocalStore(store);
  return found;
}
