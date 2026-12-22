import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  Copy,
  Hash,
  Pencil,
  Percent,
  Plus,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  BranchRecord,
  DiscountCodeRecord,
  DiscountCodeStatus,
  DiscountType,
  Language,
} from '../types/menu';
import {
  apiDeleteDiscountCode,
  apiFetchBranches,
  apiFetchDiscountCodes,
  apiSaveDiscountCode,
  apiToggleDiscountCode,
} from '../utils/apiClient';
import {
  computeDiscountCodeStatus,
  generateRandomDiscountCode,
  normalizeDiscountCode,
  validateDiscountCodePayload,
} from '../utils/phone';

interface AdminDiscountCodesPanelProps {
  lang: Language;
}

interface DiscountFormState {
  id?: string;
  code: string;
  discountType: DiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscountAmount: string;
  usageLimit: string;
  startsAt: string;
  expiresAt: string;
  branchId: string;
  isActive: boolean;
}

const EMPTY_DISCOUNT_FORM: DiscountFormState = {
  code: '',
  discountType: 'percent',
  discountValue: '10',
  minOrderAmount: '',
  maxDiscountAmount: '',
  usageLimit: '',
  startsAt: '',
  expiresAt: '',
  branchId: '',
  isActive: true,
};

function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatDateTimeDisplay(
  iso: string | null | undefined,
  isRtl: boolean
): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString(isRtl ? 'ar-EG' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminDiscountCodesPanel({ lang }: AdminDiscountCodesPanelProps) {
  const isRtl = lang === 'ar';

  const [codes, setCodes] = useState<DiscountCodeRecord[]>([]);
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DiscountCodeStatus>('all');

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<DiscountFormState>(EMPTY_DISCOUNT_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<DiscountCodeRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dcList, brList] = await Promise.all([
        apiFetchDiscountCodes(),
        apiFetchBranches(),
      ]);
      setCodes(dcList);
      setBranches(brList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) {
      map.set(b.id, b.name);
    }
    return map;
  }, [branches]);

  const enrichedCodes = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return codes
      .map((c) => ({
        ...c,
        computedStatus: computeDiscountCodeStatus(c),
      }))
      .filter((c) => {
        if (statusFilter !== 'all' && c.computedStatus !== statusFilter) {
          return false;
        }
        if (!q) return true;
        const bName = (c.branchId ? branchNameById.get(c.branchId) || '' : '').toUpperCase();
        return c.code.includes(q) || bName.includes(q);
      });
  }, [codes, searchQuery, statusFilter, branchNameById]);

  const openCreateModal = () => {
    setForm({ ...EMPTY_DISCOUNT_FORM });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (dc: DiscountCodeRecord) => {
    setForm({
      id: dc.id,
      code: dc.code,
      discountType: dc.discountType,
      discountValue: String(dc.discountValue),
      minOrderAmount: dc.minOrderAmount !== null ? String(dc.minOrderAmount) : '',
      maxDiscountAmount:
        dc.maxDiscountAmount !== null ? String(dc.maxDiscountAmount) : '',
      usageLimit: dc.usageLimit !== null ? String(dc.usageLimit) : '',
      startsAt: toDateTimeLocalValue(dc.startsAt),
      expiresAt: toDateTimeLocalValue(dc.expiresAt),
      branchId: dc.branchId || '',
      isActive: dc.isActive,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleGenerateCode = () => {
    const existingSet = new Set(codes.map((c) => c.code.toUpperCase()));
    let generated = generateRandomDiscountCode(8);
    for (let i = 0; i < 8 && existingSet.has(generated); i++) {
      generated = generateRandomDiscountCode(8);
    }
    setForm((prev) => ({ ...prev, code: generated }));
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedCode = normalizeDiscountCode(form.code);
    const localDup = codes.find(
      (c) => c.code.toUpperCase() === normalizedCode && c.id !== form.id
    );
    if (localDup) {
      setFormError(
        isRtl
          ? `كود الخصم "${normalizedCode}" موجود بالفعل، يرجى اختيار كود آخر`
          : `Discount code "${normalizedCode}" already exists`
      );
      return;
    }

    const check = validateDiscountCodePayload({
      code: normalizedCode,
      discountType: form.discountType,
      discountValue: form.discountValue,
      minOrderAmount: form.minOrderAmount,
      maxDiscountAmount:
        form.discountType === 'percent' ? form.maxDiscountAmount : null,
      usageLimit: form.usageLimit,
      startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
      branchId: form.branchId || null,
      isActive: form.isActive,
    });

    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    setSaving(true);
    try {
      const res = await apiSaveDiscountCode({
        id: form.id,
        ...check.data,
      });
      if (!res.ok) {
        setFormError(res.error || (isRtl ? 'تعذر حفظ الكود' : 'Failed to save code'));
        return;
      }
      setModalOpen(false);
      showToast(
        'success',
        form.id
          ? isRtl
            ? 'تم تحديث كود الخصم بنجاح'
            : 'Discount code updated'
          : isRtl
          ? 'تم إنشاء كود الخصم بنجاح'
          : 'Discount code created'
      );
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (dc: DiscountCodeRecord) => {
    setTogglingId(dc.id);
    try {
      const res = await apiToggleDiscountCode(dc.id, !dc.isActive);
      if (!res.ok) {
        showToast('error', res.error || (isRtl ? 'تعذر تحديث الحالة' : 'Toggle failed'));
        return;
      }
      showToast(
        'success',
        !dc.isActive
          ? isRtl
            ? `تم تفعيل الكود ${dc.code}`
            : `Activated ${dc.code}`
          : isRtl
          ? `تم إيقاف الكود ${dc.code}`
          : `Paused ${dc.code}`
      );
      await loadData();
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await apiDeleteDiscountCode(pendingDelete.id);
      if (!res.ok) {
        showToast('error', res.error || (isRtl ? 'تعذر حذف الكود' : 'Delete failed'));
        return;
      }
      const deletedCode = pendingDelete.code;
      setPendingDelete(null);
      showToast(
        'success',
        isRtl
          ? `تم حذف كود الخصم ${deletedCode}`
          : `Deleted discount code ${deletedCode}`
      );
      await loadData();
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyCode = (dc: DiscountCodeRecord) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(dc.code);
    }
    setCopiedId(dc.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === dc.id ? null : prev));
    }, 1800);
  };

  const statusMeta = (status: DiscountCodeStatus) => {
    switch (status) {
      case 'active':
        return {
          label: isRtl ? 'شغال' : 'Active',
          cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        };
      case 'inactive':
        return {
          label: isRtl ? 'موقوف' : 'Inactive',
          cls: 'bg-slate-100 text-slate-700 border-slate-300',
        };
      case 'expired':
        return {
          label: isRtl ? 'منتهي' : 'Expired',
          cls: 'bg-red-50 text-red-700 border-red-200',
        };
      case 'exhausted':
        return {
          label: isRtl ? 'خلص عدد مراته' : 'Limit Reached',
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
        };
      case 'scheduled':
        return {
          label: isRtl ? 'مجدول (لم يبدأ)' : 'Scheduled',
          cls: 'bg-blue-50 text-blue-700 border-blue-200',
        };
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <Tag className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{isRtl ? 'أكواد الخصم' : 'Discount Codes'}</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isRtl
              ? 'أنشئ أكواد خصم بنسبة مئوية أو مبلغ ثابت مع التحكم في الحدود والتواريخ والفروع'
              : 'Create percentage or fixed discount codes with usage limits, dates, and branch restrictions'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{isRtl ? 'إضافة كود خصم' : 'Add Discount Code'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm font-bold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isRtl ? 'ابحث بالكود أو اسم الفرع...' : 'Search by code or branch...'
            }
            className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'all', label: isRtl ? 'الكل' : 'All' },
              { id: 'active', label: isRtl ? 'شغال' : 'Active' },
              { id: 'inactive', label: isRtl ? 'موقوف' : 'Inactive' },
              { id: 'expired', label: isRtl ? 'منتهي' : 'Expired' },
              { id: 'exhausted', label: isRtl ? 'خلص عدد مراته' : 'Exhausted' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Discount Codes Grid */}
      {loading && codes.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm font-bold text-slate-500">
          {isRtl ? 'جاري تحميل أكواد الخصم...' : 'Loading discount codes...'}
        </div>
      ) : enrichedCodes.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
          <Tag className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-extrabold text-slate-700">
            {codes.length === 0
              ? isRtl
                ? 'لا توجد أكواد خصم بعد'
                : 'No discount codes created yet'
              : isRtl
              ? 'لا توجد نتائج مطابقة للبحث'
              : 'No matching discount codes'}
          </p>
          {codes.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isRtl ? 'إضافة أول كود خصم' : 'Create First Code'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {enrichedCodes.map((dc) => {
            const st = statusMeta(dc.computedStatus);
            const branchLabel = dc.branchId
              ? branchNameById.get(dc.branchId) ||
                (isRtl ? 'فرع محدد' : 'Specific Branch')
              : isRtl
              ? 'كل الفروع'
              : 'All Branches';

            return (
              <div
                key={dc.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        dir="ltr"
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 text-white font-mono text-sm font-extrabold tracking-wider"
                      >
                        {dc.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(dc)}
                        title={isRtl ? 'نسخ الكود' : 'Copy code'}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        {copiedId === dc.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-700">
                              {isRtl ? 'تم النسخ' : 'Copied'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>{isRtl ? 'نسخ' : 'Copy'}</span>
                          </>
                        )}
                      </button>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-lg border text-xs font-extrabold whitespace-nowrap ${st.cls}`}
                    >
                      {st.label}
                    </span>
                  </div>

                  {/* Discount Value & Usage */}
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs">
                    <div>
                      <span className="text-slate-500 font-bold block">
                        {isRtl ? 'قيمة الخصم' : 'Discount'}
                      </span>
                      <span className="text-sm font-extrabold text-emerald-700 inline-flex items-center gap-1 mt-0.5 tabular-nums">
                        {dc.discountType === 'percent' ? (
                          <>
                            <Percent className="w-3.5 h-3.5" />
                            <span>{dc.discountValue}%</span>
                          </>
                        ) : (
                          <span>
                            {dc.discountValue} {isRtl ? 'جنيه' : 'EGP'}
                          </span>
                        )}
                      </span>
                      {dc.discountType === 'percent' &&
                        dc.maxDiscountAmount !== null && (
                          <span className="block text-[11px] text-slate-500 mt-0.5">
                            {isRtl
                              ? `بحد أقصى ${dc.maxDiscountAmount} ج`
                              : `Max cap ${dc.maxDiscountAmount} EGP`}
                          </span>
                        )}
                    </div>

                    <div>
                      <span className="text-slate-500 font-bold block">
                        {isRtl ? 'مرات الاستخدام' : 'Usage'}
                      </span>
                      <span className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-1 mt-0.5 tabular-nums">
                        <Hash className="w-3.5 h-3.5 text-slate-500" />
                        <span>
                          {dc.usedCount} /{' '}
                          {dc.usageLimit !== null
                            ? dc.usageLimit
                            : isRtl
                            ? 'غير محدود'
                            : 'Unlimited'}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Details Row */}
                  <div className="space-y-1 text-xs text-slate-600 font-semibold">
                    <div className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {isRtl ? 'الفرع:' : 'Branch:'}{' '}
                        <strong className="text-slate-800">{branchLabel}</strong>
                      </span>
                    </div>
                    {dc.minOrderAmount !== null && (
                      <div>
                        {isRtl ? 'الحد الأدنى للطلب:' : 'Min order:'}{' '}
                        <strong className="text-slate-800 tabular-nums">
                          {dc.minOrderAmount} {isRtl ? 'جنيه' : 'EGP'}
                        </strong>
                      </div>
                    )}
                    {(dc.startsAt || dc.expiresAt) && (
                      <div className="flex items-start gap-1.5 pt-0.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          {dc.startsAt && (
                            <div>
                              {isRtl ? 'يبدأ:' : 'Starts:'}{' '}
                              <span dir="ltr">
                                {formatDateTimeDisplay(dc.startsAt, isRtl)}
                              </span>
                            </div>
                          )}
                          {dc.expiresAt && (
                            <div>
                              {isRtl ? 'ينتهي:' : 'Expires:'}{' '}
                              <span dir="ltr">
                                {formatDateTimeDisplay(dc.expiresAt, isRtl)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={togglingId === dc.id}
                    onClick={() => void handleToggle(dc)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-50 ${
                      dc.isActive
                        ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>
                      {dc.isActive
                        ? isRtl
                          ? 'إيقاف'
                          : 'Pause'
                        : isRtl
                        ? 'تفعيل'
                        : 'Activate'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(dc)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{isRtl ? 'تعديل' : 'Edit'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingDelete(dc)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isRtl ? 'حذف' : 'Delete'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200 my-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {form.id
                  ? isRtl
                    ? 'تعديل كود الخصم'
                    : 'Edit Discount Code'
                  : isRtl
                  ? 'إضافة كود خصم جديد'
                  : 'Add Discount Code'}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              {/* Code + Generate */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isRtl ? 'كود الخصم *' : 'Discount Code *'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={form.code}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        code: normalizeDiscountCode(e.target.value),
                      }))
                    }
                    placeholder="RAMADAN20"
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 font-mono text-sm font-extrabold uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateCode}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <span>{isRtl ? 'توليد كود' : 'Generate'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {isRtl
                    ? 'يُحفظ الكود تلقائياً بحروف كبيرة وبدون مسافات'
                    : 'Saved automatically in uppercase with no spaces'}
                </p>
              </div>

              {/* Type & Value */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'نوع الخصم *' : 'Discount Type *'}
                  </label>
                  <select
                    value={form.discountType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        discountType:
                          e.target.value === 'fixed' ? 'fixed' : 'percent',
                      }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  >
                    <option value="percent">
                      {isRtl ? 'نسبة مئوية (%)' : 'Percentage (%)'}
                    </option>
                    <option value="fixed">
                      {isRtl ? 'مبلغ ثابت (جنيه)' : 'Fixed Amount (EGP)'}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {form.discountType === 'percent'
                      ? isRtl
                        ? 'نسبة الخصم (1 - 100) *'
                        : 'Percentage (1 - 100) *'
                      : isRtl
                      ? 'قيمة الخصم بالجنيه *'
                      : 'Fixed Amount (EGP) *'}
                  </label>
                  <input
                    type="number"
                    required
                    step="any"
                    min={form.discountType === 'percent' ? 1 : 0.01}
                    max={form.discountType === 'percent' ? 100 : undefined}
                    value={form.discountValue}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        discountValue: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              {/* Min Order & Max Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl
                      ? 'الحد الأدنى لقيمة الطلب (اختياري)'
                      : 'Min Order Amount (optional)'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    value={form.minOrderAmount}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        minOrderAmount: e.target.value,
                      }))
                    }
                    placeholder={isRtl ? 'بدون حد أدنى' : 'No minimum'}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>

                {form.discountType === 'percent' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isRtl
                        ? 'أقصى قيمة خصم بالجنيه (اختياري)'
                        : 'Max Discount Cap (optional)'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={0.01}
                      value={form.maxDiscountAmount}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          maxDiscountAmount: e.target.value,
                        }))
                      }
                      placeholder={isRtl ? 'بدون سقف أقصى' : 'No cap'}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                    />
                  </div>
                )}
              </div>

              {/* Usage Limit & Branch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl
                      ? 'عدد مرات الاستخدام (اختياري)'
                      : 'Usage Limit (optional)'}
                  </label>
                  <input
                    type="number"
                    step={1}
                    min={1}
                    value={form.usageLimit}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        usageLimit: e.target.value,
                      }))
                    }
                    placeholder={isRtl ? 'غير محدود' : 'Unlimited'}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'الفرع (اختياري)' : 'Branch (optional)'}
                  </label>
                  <select
                    value={form.branchId}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, branchId: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  >
                    <option value="">
                      {isRtl ? 'كل الفروع' : 'All Branches'}
                    </option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {!b.isActive
                          ? isRtl
                            ? ' (موقوف)'
                            : ' (Inactive)'
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Start & Expiry Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'تاريخ البداية (اختياري)' : 'Starts At (optional)'}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={form.startsAt}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, startsAt: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'تاريخ الانتهاء (اختياري)' : 'Expires At (optional)'}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={form.expiresAt}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, expiresAt: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              {/* Active Checkbox */}
              <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  className="w-4 h-4 rounded accent-slate-900"
                />
                <span className="text-xs font-bold text-slate-800">
                  {isRtl ? 'كود الخصم مفعّل' : 'Discount code active'}
                </span>
              </label>

              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-extrabold text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                >
                  {saving
                    ? isRtl
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : form.id
                    ? isRtl
                      ? 'حفظ التعديلات'
                      : 'Save Changes'
                    : isRtl
                    ? 'إضافة الكود'
                    : 'Create Code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !deleting && setPendingDelete(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-red-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-extrabold text-slate-900">
                {isRtl ? 'تأكيد حذف كود الخصم' : 'Confirm Delete'}
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 font-semibold">
              {isRtl
                ? `هل أنت متأكد من حذف الكود "${pendingDelete.code}"؟ الطلبات السابقة التي استخدمته لن تتأثر.`
                : `Delete discount code "${pendingDelete.code}"? Existing orders will keep their recorded discount.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {deleting
                  ? isRtl
                    ? 'جاري الحذف...'
                    : 'Deleting...'
                  : isRtl
                  ? 'نعم، احذف'
                  : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
