import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Clock,
  DollarSign,
  ExternalLink,
  MapPin,
  Navigation,
  Pencil,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { BranchRecord, DeliveryZoneRecord, Language } from '../types/menu';
import {
  apiDeleteBranch,
  apiDeleteDeliveryZone,
  apiFetchBranches,
  apiFetchDeliveryZones,
  apiSaveBranch,
  apiSaveDeliveryZone,
  apiToggleBranch,
  apiToggleDeliveryZone,
} from '../utils/apiClient';
import {
  extractCoordsFromGoogleMapsUrl,
  validateGoogleMapsUrl,
} from '../utils/phone';

interface AdminBranchesZonesPanelProps {
  mode: 'branches' | 'zones';
  lang: Language;
  onSwitchToBranches?: () => void;
}

interface BranchFormState {
  id?: string;
  name: string;
  address: string;
  phone: string;
  googleMapsUrl: string;
  latitude: string;
  longitude: string;
  sortOrder: string;
  isActive: boolean;
}

interface ZoneFormState {
  id?: string;
  branchId: string;
  name: string;
  deliveryFee: string;
  estimatedMinutes: string;
  sortOrder: string;
  isActive: boolean;
}

const EMPTY_BRANCH_FORM: BranchFormState = {
  name: '',
  address: '',
  phone: '',
  googleMapsUrl: '',
  latitude: '',
  longitude: '',
  sortOrder: '0',
  isActive: true,
};

const EMPTY_ZONE_FORM: ZoneFormState = {
  branchId: '',
  name: '',
  deliveryFee: '0',
  estimatedMinutes: '30',
  sortOrder: '0',
  isActive: true,
};

