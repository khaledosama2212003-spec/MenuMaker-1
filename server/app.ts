import express from 'express';
import {
  authenticateAdminLogin,
  clearSessionCookie,
  extractCookieValue,
  getAdminAuthStatus,
  requireAdminAuth,
  setSessionCookie,
  setupInitialAdminPassword,
  updateAdminAccount,
  updateAdminPassword,
} from './auth.js';
import {
  dismissBackupReminderFor7Days,
  generateSqlBackup,
  getBackupReminderStatus,
  restoreSqlBackup,
} from './backup.js';
import { setCloudflareEnv, setD1Database, type CloudflareEnv } from './d1.js';
import {
  dbCreateBranch,
  dbCreateDeliveryZone,
  dbCreateDiscountCode,
  dbCreateOrder,
  dbDeleteBranch,
  dbDeleteDeliveryZone,
  dbDeleteDiscountCode,
  dbDeleteMedia,
  dbGetAllTemplateSettings,
  dbGetDiscountCodeByCode,
  dbGetHealth,
  dbGetMenuAnalytics,
  dbGetMenuByShortCode,
  dbGetOrderedSizeIds,
  dbGetPublicDeliveryOptions,
  dbListBranches,
  dbListDeliveryZones,
  dbListDiscountCodes,
  dbListMenus,
  dbListOrders,
  dbPermanentDeleteMenu,
  dbResolveOrderDeliverySelection,
  dbResolveOrderItemsPricing,
  dbRestoreMenu,
  dbSaveTemplateSettings,
  dbToggleBranch,
  dbToggleDeliveryZone,
  dbToggleDiscountCode,
  dbTrackMenuAnalyticsEvent,
  dbTrashMenus,
  dbUpdateBranch,
  dbUpdateDeliveryZone,
  dbUpdateDiscountCode,
  dbUpdateMenuStatus,
  dbUpdateOrderStatus,
  dbUpsertMenu,
  ensureMigrated,
  type ServerMenuStatus,
  type ServerOrderStatus,
} from './db.js';
import {
  getMediaObject,
  putMediaObject,
  setR2Bucket,
  validateAndBuildMediaKey,
  type R2Bucket,
} from './r2.js';
import {
  buildOrderWhatsAppMessage,
  computeOrderTotals,
  evaluateDiscountCode,
  extractCoordsFromGoogleMapsUrl,
  normalizeDiscountCode,
  roundOrderAmount,
  validateDiscountCodePayload,
  validateEgyptCustomerCoordinates,
  validateEgyptianLandline,
  validateEgyptianMobile,
  validateGoogleMapsUrl,
  validateProductSizesPayload,
} from './validation.js';

function setNoStoreHeaders(res: express.Response) {
  res.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, proxy-revalidate'
  );
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
}

function getErrorStatus(err: unknown, fallback = 500): number {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (
    msg.includes('not configured') ||
    msg.includes('unavailable') ||
    msg.includes('غير مربوطة')
  ) {
    return 503;
  }
  return fallback;
}

function getReqEnv(req: express.Request): CloudflareEnv | undefined {
  return (
    (req as unknown as { cfEnv?: CloudflareEnv; env?: CloudflareEnv }).cfEnv ||
    (req as unknown as { env?: CloudflareEnv }).env
  );
}

