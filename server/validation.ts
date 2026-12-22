// ── Digits & Phone Helpers ─────────────────────────────────────────────────

export function toEnglishDigits(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function sanitizeEgyptianMobileInput(raw: string): string {
  return toEnglishDigits(raw).replace(/\D/g, '').slice(0, 11);
}

export function sanitizeEgyptianLandlineInput(raw: string): string {
  return toEnglishDigits(raw).replace(/\D/g, '').slice(0, 10);
}

export function validateEgyptianMobile(
  raw: string,
  options: { required?: boolean; labelAr?: string } = {}
): { ok: true; value: string } | { ok: false; error: string } {
  const label = options.labelAr || 'رقم الموبايل';
  const cleaned = toEnglishDigits(raw || '').replace(/[\s\-()]/g, '');
  if (!cleaned) {
    if (options.required) {
      return { ok: false, error: `يرجى إدخال ${label}` };
    }
    return { ok: true, value: '' };
  }
  let normalized = cleaned;
  if (normalized.startsWith('+20')) normalized = `0${normalized.slice(3)}`;
  else if (normalized.startsWith('0020')) normalized = `0${normalized.slice(4)}`;
  else if (normalized.startsWith('20') && normalized.length === 12) {
    normalized = `0${normalized.slice(2)}`;
  }

  if (!/^01[0125]\d{8}$/.test(normalized)) {
    return {
      ok: false,
      error: `${label} غير صحيح — يجب أن يبدأ بـ 010 أو 011 أو 012 أو 015 ومكون من 11 رقم`,
    };
  }
  return { ok: true, value: normalized };
}

export function validateEgyptianLandline(
  raw: string
): { ok: true; value: string } | { ok: false; error: string } {
  const cleaned = toEnglishDigits(raw || '').replace(/[\s\-()]/g, '');
  if (!cleaned) return { ok: true, value: '' };
  if (!/^0[2-9]\d{7,8}$/.test(cleaned)) {
    return {
      ok: false,
      error: 'رقم الخط الأرضي غير صحيح (مثال: 0223456789)',
    };
  }
  return { ok: true, value: cleaned };
}

export function buildEgyptWhatsAppUrlFromMobile(rawPhone: string): string {
  const check = validateEgyptianMobile(rawPhone, { required: false });
  const digits = check.ok && check.value
    ? `20${check.value.slice(1)}`
    : toEnglishDigits(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) {
    return `https://wa.me/20${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}`;
}

// ── Google Maps & Coordinates Helpers ──────────────────────────────────────

export function validateGoogleMapsUrl(
  raw: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  const url = String(raw ?? '').trim();
  if (!url) return { ok: true, url: '' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: 'رابط خرائط جوجل غير صالح' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'رابط خرائط جوجل يجب أن يبدأ بـ https://' };
  }
  const host = parsed.hostname.toLowerCase();
  const isGoogleMapsHost =
    host === 'maps.google.com' ||
    host === 'maps.app.goo.gl' ||
    host === 'goo.gl' ||
    host.endsWith('.google.com') ||
    host === 'google.com' ||
    host.endsWith('.google.com.eg') ||
    host === 'google.com.eg';
  if (!isGoogleMapsHost) {
    return {
      ok: false,
      error: 'يرجى إدخال رابط خرائط جوجل صحيح (Google Maps)',
    };
  }
  return { ok: true, url };
}

export function extractCoordsFromGoogleMapsUrl(
  rawUrl: string
): { latitude: number; longitude: number } | null {
  const url = String(rawUrl || '').trim();
  if (!url) return null;

  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const match = url.match(re);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
      ) {
        return { latitude: lat, longitude: lng };
      }
    }
  }
  return null;
}