export function AdminBranchesZonesPanel({
  mode,
  lang,
  onSwitchToBranches,
}: AdminBranchesZonesPanelProps) {
  const isRtl = lang === 'ar';

  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [zones, setZones] = useState<DeliveryZoneRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Branch form modal
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [branchForm, setBranchForm] = useState<BranchFormState>(EMPTY_BRANCH_FORM);
  const [branchFormError, setBranchFormError] = useState<string | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);

  // Zone form modal
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [zoneForm, setZoneForm] = useState<ZoneFormState>(EMPTY_ZONE_FORM);
  const [zoneFormError, setZoneFormError] = useState<string | null>(null);
  const [savingZone, setSavingZone] = useState(false);

  // Delete confirmation modals
  const [pendingDeleteBranch, setPendingDeleteBranch] =
    useState<BranchRecord | null>(null);
  const [branchDeleteBlockedMsg, setBranchDeleteBlockedMsg] = useState<
    string | null
  >(null);
  const [deletingBranch, setDeletingBranch] = useState(false);

  const [pendingDeleteZone, setPendingDeleteZone] =
    useState<DeliveryZoneRecord | null>(null);
  const [deletingZone, setDeletingZone] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [zoneSearchQuery, setZoneSearchQuery] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bList, zList] = await Promise.all([
        apiFetchBranches(),
        apiFetchDeliveryZones(),
      ]);
      setBranches(bList);
      setZones(zList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, mode]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // --- Branch Handlers ---
  const openCreateBranch = () => {
    setBranchForm({
      ...EMPTY_BRANCH_FORM,
      sortOrder: String(branches.length),
    });
    setBranchFormError(null);
    setBranchModalOpen(true);
  };

  const openEditBranch = (branch: BranchRecord) => {
    setBranchForm({
      id: branch.id,
      name: branch.name,
      address: branch.address,
      phone: branch.phone,
      googleMapsUrl: branch.googleMapsUrl || '',
      latitude:
        branch.latitude !== null && branch.latitude !== undefined
          ? String(branch.latitude)
          : '',
      longitude:
        branch.longitude !== null && branch.longitude !== undefined
          ? String(branch.longitude)
          : '',
      sortOrder: String(branch.sortOrder ?? 0),
      isActive: branch.isActive,
    });
    setBranchFormError(null);
    setBranchModalOpen(true);
  };

  const handleBranchMapsUrlChange = (nextUrl: string) => {
    const extracted = extractCoordsFromGoogleMapsUrl(nextUrl);
    setBranchForm((prev) => ({
      ...prev,
      googleMapsUrl: nextUrl,
      latitude: extracted ? String(extracted.latitude) : prev.latitude,
      longitude: extracted ? String(extracted.longitude) : prev.longitude,
    }));
    if (branchFormError) setBranchFormError(null);
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = branchForm.name.trim();
    if (!cleanName) {
      setBranchFormError(isRtl ? 'اسم الفرع مطلوب' : 'Branch name is required');
      return;
    }

    const mapsCheck = validateGoogleMapsUrl(branchForm.googleMapsUrl);
    if (!mapsCheck.ok) {
      setBranchFormError(mapsCheck.error);
      return;
    }

    const latRaw = branchForm.latitude.trim();
    const lngRaw = branchForm.longitude.trim();
    let latNum: number | null = null;
    let lngNum: number | null = null;

    if ((latRaw && !lngRaw) || (!latRaw && lngRaw)) {
      setBranchFormError(
        isRtl
          ? 'يرجى إدخال خط العرض وخط الطول معاً أو تركهما فارغين'
          : 'Please enter both latitude and longitude, or leave both empty'
      );
      return;
    }
    if (latRaw && lngRaw) {
      latNum = Number(latRaw);
      lngNum = Number(lngRaw);
      if (
        !Number.isFinite(latNum) ||
        latNum < -90 ||
        latNum > 90 ||
        !Number.isFinite(lngNum) ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        setBranchFormError(
          isRtl
            ? 'إحداثيات الموقع غير صالحة (خط العرض بين -90 و 90، وخط الطول بين -180 و 180)'
            : 'Invalid coordinates (latitude -90..90, longitude -180..180)'
        );
        return;
      }
    } else if (mapsCheck.url) {
      const extracted = extractCoordsFromGoogleMapsUrl(mapsCheck.url);
      if (extracted) {
        latNum = extracted.latitude;
        lngNum = extracted.longitude;
      }
    }

    const sortNum = Number(branchForm.sortOrder);
    setSavingBranch(true);
    setBranchFormError(null);
    try {
      const res = await apiSaveBranch({
        id: branchForm.id,
        name: cleanName,
        address: branchForm.address.trim(),
        phone: branchForm.phone.trim(),
        googleMapsUrl: mapsCheck.url,
        latitude: latNum,
        longitude: lngNum,
        isActive: branchForm.isActive,
        sortOrder: Number.isFinite(sortNum) ? Math.trunc(sortNum) : 0,
      });
      if (!res.ok) {
        setBranchFormError(
          res.error || (isRtl ? 'تعذر حفظ الفرع' : 'Failed to save branch')
        );
        return;
      }
      setBranchModalOpen(false);
      await loadData();
      showToast(
        'success',
        branchForm.id
          ? isRtl
            ? 'تم تحديث بيانات الفرع بنجاح'
            : 'Branch updated'
          : isRtl
          ? 'تم إضافة الفرع بنجاح'
          : 'Branch added'
      );
    } finally {
      setSavingBranch(false);
    }
  };

  const handleToggleBranch = async (branch: BranchRecord, nextState?: boolean) => {
    setTogglingId(branch.id);
    try {
      const target = typeof nextState === 'boolean' ? nextState : !branch.isActive;
      const res = await apiToggleBranch(branch.id, target);
      if (!res.ok) {
        showToast(
          'error',
          res.error || (isRtl ? 'تعذر تحديث حالة الفرع' : 'Failed to update branch')
        );
        return;
      }
      await loadData();
      showToast(
        'success',
        target
          ? isRtl
            ? `تم تفعيل فرع "${branch.name}"`
            : `Enabled branch "${branch.name}"`
          : isRtl
          ? `تم إيقاف فرع "${branch.name}"`
          : `Disabled branch "${branch.name}"`
      );
    } finally {
      setTogglingId(null);
    }
  };

  const openDeleteBranchModal = (branch: BranchRecord) => {
    setPendingDeleteBranch(branch);
    const zCount = branch.zonesCount ?? 0;
    const oCount = branch.ordersCount ?? 0;
    if (zCount > 0 || oCount > 0) {
      const parts: string[] = [];
      if (zCount > 0) {
        parts.push(isRtl ? `${zCount} منطقة توصيل` : `${zCount} delivery zone(s)`);
      }
      if (oCount > 0) {
        parts.push(isRtl ? `${oCount} طلب` : `${oCount} order(s)`);
      }
      setBranchDeleteBlockedMsg(
        isRtl
          ? `لا يمكن حذف هذا الفرع لأنه مرتبط بـ ${parts.join(' و ')}. يمكنك إيقاف الفرع بدلاً من حذفه للحفاظ على المناطق والطلبات السابقة.`
          : `This branch cannot be deleted because it has ${parts.join(' and ')}. Disable it instead to preserve existing zones and orders.`
      );
    } else {
      setBranchDeleteBlockedMsg(null);
    }
  };

  const handleConfirmDeleteBranch = async () => {
    if (!pendingDeleteBranch) return;
    setDeletingBranch(true);
    try {
      const res = await apiDeleteBranch(pendingDeleteBranch.id);
      if (!res.ok) {
        if (res.blocked) {
          setBranchDeleteBlockedMsg(
            res.error ||
              (isRtl
                ? 'لا يمكن حذف الفرع لوجود مناطق توصيل أو طلبات مرتبطة به. يمكنك إيقافه بدلاً من الحذف.'
                : 'Cannot delete branch because it has linked zones or orders. Disable it instead.')
          );
          await loadData();
          return;
        }
        showToast(
          'error',
          res.error || (isRtl ? 'تعذر حذف الفرع' : 'Failed to delete branch')
        );
        return;
      }
      const deletedName = pendingDeleteBranch.name;
      setPendingDeleteBranch(null);
      setBranchDeleteBlockedMsg(null);
      await loadData();
      showToast(
        'success',
        isRtl ? `تم حذف فرع "${deletedName}"` : `Deleted branch "${deletedName}"`
      );
    } finally {
      setDeletingBranch(false);
    }
  };

  const handleDisableInsteadOfDelete = async () => {
    if (!pendingDeleteBranch) return;
    const branch = pendingDeleteBranch;
    setDeletingBranch(true);
    try {
      const res = await apiToggleBranch(branch.id, false);
      if (!res.ok) {
        showToast('error', res.error || 'تعذر إيقاف الفرع');
        return;
      }
      setPendingDeleteBranch(null);
      setBranchDeleteBlockedMsg(null);
      await loadData();
      showToast(
        'success',
        isRtl
          ? `تم إيقاف فرع "${branch.name}" بدلاً من حذفه`
          : `Disabled "${branch.name}" instead of deleting`
      );
    } finally {
      setDeletingBranch(false);
    }
  };

  // --- Zone Handlers ---
  const openCreateZone = (defaultBranchId?: string) => {
    const firstBranchId = defaultBranchId || branches[0]?.id || '';
    setZoneForm({
      ...EMPTY_ZONE_FORM,
      branchId: firstBranchId,
      sortOrder: String(
        zones.filter((z) => z.branchId === firstBranchId).length
      ),
    });
    setZoneFormError(null);
    setZoneModalOpen(true);
  };

  const openEditZone = (zone: DeliveryZoneRecord) => {
    setZoneForm({
      id: zone.id,
      branchId: zone.branchId,
      name: zone.name,
      deliveryFee: String(zone.deliveryFee),
      estimatedMinutes: String(zone.estimatedMinutes),
      sortOrder: String(zone.sortOrder ?? 0),
      isActive: zone.isActive,
    });
    setZoneFormError(null);
    setZoneModalOpen(true);
  };

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = zoneForm.name.trim();
    if (!zoneForm.branchId) {
      setZoneFormError(isRtl ? 'اختر الفرع التابع له المنطقة' : 'Select a branch');
      return;
    }
    if (!cleanName) {
      setZoneFormError(
        isRtl ? 'اسم منطقة التوصيل مطلوب' : 'Delivery zone name is required'
      );
      return;
    }
    const fee = Number(zoneForm.deliveryFee);
    const minutes = Number(zoneForm.estimatedMinutes);
    const sortNum = Number(zoneForm.sortOrder);
    if (!Number.isFinite(fee) || fee < 0) {
      setZoneFormError(
        isRtl ? 'سعر التوصيل يجب أن يكون رقماً غير سالب' : 'Invalid delivery fee'
      );
      return;
    }
    if (!Number.isFinite(minutes) || minutes < 0) {
      setZoneFormError(
        isRtl
          ? 'وقت التوصيل المتوقع يجب أن يكون رقماً صحيحاً'
          : 'Invalid estimated delivery minutes'
      );
      return;
    }

    setSavingZone(true);
    setZoneFormError(null);
    try {
      const res = await apiSaveDeliveryZone({
        id: zoneForm.id,
        branchId: zoneForm.branchId,
        name: cleanName,
        deliveryFee: Math.round(fee * 100) / 100,
        estimatedMinutes: Math.max(0, Math.trunc(minutes)),
        isActive: zoneForm.isActive,
        sortOrder: Number.isFinite(sortNum) ? Math.trunc(sortNum) : 0,
      });
      if (!res.ok) {
        setZoneFormError(
          res.error ||
            (isRtl ? 'تعذر حفظ منطقة التوصيل' : 'Failed to save delivery zone')
        );
        return;
      }
      setZoneModalOpen(false);
      await loadData();
      showToast(
        'success',
        zoneForm.id
          ? isRtl
            ? 'تم تحديث منطقة التوصيل بنجاح'
            : 'Delivery zone updated'
          : isRtl
          ? 'تم إضافة منطقة التوصيل بنجاح'
          : 'Delivery zone added'
      );
    } finally {
      setSavingZone(false);
    }
  };

  const handleToggleZone = async (zone: DeliveryZoneRecord) => {
    setTogglingId(zone.id);
    try {
      const next = !zone.isActive;
      const res = await apiToggleDeliveryZone(zone.id, next);
      if (!res.ok) {
        showToast(
          'error',
          res.error ||
            (isRtl ? 'تعذر تحديث حالة المنطقة' : 'Failed to update zone')
        );
        return;
      }
      await loadData();
      showToast(
        'success',
        next
          ? isRtl
            ? `تم تفعيل منطقة "${zone.name}"`
            : `Enabled "${zone.name}"`
          : isRtl
          ? `تم إيقاف منطقة "${zone.name}"`
          : `Disabled "${zone.name}"`
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDeleteZone = async () => {
    if (!pendingDeleteZone) return;
    setDeletingZone(true);
    try {
      const res = await apiDeleteDeliveryZone(pendingDeleteZone.id);
      if (!res.ok) {
        showToast(
          'error',
          res.error || (isRtl ? 'تعذر حذف المنطقة' : 'Failed to delete zone')
        );
        return;
      }
      const deletedName = pendingDeleteZone.name;
      setPendingDeleteZone(null);
      await loadData();
      showToast(
        'success',
        isRtl
          ? `تم حذف منطقة "${deletedName}"`
          : `Deleted zone "${deletedName}"`
      );
    } finally {
      setDeletingZone(false);
    }
  };

  const groupedZones = useMemo(() => {
    const q = zoneSearchQuery.trim().toLowerCase();
    return branches
      .map((branch) => {
        const branchZones = zones
          .filter((z) => z.branchId === branch.id)
          .filter((z) => !q || z.name.toLowerCase().includes(q));
        return { branch, zones: branchZones };
      })
      .filter((group) => !q || group.zones.length > 0);
  }, [branches, zones, zoneSearchQuery]);

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* BRANCHES SECTION */}
      {mode === 'branches' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {isRtl ? 'الفروع' : 'Branches'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {isRtl
                  ? 'إدارة فروع المطعم والعناوين وإحداثيات الموقع الجغرافي لتحديد أقرب فرع للعميل'
                  : 'Manage restaurant branches, addresses, and optional GPS coordinates'}
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                />
                <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
              </button>
              <button
                type="button"
                onClick={openCreateBranch}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>{isRtl ? 'إضافة فرع' : 'Add Branch'}</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm font-bold text-slate-500">
              {isRtl ? 'جاري تحميل الفروع...' : 'Loading branches...'}
            </div>
          ) : branches.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
              <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-base font-extrabold text-slate-800">
                {isRtl ? 'لا توجد فروع مسجلة بعد' : 'No branches added yet'}
              </p>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                {isRtl
                  ? 'أضف أول فرع بالاسم والعنوان والتليفون لتتمكن بعد ذلك من إضافة مناطق التوصيل التابعة له.'
                  : 'Add your first branch so you can assign delivery zones to it.'}
              </p>
              <button
                type="button"
                onClick={openCreateBranch}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isRtl ? 'إضافة أول فرع' : 'Add First Branch'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {branches.map((branch) => {
                const hasCoords =
                  branch.latitude !== null && branch.longitude !== null;
                return (
                  <div
                    key={branch.id}
                    className={`rounded-2xl bg-white border p-5 shadow-xs space-y-4 transition-colors ${
                      branch.isActive
                        ? 'border-slate-200'
                        : 'border-slate-200 bg-slate-50/80 opacity-85'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                            {branch.name}
                          </h2>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold border ${
                              branch.isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {branch.isActive
                              ? isRtl
                                ? 'مفعل'
                                : 'Active'
                              : isRtl
                              ? 'متوقف'
                              : 'Inactive'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-semibold">
                          <span>
                            {isRtl
                              ? `مناطق التوصيل: ${branch.zonesCount ?? 0}`
                              : `Zones: ${branch.zonesCount ?? 0}`}
                          </span>
                          <span>•</span>
                          <span>
                            {isRtl
                              ? `الطلبات: ${branch.ordersCount ?? 0}`
                              : `Orders: ${branch.ordersCount ?? 0}`}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={togglingId === branch.id}
                          onClick={() => void handleToggleBranch(branch)}
                          title={
                            branch.isActive
                              ? isRtl
                                ? 'إيقاف الفرع'
                                : 'Disable Branch'
                              : isRtl
                              ? 'تفعيل الفرع'
                              : 'Enable Branch'
                          }
                          className={`p-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                            branch.isActive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Power className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditBranch(branch)}
                          title={isRtl ? 'تعديل' : 'Edit'}
                          className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteBranchModal(branch)}
                          title={isRtl ? 'حذف' : 'Delete'}
                          className="p-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs text-slate-700 bg-slate-50 rounded-xl p-3.5 border border-slate-100">
                      <div className="flex items-start gap-2">
                        <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        <span>
                          {branch.address ||
                            (isRtl ? 'لم يتم إدخال عنوان' : 'No address provided')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Phone className="w-4 h-4 text-slate-500 shrink-0" />
                        <span dir="ltr" className="tabular-nums">
                          {branch.phone ||
                            (isRtl ? 'بدون رقم تليفون' : 'No phone provided')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Navigation className="w-4 h-4 text-slate-500 shrink-0" />
                          {hasCoords ? (
                            <span dir="ltr" className="font-mono text-[11px] tabular-nums">
                              {branch.latitude}, {branch.longitude}
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              {isRtl
                                ? 'إحداثيات GPS غير محددة (اختياري)'
                                : 'GPS coordinates not set (optional)'}
                            </span>
                          )}
                        </div>
                        {branch.googleMapsUrl && (
                          <a
                            href={branch.googleMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-[11px] font-extrabold"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>{isRtl ? 'فتح المابس' : 'Open Maps'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* DELIVERY ZONES SECTION */}
      {mode === 'zones' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {isRtl ? 'مناطق التوصيل' : 'Delivery Zones'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {isRtl
                  ? 'تحديد مناطق التوصيل التابعة لكل فرع بسعر توصيل ثابت ووقت توصيل متوقع'
                  : 'Configure delivery zones grouped under each branch with fixed fees and ETA'}
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                />
                <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
              </button>
              <button
                type="button"
                disabled={branches.length === 0}
                onClick={() => openCreateZone()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>{isRtl ? 'إضافة منطقة توصيل' : 'Add Zone'}</span>
              </button>
            </div>
          </div>

          {/* Search Bar by Zone Name */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search
                className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 ${
                  isRtl ? 'right-3.5' : 'left-3.5'
                }`}
              />
              <input
                type="text"
                value={zoneSearchQuery}
                onChange={(e) => setZoneSearchQuery(e.target.value)}
                placeholder={
                  isRtl ? 'ابحث باسم منطقة التوصيل...' : 'Search zone by name...'
                }
                className={`w-full h-10 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 ${
                  isRtl ? 'pr-10 pl-3' : 'pl-10 pr-3'
                }`}
              />
            </div>

            <div className="text-xs font-bold text-slate-500">
              {isRtl
                ? `إجمالي المناطق: ${zones.length} في ${branches.length} فرع`
                : `${zones.length} zone(s) across ${branches.length} branch(es)`}
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm font-bold text-slate-500">
              {isRtl ? 'جاري تحميل مناطق التوصيل...' : 'Loading delivery zones...'}
            </div>
          ) : branches.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
              <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-base font-extrabold text-slate-800">
                {isRtl
                  ? 'لا توجد فروع مضافة حتى الآن'
                  : 'No branches available yet'}
              </p>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                {isRtl
                  ? 'يجب إضافة فرع واحد على الأقل أولاً قبل إنشاء مناطق التوصيل.'
                  : 'Add at least one branch first before creating delivery zones.'}
              </p>
              {onSwitchToBranches && (
                <button
                  type="button"
                  onClick={onSwitchToBranches}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer"
                >
                  <Building2 className="w-4 h-4" />
                  <span>{isRtl ? 'الانتقال إلى الفروع' : 'Go to Branches'}</span>
                </button>
              )}
            </div>
          ) : groupedZones.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
              <Search className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-sm font-extrabold text-slate-700">
                {isRtl
                  ? 'لا توجد مناطق توصيل مطابقة لبحثك'
                  : 'No delivery zones match your search'}
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {groupedZones.map(({ branch, zones: branchZones }) => (
                <div
                  key={branch.id}
                  className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden"
                >
                  <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Building2 className="w-4 h-4 text-slate-700 shrink-0" />
                      <h2 className="text-base font-extrabold text-slate-900">
                        {branch.name}
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold border ${
                          branch.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {branch.isActive
                          ? isRtl
                            ? 'فرع مفعل'
                            : 'Active Branch'
                          : isRtl
                          ? 'فرع متوقف'
                          : 'Inactive Branch'}
                      </span>
                      <span className="text-xs font-bold text-slate-500">
                        ({branchZones.length}{' '}
                        {isRtl ? 'منطقة' : 'zone(s)'})
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => openCreateZone(branch.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'إضافة منطقة للفرع' : 'Add Zone'}</span>
                    </button>
                  </div>

                  {branchZones.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 font-semibold">
                      {isRtl
                        ? 'لا توجد مناطق توصيل مضافة لهذا الفرع بعد.'
                        : 'No delivery zones added for this branch yet.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {branchZones.map((zone) => (
                        <div
                          key={zone.id}
                          className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                            zone.isActive ? '' : 'bg-slate-50/70 opacity-75'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-extrabold text-slate-900">
                                {zone.name}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold border ${
                                  zone.isActive
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {zone.isActive
                                  ? isRtl
                                    ? 'مفعلة'
                                    : 'Active'
                                  : isRtl
                                  ? 'متوقفة'
                                  : 'Inactive'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-bold">
                              <span className="inline-flex items-center gap-1 tabular-nums text-emerald-700">
                                <DollarSign className="w-3.5 h-3.5" />
                                {zone.deliveryFee} {isRtl ? 'ج.م' : 'EGP'}
                              </span>
                              <span className="inline-flex items-center gap-1 tabular-nums text-slate-600">
                                <Clock className="w-3.5 h-3.5" />
                                {zone.estimatedMinutes}{' '}
                                {isRtl ? 'دقيقة' : 'min'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={togglingId === zone.id}
                              onClick={() => void handleToggleZone(zone)}
                              title={
                                zone.isActive
                                  ? isRtl
                                    ? 'إيقاف المنطقة'
                                    : 'Disable Zone'
                                  : isRtl
                                  ? 'تفعيل المنطقة'
                                  : 'Enable Zone'
                              }
                              className={`p-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                                zone.isActive
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              <Power className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditZone(zone)}
                              title={isRtl ? 'تعديل' : 'Edit'}
                              className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteZone(zone)}
                              title={isRtl ? 'حذف' : 'Delete'}
                              className="p-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BRANCH ADD / EDIT MODAL */}
      {branchModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setBranchModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-extrabold text-slate-900">
                {branchForm.id
                  ? isRtl
                    ? 'تعديل بيانات الفرع'
                    : 'Edit Branch'
                  : isRtl
                  ? 'إضافة فرع جديد'
                  : 'Add New Branch'}
              </h2>
              <button
                type="button"
                onClick={() => setBranchModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBranch} className="space-y-3.5 text-xs sm:text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isRtl ? 'اسم الفرع *' : 'Branch Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={branchForm.name}
                  onChange={(e) =>
                    setBranchForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder={isRtl ? 'مثال: فرع مدينة نصر' : 'e.g. Nasr City Branch'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isRtl ? 'عنوان الفرع' : 'Address'}
                </label>
                <input
                  type="text"
                  value={branchForm.address}
                  onChange={(e) =>
                    setBranchForm((prev) => ({ ...prev, address: e.target.value }))
                  }
                  placeholder={
                    isRtl
                      ? 'الشارع، المنطقة، علامة مميزة...'
                      : 'Street, district, landmark...'
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'تليفون الفرع' : 'Phone'}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={branchForm.phone}
                    onChange={(e) =>
                      setBranchForm((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    placeholder="01012345678"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'ترتيب العرض' : 'Sort Order'}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={branchForm.sortOrder}
                    onChange={(e) =>
                      setBranchForm((prev) => ({
                        ...prev,
                        sortOrder: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isRtl ? 'لينك جوجل مابس (اختياري)' : 'Google Maps Link (optional)'}
                </label>
                {(() => {
                  const rawMaps = branchForm.googleMapsUrl.trim();
                  const mapsCheck = validateGoogleMapsUrl(rawMaps);
                  const extracted = rawMaps ? extractCoordsFromGoogleMapsUrl(rawMaps) : null;
                  const canOpen = Boolean(rawMaps && mapsCheck.ok);
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          dir="ltr"
                          value={branchForm.googleMapsUrl}
                          onChange={(e) => handleBranchMapsUrlChange(e.target.value)}
                          placeholder="https://maps.google.com/... or https://maps.app.goo.gl/..."
                          className="flex-1 h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white text-xs sm:text-sm"
                        />
                        {canOpen ? (
                          <a
                            href={mapsCheck.ok ? mapsCheck.url : '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-10 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'فتح اللينك' : 'Open Link'}</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-100 text-slate-400 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-not-allowed"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'فتح اللينك' : 'Open Link'}</span>
                          </button>
                        )}
                      </div>
                      {rawMaps && !mapsCheck.ok ? (
                        <p className="text-[11px] font-bold text-red-600">{mapsCheck.error}</p>
                      ) : extracted ? (
                        <p className="text-[11px] font-bold text-emerald-700">
                          {isRtl
                            ? `تم استخراج الإحداثيات تلقائياً من اللينك (${extracted.latitude}, ${extracted.longitude})`
                            : `Coordinates auto-extracted (${extracted.latitude}, ${extracted.longitude})`}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          {isRtl
                            ? 'لو اللينك فيه @lat,lng أو q= أو ll= هيتم استخراج الإحداثيات تلقائياً. الروابط المختصرة بتتحفظ كما هي.'
                            : 'Links with @lat,lng, q=, or ll= auto-fill coordinates. Shortened links are saved as-is.'}
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'خط العرض Latitude (اختياري)' : 'Latitude (optional)'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={branchForm.latitude}
                    onChange={(e) =>
                      setBranchForm((prev) => ({
                        ...prev,
                        latitude: e.target.value,
                      }))
                    }
                    placeholder="30.0444"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'خط الطول Longitude (اختياري)' : 'Longitude (optional)'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={branchForm.longitude}
                    onChange={(e) =>
                      setBranchForm((prev) => ({
                        ...prev,
                        longitude: e.target.value,
                      }))
                    }
                    placeholder="31.2357"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={branchForm.isActive}
                  onChange={(e) =>
                    setBranchForm((prev) => ({
                      ...prev,
                      isActive: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-slate-900"
                />
                <span className="text-xs font-bold text-slate-800">
                  {isRtl
                    ? 'الفرع مفعل ويظهر للعملاء'
                    : 'Branch is active and visible to customers'}
                </span>
              </label>

              {branchFormError && (
                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {branchFormError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBranchModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingBranch}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                >
                  {savingBranch
                    ? isRtl
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isRtl
                    ? 'حفظ الفرع'
                    : 'Save Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ZONE ADD / EDIT MODAL */}
      {zoneModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoneModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-extrabold text-slate-900">
                {zoneForm.id
                  ? isRtl
                    ? 'تعديل منطقة التوصيل'
                    : 'Edit Delivery Zone'
                  : isRtl
                  ? 'إضافة منطقة توصيل جديدة'
                  : 'Add Delivery Zone'}
              </h2>
              <button
                type="button"
                onClick={() => setZoneModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveZone} className="space-y-3.5 text-xs sm:text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isRtl ? 'الفرع التابع له المنطقة *' : 'Branch *'}
                </label>
                <select
                  required
                  value={zoneForm.branchId}
                  onChange={(e) =>
                    setZoneForm((prev) => ({ ...prev, branchId: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                >
                  <option value="">
                    {isRtl ? '-- اختر الفرع --' : '-- Select Branch --'}
                  </option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {!b.isActive
                        ? isRtl
                          ? ' (متوقف)'
                          : ' (Inactive)'
                        : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isRtl ? 'اسم المنطقة *' : 'Zone Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={zoneForm.name}
                  onChange={(e) =>
                    setZoneForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder={
                    isRtl ? 'مثال: الحي السابع / الزمالك' : 'e.g. Zamalek / Downtown'
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'سعر التوصيل الثابت (ج.م) *' : 'Delivery Fee *'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    dir="ltr"
                    required
                    value={zoneForm.deliveryFee}
                    onChange={(e) =>
                      setZoneForm((prev) => ({
                        ...prev,
                        deliveryFee: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'وقت التوصيل المتوقع (دقيقة) *' : 'ETA (minutes) *'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    dir="ltr"
                    required
                    value={zoneForm.estimatedMinutes}
                    onChange={(e) =>
                      setZoneForm((prev) => ({
                        ...prev,
                        estimatedMinutes: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isRtl ? 'ترتيب العرض' : 'Sort Order'}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={zoneForm.sortOrder}
                    onChange={(e) =>
                      setZoneForm((prev) => ({
                        ...prev,
                        sortOrder: e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={zoneForm.isActive}
                  onChange={(e) =>
                    setZoneForm((prev) => ({
                      ...prev,
                      isActive: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-slate-900"
                />
                <span className="text-xs font-bold text-slate-800">
                  {isRtl
                    ? 'المنطقة مفعلة ومتاحة للطلب'
                    : 'Zone is active for customer orders'}
                </span>
              </label>

              {zoneFormError && (
                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {zoneFormError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setZoneModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingZone}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                >
                  {savingZone
                    ? isRtl
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isRtl
                    ? 'حفظ المنطقة'
                    : 'Save Zone'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BRANCH DELETE CONFIRMATION / BLOCK MODAL */}
      {pendingDeleteBranch && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingBranch) {
              setPendingDeleteBranch(null);
              setBranchDeleteBlockedMsg(null);
            }
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-red-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {branchDeleteBlockedMsg
                  ? isRtl
                    ? 'لا يمكن حذف هذا الفرع'
                    : 'Branch Cannot Be Deleted'
                  : isRtl
                  ? `تأكيد حذف فرع "${pendingDeleteBranch.name}"`
                  : `Delete "${pendingDeleteBranch.name}"?`}
              </h2>
            </div>

            {branchDeleteBlockedMsg ? (
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed bg-amber-50 border border-amber-200 rounded-xl p-3.5 font-semibold">
                {branchDeleteBlockedMsg}
              </p>
            ) : (
              <p className="text-xs sm:text-sm text-slate-600">
                {isRtl
                  ? 'هل أنت متأكد من حذف هذا الفرع نهائياً؟ لا يمكن التراجع عن هذه الخطوة.'
                  : 'Are you sure you want to permanently delete this branch?'}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBranch}
                onClick={() => {
                  setPendingDeleteBranch(null);
                  setBranchDeleteBlockedMsg(null);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>

              {branchDeleteBlockedMsg ? (
                pendingDeleteBranch.isActive && (
                  <button
                    type="button"
                    disabled={deletingBranch}
                    onClick={() => void handleDisableInsteadOfDelete()}
                    className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>
                      {isRtl
                        ? 'إيقاف الفرع بدلاً من الحذف'
                        : 'Disable Branch Instead'}
                    </span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  disabled={deletingBranch}
                  onClick={() => void handleConfirmDeleteBranch()}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                >
                  {deletingBranch
                    ? isRtl
                      ? 'جاري الحذف...'
                      : 'Deleting...'
                    : isRtl
                    ? 'تأكيد الحذف'
                    : 'Confirm Delete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ZONE DELETE CONFIRMATION MODAL */}
      {pendingDeleteZone && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingZone) setPendingDeleteZone(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-red-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {isRtl
                  ? `تأكيد حذف منطقة "${pendingDeleteZone.name}"`
                  : `Delete zone "${pendingDeleteZone.name}"?`}
              </h2>
            </div>

            <p className="text-xs sm:text-sm text-slate-600">
              {isRtl
                ? 'هل أنت متأكد من حذف منطقة التوصيل هذه؟ لن تتأثر الطلبات المسجلة مسبقاً.'
                : 'Are you sure you want to delete this delivery zone? Existing orders will remain intact.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingZone}
                onClick={() => setPendingDeleteZone(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={deletingZone}
                onClick={() => void handleConfirmDeleteZone()}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {deletingZone
                  ? isRtl
                    ? 'جاري الحذف...'
                    : 'Deleting...'
                  : isRtl
                  ? 'تأكيد الحذف'
                  : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
