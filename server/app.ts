import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  authenticateAdminLogin,
  clearSessionCookie,
  extractCookieValue,
  getAdminAuthStatus,
  requireAdminAuth,
  setSessionCookie,
  setupInitialAdminPassword,
  updateAdminPassword,
} from './auth.js';
import {
  dismissBackupReminderFor7Days,
  generateSqlBackup,
  getBackupReminderStatus,
  restoreSqlBackup,
} from './backup.js';
import {
  dbCreateOrder,
  dbDeleteImageAndCloudinary,
  dbGetAllTemplateSettings,
  dbGetHealth,
  dbGetMenuAnalytics,
  dbGetMenuByShortCode,
  dbListMenus,
  dbListOrders,
  dbPermanentDeleteMenu,
  dbRestoreMenu,
  dbSaveTemplateSettings,
  dbTrackMenuAnalyticsEvent,
  dbTrashMenus,
  dbUpdateMenuStatus,
  dbUpdateOrderStatus,
  dbUpsertMenu,
  ensureMigrated,
  type ServerMenuStatus,
  type ServerOrderStatus,
} from './db.js';

function setNoStoreHeaders(res: express.Response) {
  res.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, proxy-revalidate'
  );
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
}

export function createApiRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '26mb' }));

  router.get('/health', async (_req, res) => {
    try {
      const health = await dbGetHealth();
      res.json(health);
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Health error' });
    }
  });

  // Admin Authentication Routes (Server-Side Verified — Owner Khaled)
  router.get('/admin/status', async (req, res) => {
    setNoStoreHeaders(res);
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const cookieToken = extractCookieValue(req, 'mm_admin_session');
      const status = await getAdminAuthStatus(token, cookieToken);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Auth status failed' });
    }
  });

  router.post('/admin/setup', async (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const name = String(req.body?.name || 'Khaled');
      const result = await setupInitialAdminPassword({ email, password, name });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      if (result.token) {
        setSessionCookie(req, res, result.token);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Setup failed' });
    }
  });

  router.post('/admin/login', async (req, res) => {
    try {
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const result = await authenticateAdminLogin({ email, password });
      if (!result.ok) {
        return res.status(result.statusCode || 401).json(result);
      }
      if (result.token) {
        setSessionCookie(req, res, result.token);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Login failed' });
    }
  });

  router.post('/admin/logout', (req, res) => {
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  router.post('/admin/password', requireAdminAuth, async (req, res) => {
    try {
      const password = String(req.body?.password || '');
      const result = await updateAdminPassword(password);
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Update failed' });
    }
  });

  // Turso Backup & Restore Routes (Admin Only)
  router.get('/backup/status', requireAdminAuth, async (_req, res) => {
    try {
      const status = await getBackupReminderStatus();
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to read backup status' });
    }
  });

  router.get('/backup/download', requireAdminAuth, async (_req, res) => {
    try {
      const dump = await generateSqlBackup();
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
      const result = await restoreSqlBackup(sql);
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

  router.post('/migrate', requireAdminAuth, async (_req, res) => {
    try {
      const result = await ensureMigrated();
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
        return res.status(404).json({ error: 'Menu not found' });
      }
      return res.json({ menu });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to fetch menu' });
    }
  });

  // Admin Menu & Template Management Endpoints
  router.get('/menus', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const data = await dbListMenus();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load menus' });
    }
  });

  router.post('/menus', requireAdminAuth, async (req, res) => {
    try {
      const saved = await dbUpsertMenu(req.body);
      res.json({ ok: true, menu: saved });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save menu' });
    }
  });

  router.put('/menus/:id', requireAdminAuth, async (req, res) => {
    try {
      const saved = await dbUpsertMenu({ ...req.body, id: req.params.id });
      res.json({ ok: true, menu: saved });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update menu' });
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

  router.post('/images/delete', requireAdminAuth, async (req, res) => {
    try {
      const publicId = String(req.body?.public_id || req.body?.publicId || '').trim();
      if (!publicId) {
        return res.status(400).json({ error: 'public_id is required' });
      }
      const result = await dbDeleteImageAndCloudinary(publicId);
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to delete image' });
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

  // Server-Side Gemini AI Translation Route (Menu Items AR <-> EN)
  router.post('/ai/translate', requireAdminAuth, async (req, res) => {
    try {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        return res.status(503).json({
          ok: false,
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const text = String(req.body?.text || '').trim();
      const sourceLang = req.body?.sourceLang === 'en' ? 'en' : 'ar';
      const targetLang = req.body?.targetLang === 'ar' ? 'ar' : 'en';
      const fieldType =
        req.body?.fieldType === 'description' ? 'dish description' : 'dish name';

      if (!text) {
        return res.status(400).json({ ok: false, error: 'Text is required' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const fromName = sourceLang === 'ar' ? 'Arabic' : 'English';
      const toName = targetLang === 'ar' ? 'Arabic' : 'English';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Translate this restaurant menu ${fieldType} from ${fromName} to natural, appetizing ${toName}. Keep it concise (if description, <= 95 characters). Input: "${text}"`,
        config: {
          systemInstruction:
            'You are an expert bilingual Arabic/English culinary menu translator for restaurants. Return only the clean translated text in JSON.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translatedText: {
                type: Type.STRING,
                description: `Natural ${toName} translation of the restaurant menu ${fieldType}.`,
              },
            },
            required: ['translatedText'],
          },
        },
      });

      const rawJson = (response.text || '{}').trim();
      const parsed = JSON.parse(rawJson) as { translatedText?: string };
      const translatedText = (parsed.translatedText || '').trim();
      if (!translatedText) {
        return res.status(502).json({
          ok: false,
          error: 'AI returned an empty translation',
        });
      }
      return res.json({ ok: true, translatedText });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'AI translation failed',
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
      const customerPhone = String(req.body?.customerPhone || '').trim();
      const customerAddress = String(req.body?.customerAddress || '').trim();
      const orderType = req.body?.orderType === 'pickup' ? 'pickup' : 'delivery';
      const paymentMethod =
        req.body?.paymentMethod === 'vodafone_cash' ||
        req.body?.paymentMethod === 'instapay'
          ? req.body.paymentMethod
          : 'cash';
      const notes = String(req.body?.notes || '').trim();
      const whatsappUrl = String(req.body?.whatsappUrl || '').trim();
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!customerName || !customerPhone) {
        return res.status(400).json({
          ok: false,
          error: 'Customer name and phone are required',
        });
      }
      if (orderType === 'delivery' && !customerAddress) {
        return res.status(400).json({
          ok: false,
          error: 'Delivery address is required',
        });
      }
      if (rawItems.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'Cart cannot be empty',
        });
      }

      const items = rawItems.map((it: any) => {
        const qty = Math.max(1, Math.min(99, Math.round(Number(it?.quantity || 1))));
        const price = Math.max(0, Number(it?.unitPrice || 0));
        return {
          itemId: String(it?.itemId || ''),
          nameAr: String(it?.nameAr || ''),
          nameEn: String(it?.nameEn || ''),
          quantity: qty,
          unitPrice: price,
          notes: typeof it?.notes === 'string' ? it.notes.trim().slice(0, 200) : '',
          lineTotal: Math.round(qty * price * 100) / 100,
        };
      });

      const subtotal = items.reduce((sum: number, it: any) => sum + it.lineTotal, 0);
      const deliveryFee =
        orderType === 'delivery'
          ? Math.max(0, Number(req.body?.deliveryFee || 0))
          : 0;
      const total = Math.round((subtotal + deliveryFee) * 100) / 100;
      const now = new Date().toISOString();
      const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
      const safeWaUrl =
        whatsappUrl.startsWith('https://wa.me/') ||
        whatsappUrl.startsWith('https://api.whatsapp.com/')
          ? whatsappUrl
          : '';

      const order = await dbCreateOrder({
        id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        orderNumber,
        menuId: menuId || shortCode || 'menu',
        shortCode: shortCode || menuId || 'menu',
        restaurantName: restaurantName || 'Restaurant',
        customerName: customerName.slice(0, 120),
        customerPhone: customerPhone.slice(0, 40),
        customerAddress: customerAddress.slice(0, 300),
        orderType,
        paymentMethod,
        notes: notes.slice(0, 400),
        subtotal,
        deliveryFee,
        total,
        status: 'new',
        items,
        whatsappUrl: safeWaUrl,
        createdAt: now,
        updatedAt: now,
      });

      return res.json({ ok: true, order });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to save order',
      });
    }
  });

  router.get('/orders', requireAdminAuth, async (_req, res) => {
    setNoStoreHeaders(res);
    try {
      const orders = await dbListOrders();
      return res.json({ ok: true, orders });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to load orders',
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
        return res.status(400).json({ ok: false, error: 'Invalid order status' });
      }
      const updated = await dbUpdateOrderStatus(
        req.params.id,
        statusRaw as ServerOrderStatus
      );
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Order not found' });
      }
      return res.json({ ok: true, status: statusRaw });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to update order status',
      });
    }
  });

  return router;
}

export function createBackendApp() {
  const app = express();
  app.use('/api', createApiRouter());
  return app;
}