export function validateEgyptCustomerCoordinates(
  rawLat: unknown,
  rawLng: unknown
):
  | {
      ok: true;
      latitude: number | null;
      longitude: number | null;
      mapsUrl: string;
    }
  | { ok: false; error: string } {
  const latEmpty = rawLat === null || rawLat === undefined || String(rawLat).trim() === '';
  const lngEmpty = rawLng === null || rawLng === undefined || String(rawLng).trim() === '';
  if (latEmpty && lngEmpty) {
    return { ok: true, latitude: null, longitude: null, mapsUrl: '' };
  }
  if (latEmpty !== lngEmpty) {
    return {
      ok: false,
      error: 'يرجى إرسال خط العرض وخط الطول معاً',
    };
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: 'إحداثيات الموقع غير صالحة' };
  }
  // Egypt bounding box with generous margin
  if (lat < 21.5 || lat > 32.0 || lng < 24.5 || lng > 37.5) {
    return { ok: false, error: 'الإحداثيات خارج نطاق مصر' };
  }
  return {
    ok: true,
    latitude: lat,
    longitude: lng,
    mapsUrl: `https://www.google.com/maps?q=${lat},${lng}`,
  };
}

// ── Discount Codes Helpers ─────────────────────────────────────────────────

export type DiscountCodeComputedStatus =
  | 'active'
  | 'inactive'
  | 'expired'
  | 'exhausted'
  | 'scheduled';

export interface DiscountCodeRuleRecord {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  branchId: string | null;
  isActive: boolean;
}

