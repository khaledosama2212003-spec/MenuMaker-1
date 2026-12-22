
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
    const s = sizes[i] as any;
    const name = String(s?.name || '').trim();
    const priceNum = Number(s?.price);
    if (!name) {
      return { ok: false, error: `اسم الحجم في العنصر رقم ${i + 1} مطلوب` };
    }
    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey)) {
      return { ok: false, error: `اسم الحجم (${name}) مكرر في نفس الصنف` };
    }
    seenNames.add(nameKey);

    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      return { ok: false, error: `سعر الحجم (${name}) يجب أن يكون أكبر من صفر` };
    }

    normalizedSizes.push({
      id: String(s?.id || `sz-${Date.now()}-${i}`),
      name,
      price: Math.round(priceNum * 100) / 100,
      isActive: s?.isActive !== false,
      isDefault: Boolean(s?.isDefault),
      sortOrder: typeof s?.sortOrder === 'number' ? s.sortOrder : i,
    });
  }

  const activeSizes = normalizedSizes.filter((s) => s.isActive !== false);
  if (activeSizes.length === 0) {
    return { ok: false, error: 'يجب تفعيل حجم واحد نشط على الأقل للصنف' };
  }

  const defaults = activeSizes.filter((s) => s.isDefault);
  if (defaults.length === 0 && activeSizes.length > 0) {
    activeSizes[0].isDefault = true;
  } else if (defaults.length > 1) {
    activeSizes.forEach((s, idx) => {
      s.isDefault = idx === 0;
    });
  }

  return { ok: true, sizes: normalizedSizes };
}