export function createApiRouter(boundEnv?: CloudflareEnv) {
  const router = express.Router();
  router.use((req, _res, next) => {
    const reqEnv = (req as unknown as { env?: CloudflareEnv; cfEnv?: CloudflareEnv })
      .env || (req as unknown as { cfEnv?: CloudflareEnv }).cfEnv;
    const globalEnv = (globalThis as unknown as { __CF_ENV__?: CloudflareEnv }).__CF_ENV__;
    const effectiveEnv = reqEnv || boundEnv || globalEnv;
    if (effectiveEnv) {
      setCloudflareEnv(effectiveEnv);
      (req as unknown as { cfEnv?: CloudflareEnv }).cfEnv = effectiveEnv;
    }
    const d1 = effectiveEnv?.DB;
    if (d1) {
      setD1Database(d1);
    }
    const r2 = effectiveEnv?.BUCKET as R2Bucket | undefined;
    if (r2) {
      setR2Bucket(r2);
    }
    next();
  });
  router.use(express.json({ limit: '36mb' }));

  router.get('/health', async (req, res) => {
    try {
      const health = await dbGetHealth(getReqEnv(req));
      res.status(health.ok ? 200 : 503).json(health);
    } catch (err: any) {
      res.status(503).json({ ok: false, error: err?.message || 'Health error' });
    }
  });

  // Admin Authentication Routes (Server-Side Verified — Owner Admin)
  router.get('/admin/status', async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const cookieToken = extractCookieValue(req, 'mm_admin_session');
      const status = await getAdminAuthStatus(token, cookieToken, getReqEnv(req));
      res.json(status);
    } catch (err: any) {
      res
        .status(getErrorStatus(err))
        .json({ error: err?.message || 'Auth status failed' });
    }
  });

  router.post('/admin/setup', async (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const name = String(req.body?.name || 'Admin');
      const result = await setupInitialAdminPassword({
        email,
        password,
        name,
        env: getReqEnv(req),
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      if (result.token) {
        setSessionCookie(req, res, result.token);
      }
      return res.json(result);
    } catch (err: any) {
      return res
        .status(getErrorStatus(err))
        .json({ ok: false, error: err?.message || 'Setup failed' });
    }
  });

  router.post('/admin/login', async (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const result = await authenticateAdminLogin({
        email,
        password,
        env: getReqEnv(req),
      });
      if (!result.ok) {
        return res.status(result.statusCode || 401).json(result);
      }
      if (result.token) {
        setSessionCookie(req, res, result.token);
      }
      return res.json(result);
    } catch (err: any) {
      return res
        .status(getErrorStatus(err))
        .json({ ok: false, error: err?.message || 'Login failed' });
    }
  });

  router.post('/admin/logout', (req, res) => {
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  router.post('/admin/password', requireAdminAuth, async (req, res) => {
    try {
      const password = String(req.body?.password || '');
      const result = await updateAdminPassword(password, getReqEnv(req));
      if (!result.ok) {
        return res.status(400).json(result);
      }
      clearSessionCookie(req, res);
      return res.json({ ...result, loggedOut: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Update failed' });
    }
  });

  router.post('/admin/account', requireAdminAuth, async (req, res) => {
    try {
      const result = await updateAdminAccount({
        newEmail: typeof req.body?.newEmail === 'string' ? req.body.newEmail : '',
        currentPassword: String(req.body?.currentPassword || ''),
        newPassword: typeof req.body?.newPassword === 'string' ? req.body.newPassword : '',
        confirmPassword:
          typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '',
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      clearSessionCookie(req, res);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Account update failed' });
    }
  });

  // Cloudflare D1 Backup & Restore Routes (Admin Only)
  router.get('/backup/status', requireAdminAuth, async (_req, res) => {
    try {
      const status = await getBackupReminderStatus();
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to read backup status' });
    }
  });

  router.get('/backup/download', requireAdminAuth, async (req, res) => {
    try {
      const dump = await generateSqlBackup(getReqEnv(req));
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${dump.filename}"`
      );
      res.setHeader('X-Backup-Filename', dump.filename);
      res.setHeader('Cache-Control', 'no-store');
      res.send(dump.sql);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Backup generation failed' });
    }
  });

  router.post('/backup/restore', requireAdminAuth, async (req, res) => {
    try {
      const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
      if (!sql.trim()) {
        return res.status(400).json({ error: 'SQL backup content is required' });
      }
      const result = await restoreSqlBackup(sql, getReqEnv(req));
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        error: err?.message || 'Backup restore failed',
      });
    }
  });

  router.post('/backup/dismiss-reminder', requireAdminAuth, async (_req, res) => {
    try {
      const result = await dismissBackupReminderFor7Days();
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to dismiss reminder' });
    }
  });

  router.post('/migrate', requireAdminAuth, async (req, res) => {
    try {
      const result = await ensureMigrated(getReqEnv(req));
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Migration failed' });
    }
  });

  // Public Customer Menu Endpoint (strict no-store to prevent stale status cache)
  router.get('/menus/:code', async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const menu = await dbGetMenuByShortCode(req.params.code);
      if (!menu) {
        return res.status(404).json({ error: 'المنيو غير موجود' });
      }
      return res.json({ menu });
    } catch {
      return res.status(500).json({ error: 'تعذر تحميل المنيو حالياً' });
    }
  });

  // Admin Menu & Template Management Endpoints
  router.get('/menus', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const data = await dbListMenus();
      res.json(data);
    } catch {
      res.status(500).json({ error: 'تعذر تحميل قائمة المنيوهات حالياً' });
    }
  });

  const validateMenuItemsSizes = (menuPayload: any): { ok: true } | { ok: false; error: string } => {
    const categories = Array.isArray(menuPayload?.categories) ? menuPayload.categories : [];
    for (const cat of categories) {
      const items = Array.isArray(cat?.items) ? cat.items : [];
      for (const it of items) {
        if (it?.hasSizes) {
          const check = validateProductSizesPayload(true, it.sizes);
          if (!check.ok) {
            const label = String(it?.nameAr || it?.nameEn || '').trim();
            return {
              ok: false,
              error: label ? `الصنف "${label}": ${check.error}` : check.error,
            };
          }
        }
      }
    }
    return { ok: true };
  };

  router.get('/product-sizes/ordered', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const sizeIds = await dbGetOrderedSizeIds();
      return res.json({ ok: true, sizeIds });
    } catch (err: any) {
      const status = getErrorStatus(err);
      return res.status(status).json({
        ok: false,
        error: status === 500 ? 'تعذر فحص الأحجام المستخدمة في الطلبات' : (err?.message || 'تعذر فحص الأحجام المستخدمة في الطلبات'),
      });
    }
  });

  router.post('/menus', requireAdminAuth, async (req, res) => {
    try {
      const sizeCheck = validateMenuItemsSizes(req.body);
      if (!sizeCheck.ok) {
        return res.status(400).json({ ok: false, error: sizeCheck.error });
      }
      const saved = await dbUpsertMenu(req.body);
      res.json({ ok: true, menu: saved });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : getErrorStatus(err);
      res.status(status).json({ error: status === 500 ? 'تعذر حفظ المنيو حالياً' : (err?.message || 'Failed to save menu') });
    }
  });

  router.put('/menus/:id', requireAdminAuth, async (req, res) => {
    try {
      const sizeCheck = validateMenuItemsSizes(req.body);
      if (!sizeCheck.ok) {
        return res.status(400).json({ ok: false, error: sizeCheck.error });
      }
      const saved = await dbUpsertMenu({ ...req.body, id: req.params.id });
      res.json({ ok: true, menu: saved });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : getErrorStatus(err);
      res.status(status).json({ error: status === 500 ? 'تعذر تحديث المنيو حالياً' : (err?.message || 'Failed to update menu') });
    }
  });

  router.patch('/menus/:id/status', requireAdminAuth, async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const statusRaw = String(req.body?.menuStatus || '').trim();
      if (
        statusRaw !== 'active' &&
        statusRaw !== 'paused' &&
        statusRaw !== 'closed'
      ) {
        return res
          .status(400)
          .json({ error: 'Invalid menuStatus. Expected active, paused, or closed.' });
      }
      const updated = await dbUpdateMenuStatus(
        req.params.id,
        statusRaw as ServerMenuStatus,
        req.body?.menu
      );
      if (!updated) {
        return res.status(404).json({ error: 'Menu not found' });
      }
      return res.json({
        ok: true,
        menuStatus: statusRaw,
        isActive: statusRaw === 'active',
        menu: updated,
      });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to update menu status' });
    }
  });

  router.post('/menus/trash', requireAdminAuth, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      await dbTrashMenus(ids);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to trash menus' });
    }
  });

  router.post('/menus/:id/restore', requireAdminAuth, async (req, res) => {
    try {
      await dbRestoreMenu(req.params.id);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to restore menu' });
    }
  });

  router.delete('/menus/:id', requireAdminAuth, async (req, res) => {
    try {
      await dbPermanentDeleteMenu(req.params.id);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete menu' });
    }
  });

  // Cloudflare R2 Media Routes (binding: env.BUCKET)
  router.post('/media/upload', requireAdminAuth, async (req, res) => {
    try {
      const dataUrl = String(req.body?.dataUrl || '').trim();
      const folder = String(req.body?.folder || 'uploads').trim().toLowerCase();
      const filenameHint = String(req.body?.filename || 'media').trim();
      const explicitMime = String(req.body?.contentType || '').trim().toLowerCase();

      const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/s);
      if (!match) {
        return res.status(400).json({ ok: false, error: 'صيغة الصورة غير صالحة' });
      }
      const mimeType = explicitMime || match[1].toLowerCase();
      const buffer = Buffer.from(match[2], 'base64');

      const validated = validateAndBuildMediaKey({
        folder,
        mimeType,
        filenameHint,
        byteLength: buffer.byteLength,
      });
      if (!validated.ok) {
        return res.status(400).json({ ok: false, error: validated.error });
      }

      const stored = await putMediaObject(
        validated.key,
        new Uint8Array(buffer),
        validated.contentType
      );
      const url = `/api/media/${stored.key}`;
      return res.json({
        ok: true,
        secure_url: url,
        optimized_url: url,
        public_id: stored.key,
        folder: validated.folder,
        bytes: buffer.byteLength,
        contentType: validated.contentType,
        storage: stored.storage,
      });
    } catch (err: any) {
      const status = getErrorStatus(err);
      return res.status(status).json({
        ok: false,
        error: status === 500 ? 'تعذر رفع الصورة حالياً — حاول مرة أخرى' : (err?.message || 'تعذر رفع الصورة'),
      });
    }
  });

  router.get('/media/:folder/:filename', async (req, res) => {
    try {
      const media = await getMediaObject(req.params.folder, req.params.filename);
      if (!media) {
        return res.status(404).json({ error: 'الملف غير موجود' });
      }
      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(media.bytes);
    } catch (err: any) {
      const status = getErrorStatus(err);
      return res
        .status(status)
        .json({ error: status === 500 ? 'تعذر قراءة الملف حالياً' : (err?.message || 'تعذر قراءة الملف') });
    }
  });

  router.post('/images/delete', requireAdminAuth, async (req, res) => {
    try {
      const publicId = String(req.body?.public_id || req.body?.publicId || '').trim();
      if (!publicId) {
        return res.status(400).json({ error: 'public_id is required' });
      }
      const result = await dbDeleteMedia(publicId);
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      const status = getErrorStatus(err);
      return res
        .status(status)
        .json({ error: status === 500 ? 'تعذر حذف الصورة حالياً' : (err?.message || 'تعذر حذف الصورة') });
    }
  });

  router.get('/templates/settings', async (_req, res) => {
    try {
      const settings = await dbGetAllTemplateSettings();
      res.json({ settings });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load template settings' });
    }
  });

  router.put('/templates/:templateId/settings', requireAdminAuth, async (req, res) => {
    try {
      const saved = await dbSaveTemplateSettings(req.params.templateId, req.body || {});
      res.json({ ok: true, settings: saved });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save template settings' });
    }
  });

  // Public Menu Analytics Tracking + Admin Analytics Readout
  router.post('/analytics/:code/view', async (req, res) => {
    try {
      const code = String(req.params.code || '').trim();
      if (!code) {
        return res.status(400).json({ error: 'Menu code is required' });
      }
      const summary = await dbTrackMenuAnalyticsEvent(code, { type: 'view' });
      return res.json({ ok: true, summary });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to track view' });
    }
  });

  router.post('/analytics/:code/item-click', async (req, res) => {
    try {
      const code = String(req.params.code || '').trim();
      const itemId = String(req.body?.itemId || '').trim();
      if (!code || !itemId) {
        return res
          .status(400)
          .json({ error: 'Menu code and itemId are required' });
      }
      const summary = await dbTrackMenuAnalyticsEvent(code, {
        type: 'item_click',
        itemId,
        nameAr: typeof req.body?.nameAr === 'string' ? req.body.nameAr : '',
        nameEn: typeof req.body?.nameEn === 'string' ? req.body.nameEn : '',
      });
      return res.json({ ok: true, summary });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to track click' });
    }
  });

  router.get('/analytics/:code', requireAdminAuth, async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const code = String(req.params.code || '').trim();
      if (!code) {
        return res.status(400).json({ error: 'Menu code is required' });
      }
      const summary = await dbGetMenuAnalytics(code);
      return res.json({ ok: true, summary });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to load analytics' });
    }
  });

  // Public Delivery Options & Admin Branches / Delivery Zones CRUD
  const parseCoord = (raw: unknown, min: number, max: number): number | null | 'invalid' => {
    if (raw === null || raw === undefined || String(raw).trim() === '') return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < min || num > max) return 'invalid';
    return num;
  };

  router.get('/delivery-options', async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const options = await dbGetPublicDeliveryOptions();
      return res.json({ ok: true, ...options });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to load delivery options',
      });
    }
  });

  router.get('/branches', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const branches = await dbListBranches();
      return res.json({ ok: true, branches });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to load branches',
      });
    }
  });

  router.post('/branches', requireAdminAuth, async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      const address = String(req.body?.address || '').trim();
      const phone = String(req.body?.phone || '').trim();
      const mapsCheck = validateGoogleMapsUrl(req.body?.googleMapsUrl);
      if (!mapsCheck.ok) {
        return res.status(400).json({ ok: false, error: mapsCheck.error });
      }
      let lat = parseCoord(req.body?.latitude, -90, 90);
      let lng = parseCoord(req.body?.longitude, -180, 180);
      if (!name) {
        return res.status(400).json({ ok: false, error: 'اسم الفرع مطلوب' });
      }
      if (lat === 'invalid' || lng === 'invalid') {
        return res.status(400).json({ ok: false, error: 'إحداثيات خط العرض أو الطول غير صالحة' });
      }
      if ((lat === null) !== (lng === null)) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال خط العرض وخط الطول معاً أو تركهما فارغين',
        });
      }
      if (lat === null && lng === null && mapsCheck.url) {
        const extracted = extractCoordsFromGoogleMapsUrl(mapsCheck.url);
        if (extracted) {
          lat = extracted.latitude;
          lng = extracted.longitude;
        }
      }
      const sortOrder = Number.isFinite(Number(req.body?.sortOrder))
        ? Math.round(Number(req.body.sortOrder))
        : 0;
      const branch = await dbCreateBranch({
        name,
        address,
        phone,
        googleMapsUrl: mapsCheck.url,
        latitude: lat,
        longitude: lng,
        isActive: req.body?.isActive !== false,
        sortOrder,
      });
      return res.json({ ok: true, branch });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to create branch',
      });
    }
  });

  router.put('/branches/:id', requireAdminAuth, async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      const address = String(req.body?.address || '').trim();
      const phone = String(req.body?.phone || '').trim();
      const mapsCheck = validateGoogleMapsUrl(req.body?.googleMapsUrl);
      if (!mapsCheck.ok) {
        return res.status(400).json({ ok: false, error: mapsCheck.error });
      }
      let lat = parseCoord(req.body?.latitude, -90, 90);
      let lng = parseCoord(req.body?.longitude, -180, 180);
      if (!name) {
        return res.status(400).json({ ok: false, error: 'اسم الفرع مطلوب' });
      }
      if (lat === 'invalid' || lng === 'invalid') {
        return res.status(400).json({ ok: false, error: 'إحداثيات خط العرض أو الطول غير صالحة' });
      }
      if ((lat === null) !== (lng === null)) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال خط العرض وخط الطول معاً أو تركهما فارغين',
        });
      }
      if (lat === null && lng === null && mapsCheck.url) {
        const extracted = extractCoordsFromGoogleMapsUrl(mapsCheck.url);
        if (extracted) {
          lat = extracted.latitude;
          lng = extracted.longitude;
        }
      }
      const sortOrder = Number.isFinite(Number(req.body?.sortOrder))
        ? Math.round(Number(req.body.sortOrder))
        : 0;
      const branch = await dbUpdateBranch(req.params.id, {
        name,
        address,
        phone,
        googleMapsUrl: mapsCheck.url,
        latitude: lat,
        longitude: lng,
        isActive: req.body?.isActive !== false,
        sortOrder,
      });
      if (!branch) {
        return res.status(404).json({ ok: false, error: 'الفرع غير موجود' });
      }
      return res.json({ ok: true, branch });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to update branch',
      });
    }
  });

  router.patch('/branches/:id/toggle', requireAdminAuth, async (req, res) => {
    try {
      const isActive =
        typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
      const branch = await dbToggleBranch(req.params.id, isActive);
      if (!branch) {
        return res.status(404).json({ ok: false, error: 'الفرع غير موجود' });
      }
      return res.json({ ok: true, branch });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to toggle branch',
      });
    }
  });

  router.delete('/branches/:id', requireAdminAuth, async (req, res) => {
    try {
      const result = await dbDeleteBranch(req.params.id);
      if (result.notFound) {
        return res.status(404).json({ ok: false, error: 'الفرع غير موجود' });
      }
      if (result.blocked) {
        return res.status(409).json({
          ok: false,
          blocked: true,
          zonesCount: result.zonesCount,
          ordersCount: result.ordersCount,
          error:
            'لا يمكن حذف هذا الفرع لوجود مناطق توصيل أو طلبات مرتبطة به. يمكنك إيقاف الفرع بدلاً من حذفه.',
        });
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to delete branch',
      });
    }
  });

  router.get('/delivery-zones', requireAdminAuth, async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : '';
      const zones = await dbListDeliveryZones(branchId || undefined);
      return res.json({ ok: true, zones });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to load delivery zones',
      });
    }
  });

  router.post('/delivery-zones', requireAdminAuth, async (req, res) => {
    try {
      const branchId = String(req.body?.branchId || '').trim();
      const name = String(req.body?.name || '').trim();
      const deliveryFeeNum = Number(req.body?.deliveryFee ?? 0);
      const estMinutesNum = Number(req.body?.estimatedMinutes ?? 30);
      if (!branchId) {
        return res.status(400).json({ ok: false, error: 'يرجى اختيار الفرع التابع له المنطقة' });
      }
      if (!name) {
        return res.status(400).json({ ok: false, error: 'اسم منطقة التوصيل مطلوب' });
      }
      if (!Number.isFinite(deliveryFeeNum) || deliveryFeeNum < 0) {
        return res.status(400).json({ ok: false, error: 'سعر التوصيل غير صالح' });
      }
      if (!Number.isFinite(estMinutesNum) || estMinutesNum < 0) {
        return res.status(400).json({ ok: false, error: 'وقت التوصيل المتوقع غير صالح' });
      }
      const sortOrder = Number.isFinite(Number(req.body?.sortOrder))
        ? Math.round(Number(req.body.sortOrder))
        : 0;
      const result = await dbCreateDeliveryZone({
        branchId,
        name,
        deliveryFee: Math.round(deliveryFeeNum * 100) / 100,
        estimatedMinutes: Math.round(estMinutesNum),
        isActive: req.body?.isActive !== false,
        sortOrder,
      });
      if ('error' in result && result.error) {
        return res.status(400).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, zone: result.zone });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to create delivery zone',
      });
    }
  });

  router.put('/delivery-zones/:id', requireAdminAuth, async (req, res) => {
    try {
      const branchId = String(req.body?.branchId || '').trim();
      const name = String(req.body?.name || '').trim();
      const deliveryFeeNum = Number(req.body?.deliveryFee ?? 0);
      const estMinutesNum = Number(req.body?.estimatedMinutes ?? 30);
      if (!branchId) {
        return res.status(400).json({ ok: false, error: 'يرجى اختيار الفرع التابع له المنطقة' });
      }
      if (!name) {
        return res.status(400).json({ ok: false, error: 'اسم منطقة التوصيل مطلوب' });
      }
      if (!Number.isFinite(deliveryFeeNum) || deliveryFeeNum < 0) {
        return res.status(400).json({ ok: false, error: 'سعر التوصيل غير صالح' });
      }
      if (!Number.isFinite(estMinutesNum) || estMinutesNum < 0) {
        return res.status(400).json({ ok: false, error: 'وقت التوصيل المتوقع غير صالح' });
      }
      const sortOrder = Number.isFinite(Number(req.body?.sortOrder))
        ? Math.round(Number(req.body.sortOrder))
        : 0;
      const result = await dbUpdateDeliveryZone(req.params.id, {
        branchId,
        name,
        deliveryFee: Math.round(deliveryFeeNum * 100) / 100,
        estimatedMinutes: Math.round(estMinutesNum),
        isActive: req.body?.isActive !== false,
        sortOrder,
      });
      if ('notFound' in result && result.notFound) {
        return res.status(404).json({ ok: false, error: 'منطقة التوصيل غير موجودة' });
      }
      if ('error' in result && result.error) {
        return res.status(400).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, zone: result.zone });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to update delivery zone',
      });
    }
  });

  router.patch('/delivery-zones/:id/toggle', requireAdminAuth, async (req, res) => {
    try {
      const isActive =
        typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
      const zone = await dbToggleDeliveryZone(req.params.id, isActive);
      if (!zone) {
        return res.status(404).json({ ok: false, error: 'منطقة التوصيل غير موجودة' });
      }
      return res.json({ ok: true, zone });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to toggle delivery zone',
      });
    }
  });

  router.delete('/delivery-zones/:id', requireAdminAuth, async (req, res) => {
    try {
      const deleted = await dbDeleteDeliveryZone(req.params.id);
      if (!deleted) {
        return res.status(404).json({ ok: false, error: 'منطقة التوصيل غير موجودة' });
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'Failed to delete delivery zone',
      });
    }
  });

  // Discount Codes (Public validation + Admin CRUD)
  router.post('/discount-codes/validate', async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const code = normalizeDiscountCode(req.body?.code);
      if (!code) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال كود الخصم' });
      }
      const subtotalNum = Number(req.body?.subtotal ?? 0);
      if (!Number.isFinite(subtotalNum) || subtotalNum < 0) {
        return res.status(400).json({ ok: false, error: 'مجموع الطلب غير صالح' });
      }
      const branchId = String(req.body?.branchId || '').trim();

      const dc = await dbGetDiscountCodeByCode(code);
      if (!dc) {
        return res.status(400).json({
          ok: false,
          reason: 'not_found',
          error: 'كود الخصم غير صحيح أو غير موجود',
        });
      }

      const evalRes = evaluateDiscountCode(dc, {
        subtotal: subtotalNum,
        branchId,
      });
      if (!evalRes.ok) {
        return res.status(400).json({
          ok: false,
          reason: evalRes.reason,
          error: evalRes.error,
        });
      }

      const cleanSubtotal = Math.max(0, Math.round(subtotalNum * 100) / 100);
      return res.json({
        ok: true,
        discountCode: {
          id: dc.id,
          code: dc.code,
          discountType: dc.discountType,
          discountValue: dc.discountValue,
          minOrderAmount: dc.minOrderAmount,
          maxDiscountAmount: dc.maxDiscountAmount,
          branchId: dc.branchId,
        },
        discountAmount: evalRes.discountAmount,
        subtotal: cleanSubtotal,
        totalAfterDiscount: Math.max(
          0,
          Math.round((cleanSubtotal - evalRes.discountAmount) * 100) / 100
        ),
      });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'تعذر التحقق من كود الخصم',
      });
    }
  });

  router.get('/discount-codes', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const discountCodes = await dbListDiscountCodes();
      return res.json({ ok: true, discountCodes });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'تعذر تحميل أكواد الخصم',
      });
    }
  });

  router.post('/discount-codes', requireAdminAuth, async (req, res) => {
    try {
      const check = validateDiscountCodePayload({
        code: req.body?.code,
        discountType: req.body?.discountType,
        discountValue: req.body?.discountValue,
        minOrderAmount: req.body?.minOrderAmount,
        maxDiscountAmount: req.body?.maxDiscountAmount,
        usageLimit: req.body?.usageLimit,
        startsAt: req.body?.startsAt,
        expiresAt: req.body?.expiresAt,
        branchId: req.body?.branchId,
        isActive: req.body?.isActive,
      });
      if (!check.ok) {
        return res.status(400).json({ ok: false, error: check.error });
      }
      const result = await dbCreateDiscountCode(check.data);
      if ('duplicate' in result && result.duplicate) {
        return res.status(409).json({ ok: false, error: result.error });
      }
      if ('error' in result && result.error) {
        return res.status(400).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, discountCode: result.discountCode });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('unique')) {
        return res.status(409).json({
          ok: false,
          error: 'كود الخصم موجود بالفعل، يرجى اختيار كود آخر',
        });
      }
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: msg || 'تعذر إنشاء كود الخصم',
      });
    }
  });

  router.put('/discount-codes/:id', requireAdminAuth, async (req, res) => {
    try {
      const check = validateDiscountCodePayload({
        code: req.body?.code,
        discountType: req.body?.discountType,
        discountValue: req.body?.discountValue,
        minOrderAmount: req.body?.minOrderAmount,
        maxDiscountAmount: req.body?.maxDiscountAmount,
        usageLimit: req.body?.usageLimit,
        startsAt: req.body?.startsAt,
        expiresAt: req.body?.expiresAt,
        branchId: req.body?.branchId,
        isActive: req.body?.isActive,
      });
      if (!check.ok) {
        return res.status(400).json({ ok: false, error: check.error });
      }
      const result = await dbUpdateDiscountCode(req.params.id, check.data);
      if ('notFound' in result && result.notFound) {
        return res.status(404).json({ ok: false, error: 'كود الخصم غير موجود' });
      }
      if ('duplicate' in result && result.duplicate) {
        return res.status(409).json({ ok: false, error: result.error });
      }
      if ('error' in result && result.error) {
        return res.status(400).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, discountCode: result.discountCode });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('unique')) {
        return res.status(409).json({
          ok: false,
          error: 'كود الخصم موجود بالفعل، يرجى اختيار كود آخر',
        });
      }
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: msg || 'تعذر تعديل كود الخصم',
      });
    }
  });

  router.patch('/discount-codes/:id/toggle', requireAdminAuth, async (req, res) => {
    try {
      const isActive =
        typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
      const discountCode = await dbToggleDiscountCode(req.params.id, isActive);
      if (!discountCode) {
        return res.status(404).json({ ok: false, error: 'كود الخصم غير موجود' });
      }
      return res.json({ ok: true, discountCode });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'تعذر تغيير حالة كود الخصم',
      });
    }
  });

  router.delete('/discount-codes/:id', requireAdminAuth, async (req, res) => {
    try {
      const deleted = await dbDeleteDiscountCode(req.params.id);
      if (!deleted) {
        return res.status(404).json({ ok: false, error: 'كود الخصم غير موجود' });
      }
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(getErrorStatus(err)).json({
        ok: false,
        error: err?.message || 'تعذر حذف كود الخصم',
      });
    }
  });

  // WhatsApp Customer Orders + Owner Order Management
  router.post('/orders', async (req, res) => {
    try {
      const shortCode = String(req.body?.shortCode || '').trim();
      const menuId = String(req.body?.menuId || '').trim();
      const restaurantName = String(req.body?.restaurantName || '').trim();
      const customerName = String(req.body?.customerName || '').trim();
      const customerAddress = String(req.body?.customerAddress || '').trim();
      const orderType = req.body?.orderType === 'pickup' ? 'pickup' : 'delivery';
      const requestedBranchId = String(req.body?.branchId || '').trim();
      const requestedZoneId = String(req.body?.deliveryZoneId || '').trim();
      const requestedDiscountCode = normalizeDiscountCode(req.body?.discountCode);
      const paymentMethod =
        req.body?.paymentMethod === 'vodafone_cash' ||
        req.body?.paymentMethod === 'instapay'
          ? req.body.paymentMethod
          : 'cash';
      const notes = String(req.body?.notes || '').trim();
      const whatsappUrl = String(req.body?.whatsappUrl || '').trim();
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!customerName) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى إدخال اسم العميل',
        });
      }

      const primaryPhoneCheck = validateEgyptianMobile(
        String(req.body?.customerPhone || ''),
        { required: true, labelAr: 'رقم الموبايل الأساسي' }
      );
      if (!primaryPhoneCheck.ok) {
        return res.status(400).json({ ok: false, error: primaryPhoneCheck.error });
      }

      const secondaryPhoneCheck = validateEgyptianMobile(
        String(req.body?.secondaryPhone || ''),
        { required: false, labelAr: 'رقم الهاتف الإضافي' }
      );
      if (!secondaryPhoneCheck.ok) {
        return res.status(400).json({ ok: false, error: secondaryPhoneCheck.error });
      }

      const whatsappCheck = validateEgyptianMobile(
        String(req.body?.whatsappNumber || ''),
        { required: false, labelAr: 'رقم الواتساب' }
      );
      if (!whatsappCheck.ok) {
        return res.status(400).json({ ok: false, error: whatsappCheck.error });
      }

      const landlineCheck = validateEgyptianLandline(
        String(req.body?.landline || '')
      );
      if (!landlineCheck.ok) {
        return res.status(400).json({ ok: false, error: landlineCheck.error });
      }

      const coordsCheck = validateEgyptCustomerCoordinates(
        req.body?.customerLatitude,
        req.body?.customerLongitude
      );
      if (!coordsCheck.ok) {
        return res.status(400).json({ ok: false, error: coordsCheck.error });
      }

      if (orderType === 'delivery' && !customerAddress) {
        return res.status(400).json({
          ok: false,
          error: 'يرجى كتابة عنوان التوصيل بالتفصيل',
        });
      }
      if (rawItems.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'السلة فارغة',
        });
      }

      const resolvedDelivery = await dbResolveOrderDeliverySelection({
        orderType,
        branchId: requestedBranchId,
        deliveryZoneId: requestedZoneId,
      });
      if (!resolvedDelivery.ok) {
        return res.status(400).json({
          ok: false,
          error: resolvedDelivery.error,
        });
      }

      // Never trust browser prices or size names: resolve strictly from D1 products & product_sizes
      const pricingRes = await dbResolveOrderItemsPricing({
        menuId: menuId || shortCode,
        shortCode: shortCode || menuId,
        rawItems: rawItems.map((it: any) => ({
          itemId: String(it?.itemId || '').trim(),
          sizeId: String(it?.sizeId || '').trim(),
          quantity: Number(it?.quantity),
          notes: typeof it?.notes === 'string' ? it.notes.trim().slice(0, 200) : '',
        })),
      });
      if (!pricingRes.ok) {
        return res.status(400).json({
          ok: false,
          error: pricingRes.error,
        });
      }
      const items = pricingRes.items;

      const subtotal = roundOrderAmount(
        items.reduce((sum, it) => sum + it.lineTotal, 0)
      );
      const rawDeliveryFee = resolvedDelivery.deliveryFee;

      // Never trust browser discount amounts: re-evaluate strictly on server from discount_codes table
      let resolvedDiscountCodeId = '';
      let resolvedDiscountCode = '';
      let resolvedDiscountAmount = 0;
      if (requestedDiscountCode) {
        const dcRecord = await dbGetDiscountCodeByCode(requestedDiscountCode);
        if (!dcRecord) {
          return res.status(400).json({
            ok: false,
            error: 'كود الخصم المستخدم غير صحيح أو تم حذفه — يرجى إزالة الكود وإعادة المحاولة',
          });
        }
        const dcCheck = evaluateDiscountCode(dcRecord, {
          subtotal,
          branchId: resolvedDelivery.branchId,
        });
        if (!dcCheck.ok) {
          return res.status(400).json({
            ok: false,
            error: `تعذر إتمام الطلب: ${dcCheck.error}`,
          });
        }
        resolvedDiscountCodeId = dcRecord.id;
        resolvedDiscountCode = dcRecord.code;
        resolvedDiscountAmount = dcCheck.discountAmount;
      }

      const totals = computeOrderTotals({
        subtotal,
        discountAmount: resolvedDiscountAmount,
        deliveryFee: rawDeliveryFee,
        orderType,
      });
      const now = new Date().toISOString();
      const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
      const waTargetMatch = whatsappUrl.match(/^https:\/\/wa\.me\/(\d+)/i);
      const safeRestName = restaurantName || 'Restaurant';
      const safeCustName = customerName.slice(0, 120);
      const safeAddress = customerAddress.slice(0, 300);
      const safeNotes = notes.slice(0, 400);
      let safeWaUrl = '';
      if (waTargetMatch?.[1]) {
        const authoritativeMsg = buildOrderWhatsAppMessage({
          orderId,
          restaurantName: safeRestName,
          customerName: safeCustName,
          customerPhone: primaryPhoneCheck.value,
          secondaryPhone: secondaryPhoneCheck.value,
          whatsappNumber: whatsappCheck.value,
          landline: landlineCheck.value,
          orderType,
          branchName: resolvedDelivery.branchName,
          deliveryZoneName: resolvedDelivery.deliveryZoneName,
          customerAddress: safeAddress,
          customerMapsUrl: coordsCheck.mapsUrl,
          paymentMethod,
          items,
          subtotal: totals.subtotal,
          discountCode: resolvedDiscountCode,
          discountAmount: totals.discountAmount,
          deliveryFee: totals.deliveryFee,
          total: totals.total,
          orderNotes: safeNotes,
          lang: 'ar',
        });
        safeWaUrl = `https://wa.me/${waTargetMatch[1]}?text=${encodeURIComponent(authoritativeMsg)}`;
      }

      const order = await dbCreateOrder({
        id: orderId,
        orderNumber,
        menuId: menuId || shortCode || 'menu',
        shortCode: shortCode || menuId || 'menu',
        restaurantName: safeRestName,
        branchId: resolvedDelivery.branchId,
        branchName: resolvedDelivery.branchName,
        deliveryZoneId: resolvedDelivery.deliveryZoneId,
        deliveryZoneName: resolvedDelivery.deliveryZoneName,
        discountCodeId: resolvedDiscountCodeId,
        discountCode: resolvedDiscountCode,
        discountAmount: totals.discountAmount,
        customerName: safeCustName,
        customerPhone: primaryPhoneCheck.value,
        secondaryPhone: secondaryPhoneCheck.value,
        whatsappNumber: whatsappCheck.value,
        landline: landlineCheck.value,
        customerAddress: safeAddress,
        customerLatitude: coordsCheck.latitude,
        customerLongitude: coordsCheck.longitude,
        customerMapsUrl: coordsCheck.mapsUrl,
        orderType,
        paymentMethod,
        notes: safeNotes,
        subtotal: totals.subtotal,
        deliveryFee: totals.deliveryFee,
        total: totals.total,
        status: 'new',
        items,
        whatsappUrl: safeWaUrl,
        createdAt: now,
        updatedAt: now,
      });

      return res.json({ ok: true, order });
    } catch (err: any) {
      const status =
        typeof err?.statusCode === 'number'
          ? err.statusCode
          : getErrorStatus(err);
      return res.status(status).json({
        ok: false,
        error: status === 500 ? 'تعذر حفظ الطلب حالياً — يرجى المحاولة مرة أخرى' : (err?.message || 'تعذر حفظ الطلب'),
      });
    }
  });

  router.get('/orders', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const orders = await dbListOrders();
      return res.json({ ok: true, orders });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'تعذر تحميل الطلبات حالياً',
      });
    }
  });

  router.patch('/orders/:id/status', requireAdminAuth, async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const statusRaw = String(req.body?.status || '').trim();
      const allowed: ServerOrderStatus[] = [
        'new',
        'confirmed',
        'preparing',
        'delivered',
        'cancelled',
      ];
      if (!allowed.includes(statusRaw as ServerOrderStatus)) {
        return res.status(400).json({ ok: false, error: 'حالة الطلب غير صالحة' });
      }
      const updated = await dbUpdateOrderStatus(
        req.params.id,
        statusRaw as ServerOrderStatus
      );
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'الطلب غير موجود' });
      }
      return res.json({ ok: true, status: statusRaw });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'تعذر تحديث حالة الطلب حالياً',
      });
    }
  });

  return router;
}

export function createBackendApp(boundEnv?: CloudflareEnv) {
  const app = express();
  app.use('/api', createApiRouter(boundEnv));
  return app;
}