export function normalizeDiscountCode(raw: unknown): string {
  return toEnglishDigits(String(raw ?? ''))
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export function generateRandomDiscountCode(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const len = Math.max(4, Math.min(16, Math.floor(length)));
  let out = '';
  for (let i = 0; i < len; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function computeDiscountCodeStatus(
  rule: Pick<
    DiscountCodeRuleRecord,
    'isActive' | 'usageLimit' | 'usedCount' | 'startsAt' | 'expiresAt'
  >,
  nowMs = Date.now()
): DiscountCodeComputedStatus {
  if (!rule.isActive) return 'inactive';
  if (rule.startsAt) {
    const startMs = Date.parse(rule.startsAt);
    if (Number.isFinite(startMs) && startMs > nowMs) {
      return 'scheduled';
    }
  }
  if (rule.expiresAt) {
    const expMs = Date.parse(rule.expiresAt);
    if (Number.isFinite(expMs) && expMs < nowMs) {
      return 'expired';
    }
  }
  if (
    rule.usageLimit !== null &&
    rule.usageLimit !== undefined &&
    Number(rule.usedCount || 0) >= Number(rule.usageLimit)
  ) {
    return 'exhausted';
  }
  return 'active';
}

export function evaluateDiscountCode(
  rule: DiscountCodeRuleRecord,
  context: { subtotal: number; branchId?: string | null; nowMs?: number }
):
  | { ok: true; discountAmount: number }
  | { ok: false; reason: string; error: string } {
  const subtotal = Math.max(0, Number(context.subtotal || 0));
  const status = computeDiscountCodeStatus(rule, context.nowMs);
  if (status === 'inactive') {
    return { ok: false, reason: 'inactive', error: 'كود الخصم متوقف حالياً' };
  }
  if (status === 'scheduled') {
    return { ok: false, reason: 'scheduled', error: 'كود الخصم لم يبدأ بعد' };
  }
  if (status === 'expired') {
    return { ok: false, reason: 'expired', error: 'انتهت صلاحية كود الخصم' };
  }
  if (status === 'exhausted') {
    return {
      ok: false,
      reason: 'exhausted',
      error: 'تم استنفاد الحد الأقصى لاستخدام كود الخصم',
    };
  }
  if (rule.branchId && context.branchId && rule.branchId !== context.branchId) {
    return {
      ok: false,
      reason: 'branch_mismatch',
      error: 'كود الخصم غير متاح لهذا الفرع',
    };
  }
  if (
    rule.minOrderAmount !== null &&
    rule.minOrderAmount !== undefined &&
    subtotal < Number(rule.minOrderAmount)
  ) {
    return {
      ok: false,
      reason: 'min_order',
      error: `الحد الأدنى لاستخدام الكود هو ${rule.minOrderAmount} جنيه`,
    };
  }

  let discountAmount = 0;
  if (rule.discountType === 'percent') {
    discountAmount = (subtotal * Number(rule.discountValue || 0)) / 100;
    if (
      rule.maxDiscountAmount !== null &&
      rule.maxDiscountAmount !== undefined &&
      Number(rule.maxDiscountAmount) > 0
    ) {
      discountAmount = Math.min(discountAmount, Number(rule.maxDiscountAmount));
    }
  } else {
    discountAmount = Number(rule.discountValue || 0);
  }
  discountAmount = Math.max(
    0,
    Math.min(subtotal, Math.round(discountAmount * 100) / 100)
  );
  return { ok: true, discountAmount };
}

export function validateDiscountCodePayload(input: {
  code: unknown;
  discountType: unknown;
  discountValue: unknown;
  minOrderAmount?: unknown;
  maxDiscountAmount?: unknown;
  usageLimit?: unknown;
  startsAt?: unknown;
  expiresAt?: unknown;
  branchId?: unknown;
  isActive?: unknown;
}):
  | {
      ok: true;
      data: {
        code: string;
        discountType: 'percent' | 'fixed';
        discountValue: number;
        minOrderAmount: number | null;
        maxDiscountAmount: number | null;
        usageLimit: number | null;
        startsAt: string | null;
        expiresAt: string | null;
        branchId: string | null;
        isActive: boolean;
      };
    }
  | { ok: false; error: string } {
  const code = normalizeDiscountCode(input.code);
  if (code.length < 3) {
    return { ok: false, error: 'كود الخصم يجب أن يكون 3 أحرف على الأقل' };
  }
  const discountType: 'percent' | 'fixed' =
    input.discountType === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Number(input.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { ok: false, error: 'قيمة الخصم يجب أن تكون أكبر من صفر' };
  }
  if (discountType === 'percent' && discountValue > 100) {
    return { ok: false, error: 'نسبة الخصم لا يمكن أن تتجاوز 100%' };
  }

  const parseOptionalNonNeg = (
    raw: unknown,
    label: string
  ): { ok: true; value: number | null } | { ok: false; error: string } => {
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      return { ok: true, value: null };
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
      return { ok: false, error: `${label} غير صالح` };
    }
    return { ok: true, value: Math.round(n * 100) / 100 };
  };

  const minCheck = parseOptionalNonNeg(input.minOrderAmount, 'الحد الأدنى للطلب');
  if (!minCheck.ok) return minCheck;

  const maxCheck = parseOptionalNonNeg(
    discountType === 'percent' ? input.maxDiscountAmount : null,
    'الحد الأقصى للخصم'
  );
  if (!maxCheck.ok) return maxCheck;

  let usageLimit: number | null = null;
  if (
    input.usageLimit !== null &&
    input.usageLimit !== undefined &&
    String(input.usageLimit).trim() !== ''
  ) {
    const u = Number(input.usageLimit);
    if (!Number.isFinite(u) || u < 1) {
      return { ok: false, error: 'الحد الأقصى لعدد الاستخدامات يجب أن يكون 1 على الأقل' };
    }
    usageLimit = Math.round(u);
  }

  const startsAt =
    input.startsAt && String(input.startsAt).trim() !== ''
      ? String(input.startsAt).trim()
      : null;
  const expiresAt =
    input.expiresAt && String(input.expiresAt).trim() !== ''
      ? String(input.expiresAt).trim()
      : null;

  if (startsAt && Number.isNaN(Date.parse(startsAt))) {
    return { ok: false, error: 'تاريخ بداية الكود غير صالح' };
  }
  if (expiresAt && Number.isNaN(Date.parse(expiresAt))) {
    return { ok: false, error: 'تاريخ انتهاء الكود غير صالح' };
  }
  if (startsAt && expiresAt && Date.parse(expiresAt) <= Date.parse(startsAt)) {
    return {
      ok: false,
      error: 'تاريخ انتهاء الكود يجب أن يكون بعد تاريخ البداية',
    };
  }

  const branchId =
    input.branchId && String(input.branchId).trim() !== ''
      ? String(input.branchId).trim()
      : null;

  return {
    ok: true,
    data: {
      code,
      discountType,
      discountValue: Math.round(discountValue * 100) / 100,
      minOrderAmount: minCheck.value,
      maxDiscountAmount: maxCheck.value,
      usageLimit,
      startsAt,
      expiresAt,
      branchId,
      isActive: input.isActive !== false,
    },
  };
}

// ── Product Sizes Helpers ──────────────────────────────────────────────────

export interface ProductSizePayload {
  id?: string;
  name: string;
  price: number;
  isActive?: boolean;
  isDefault?: boolean;
  sortOrder?: number;
}

export function validateProductSizesPayload(
  hasSizes: boolean,
  sizes: unknown
): { ok: true; sizes: ProductSizePayload[] } | { ok: false; error: string } {
  if (!hasSizes) {
    return { ok: true, sizes: [] };
  }
  if (!Array.isArray(sizes) || sizes.length === 0) {
    return {
      ok: false,
      error: 'يجب إضافة حجم واحد على الأقل عندما تكون الأحجام مفعلة للصنف',
    };
  }

  const normalizedSizes: ProductSizePayload[] = [];
  const seenNames = new Set<string>();

  for (let i = 0; i < sizes.length; i++) {
    const s = sizes[i] as Record<string, unknown>;
    const name = String(s?.name ?? '').trim();
    const priceNum = Number(s?.price);
    const isActive = s?.isActive !== false;

    if (!name && isActive) {
      return { ok: false, error: `اسم الحجم في العنصر رقم ${i + 1} مطلوب` };
    }
    if (name) {
      const nameKey = name.toLowerCase();
      if (seenNames.has(nameKey)) {
        return { ok: false, error: `اسم الحجم (${name}) مكرر في نفس الصنف` };
      }
      seenNames.add(nameKey);
    }

    if (isActive && (!Number.isFinite(priceNum) || priceNum <= 0)) {
      return { ok: false, error: `سعر الحجم (${name || i + 1}) يجب أن يكون أكبر من صفر` };
    }

    normalizedSizes.push({
      id: String(s?.id || `sz-${Date.now()}-${i}`),
      name,
      price: Number.isFinite(priceNum) && priceNum >= 0 ? Math.round(priceNum * 100) / 100 : 0,
      isActive,
      isDefault: Boolean(s?.isDefault) && isActive,
      sortOrder: typeof s?.sortOrder === 'number' ? s.sortOrder : i,
    });
  }

  const activeSizes = normalizedSizes.filter((s) => s.isActive !== false);
  if (activeSizes.length === 0) {
    return { ok: false, error: 'يجب تفعيل حجم واحد نشط على الأقل للصنف' };
  }

  const defaults = activeSizes.filter((s) => s.isDefault);
  if (defaults.length === 0) {
    activeSizes[0].isDefault = true;
  } else if (defaults.length > 1) {
    activeSizes.forEach((s, idx) => {
      s.isDefault = idx === 0;
    });
  }

  return { ok: true, sizes: normalizedSizes };
}

// ── Order Totals & WhatsApp Formatting Helpers ────────────────────────────

export function roundOrderAmount(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Formats an order money amount:
 * - Integers without decimals (260 -> "260", not "260.0")
 * - Fractional numbers with exactly 2 decimal places (100.5 -> "100.50")
 */
export function formatOrderAmount(value: unknown): string {
  const rounded = roundOrderAmount(value);
  if (Object.is(rounded, -0)) return '0';
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2);
}

export function computeOrderTotals(params: {
  subtotal: unknown;
  discountAmount?: unknown;
  deliveryFee?: unknown;
  orderType: 'delivery' | 'pickup';
}): {
  subtotal: number;
  discountAmount: number;
  deliveryFee: number;
  total: number;
} {
  const subtotal = Math.max(0, roundOrderAmount(params.subtotal));
  const discountAmount = Math.min(
    subtotal,
    Math.max(0, roundOrderAmount(params.discountAmount ?? 0))
  );
  const deliveryFee =
    params.orderType === 'delivery'
      ? Math.max(0, roundOrderAmount(params.deliveryFee ?? 0))
      : 0;
  const total = Math.max(
    0,
    roundOrderAmount(subtotal - discountAmount + deliveryFee)
  );
  return { subtotal, discountAmount, deliveryFee, total };
}

export interface OrderWhatsAppItem {
  nameAr?: string;
  nameEn?: string;
  sizeName?: string;
  quantity: number;
  notes?: string;
}

export interface OrderWhatsAppMessageInput {
  orderId?: string | null;
  restaurantName: string;
  customerName: string;
  customerPhone: string;
  secondaryPhone?: string;
  whatsappNumber?: string;
  landline?: string;
  orderType: 'delivery' | 'pickup';
  branchName?: string;
  deliveryZoneName?: string;
  customerAddress?: string;
  customerMapsUrl?: string;
  paymentMethod: 'cash' | 'vodafone_cash' | 'instapay';
  items: OrderWhatsAppItem[];
  subtotal: number;
  discountCode?: string | null;
  discountAmount?: number;
  deliveryFee: number;
  total?: number;
  orderNotes?: string;
  lang?: 'ar' | 'en';
}

export function buildOrderWhatsAppMessage(
  input: OrderWhatsAppMessageInput
): string {
  const lang = input.lang === 'en' ? 'en' : 'ar';
  const typeLine =
    input.orderType === 'pickup' ? 'استلام من المطعم' : 'توصيل دليفري';
  const payLine =
    input.paymentMethod === 'vodafone_cash'
      ? 'فودافون كاش'
      : input.paymentMethod === 'instapay'
      ? 'إنستاباي'
      : 'كاش عند الاستلام';

  const totals = computeOrderTotals({
    subtotal: input.subtotal,
    discountAmount: input.discountAmount,
    deliveryFee: input.deliveryFee,
    orderType: input.orderType,
  });

  const itemsLines = (input.items || [])
    .map((it, idx) => {
      const title =
        lang === 'ar'
          ? it.nameAr || it.nameEn || ''
          : it.nameEn || it.nameAr || '';
      const sizePart = it.sizeName ? ` - ${it.sizeName}` : '';
      const qty = Math.max(1, Math.round(Number(it.quantity || 1)));
      const headLine = `${idx + 1}. ${title}${sizePart} × ${qty}`;
      const note = String(it.notes || '').trim();
      return note ? `${headLine}\n   ${note}` : headLine;
    })
    .join('\n');

  const cleanOrderId = String(input.orderId || '').trim();
  const cleanDiscountCode = String(input.discountCode || '').trim();
  const cleanOrderNotes = String(input.orderNotes || '').trim();

  const parts = [
    ...(cleanOrderId ? [`🔢 *رقم الطلب:* #${cleanOrderId.slice(0, 12)}`] : []),
    `🍽️ *طلب جديد من منيو ${input.restaurantName}*`,
    `━━━━━━━━━━━━━━`,
    `👤 *الاسم:* ${input.customerName}`,
    `📱 *الموبايل:* ${input.customerPhone}`,
    ...(input.secondaryPhone ? [`📞 *هاتف إضافي:* ${input.secondaryPhone}`] : []),
    ...(input.whatsappNumber ? [`💬 *واتساب:* ${input.whatsappNumber}`] : []),
    ...(input.landline ? [`☎️ *أرضي:* ${input.landline}`] : []),
    `🚚 *نوع الطلب:* ${typeLine}`,
    ...(input.branchName ? [`🏪 *الفرع:* ${input.branchName}`] : []),
    ...(input.deliveryZoneName ? [`🗺️ *منطقة التوصيل:* ${input.deliveryZoneName}`] : []),
    ...(input.orderType === 'delivery' && input.customerAddress
      ? [`📍 *العنوان:* ${input.customerAddress}`]
      : []),
    ...(input.customerMapsUrl ? [`📌 *موقع العميل:* ${input.customerMapsUrl}`] : []),
    `💳 *طريقة الدفع:* ${payLine}`,
    `━━━━━━━━━━━━━━`,
    `🛒 *الأصناف:*`,
    itemsLines,
    `━━━━━━━━━━━━━━`,
    `💵 *مجموع الأصناف:* ${formatOrderAmount(totals.subtotal)} جنيه`,
    ...(totals.discountAmount > 0
      ? [
          `🎟️ *خصم${cleanDiscountCode ? ` (كود: ${cleanDiscountCode})` : ''}:* -${formatOrderAmount(totals.discountAmount)} جنيه`,
        ]
      : []),
    ...(input.orderType === 'delivery'
      ? [`🛵 *التوصيل:* ${formatOrderAmount(totals.deliveryFee)} جنيه`]
      : []),
    `✅ *الإجمالي الكلي:* ${formatOrderAmount(totals.total)} جنيه`,
    ...(cleanOrderNotes ? [`📝 *ملاحظات:* ${cleanOrderNotes}`] : []),
  ];

  return parts.join('\n');
}

