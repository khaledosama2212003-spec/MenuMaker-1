import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  Images,
  LayoutGrid,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  Palette,
  Phone,
  Plus,
  Power,
  Printer,
  QrCode,
  Share2,
  Sliders,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  GalleryPhoto,
  Language,
  MenuBranch,
  MenuCategory,
  MenuData,
  MenuItem,
  MenuLanguageMode,
  MenuStatus,
  ProductSize,
  SocialLinksConfig,
  ThemeId,
  resolveMenuStatus,
} from '../types/menu';
import { getCopy } from '../utils/i18n';
import { MENU_THEMES } from '../utils/themes';
import {
  fixGalleryPhoto,
  fixLogoImage,
  fixProductImage,
} from '../utils/imageEnhancer';
import {
  deleteMediaAndDb,
  normalizeMediaUrl,
  uploadMediaToR2,
} from '../utils/r2Media';
import {
  downloadQrForPrinting,
  printQrPoster,
} from '../utils/menuExporter';
import { generateQrWithLogoDataUrl } from '../utils/qrHelper';
import {
  buildWhatsAppShareHref,
  resolveShortDomain,
} from '../utils/shortLink';
import {
  DEFAULT_HERO_FOOD_IMAGE,
  deleteHeroVideoBlob,
  loadHeroVideoUrl,
  processHeroVideoFile,
  resolveRestaurantVideoKey,
  saveHeroVideoBlob,
  uploadHeroVideoToR2,
} from '../utils/heroVideoStorage';
import { apiFetchOrderedSizeIds } from '../utils/apiClient';
import { LanguageSwitch } from './LanguageSwitch';

interface ControlPanelProps {
  menu: MenuData;
  lang: Language;
  shortLinkUrl: string;
  testLinkUrl: string;
  isLinkHealthy: boolean;
  hasUnsavedChanges: boolean;
  justSavedSuccess: boolean;
  validationError: string | null;
  onChangeLang: (lang: Language) => void;
  onChangeMenu: (updater: (prev: MenuData) => MenuData) => void;
  onConfirmEdits: () => void;
  onVerifyAndRepairLink: () => {
    shortUrl: string;
    testUrl: string;
    repaired: boolean;
  };
  onBackToDashboard: () => void;
  onOpenDesignImages: () => void;
  onOpenDesignCustomizer: () => void;
  onGenerateQr: () => void;
  onSaveMenuStatus: (
    nextStatus: MenuStatus
  ) => Promise<{ ok: boolean; error?: string }>;
}

const READY_WELCOME_PHRASES = {
  ar: [
    'نورتونا، أهلاً بيكم في مطعمكم الثاني',
    'أهلاً بيكم، أكلنا معمول بحب',
    'جعان؟ احنا جاهزين، اطلب اللي نفسك فيه',
  ],
  en: [
    'Welcome, we are happy to serve you',
    'Made with love, just for you',
    'Hungry? We are ready, order what you crave',
  ],
};

export function ControlPanel({
  menu,
  lang,
  shortLinkUrl,
  testLinkUrl,
  isLinkHealthy,
  hasUnsavedChanges,
  justSavedSuccess,
  validationError,
  onChangeLang,
  onChangeMenu,
  onConfirmEdits,
  onVerifyAndRepairLink,
  onBackToDashboard,
  onOpenDesignImages,
  onOpenDesignCustomizer,
  onGenerateQr,
  onSaveMenuStatus,
}: ControlPanelProps) {
  const copy = getCopy(lang);
  const isRtl = lang === 'ar';

  const menuLangMode: MenuLanguageMode = menu.menuLanguageMode || 'both';
  const showArFields = menuLangMode === 'ar' || menuLangMode === 'both';
  const showEnFields = menuLangMode === 'en' || menuLangMode === 'both';

  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCatAr, setNewCatAr] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [openCatId, setOpenCatId] = useState<string>(menu.categories[0]?.id || '');
  const [enhancingItemIds, setEnhancingItemIds] = useState<Record<string, boolean>>({});
  const [enhancingLogo, setEnhancingLogo] = useState(false);
  const [uploadingBg, setUploadingBg] = useState<'brand' | 'menu' | null>(null);
  const [uploadingHeroVideo, setUploadingHeroVideo] = useState(false);
  const [heroVideoProgress, setHeroVideoProgress] = useState(0);
  const [heroVideoError, setHeroVideoError] = useState<string | null>(null);
  const [uploadingHeroCover, setUploadingHeroCover] = useState(false);
  const [copiedShortLink, setCopiedShortLink] = useState(false);
  const [linkBrokenFixing, setLinkBrokenFixing] = useState(false);
  const [linkTestedOk, setLinkTestedOk] = useState(false);
  const [showReadyPhrases, setShowReadyPhrases] = useState(false);

  // Branches accordion state
  const [openBranchId, setOpenBranchId] = useState<string>('');

  // Optional QR Code preview state (only generated when menu.showQrCode === true)
  const [inlineQrDataUrl, setInlineQrDataUrl] = useState<string>('');
  const [qrBusy, setQrBusy] = useState(false);

  // 60 Restaurant Photo Slots state
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryPage, setGalleryPage] = useState(0);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);

  // Menu Status (Single Source of Truth)
  const currentMenuStatus = resolveMenuStatus(menu);
  const [selectedMenuStatus, setSelectedMenuStatus] =
    useState<MenuStatus>(currentMenuStatus);
  const [savingMenuStatus, setSavingMenuStatus] = useState(false);
  const [menuStatusToast, setMenuStatusToast] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setSelectedMenuStatus(resolveMenuStatus(menu));
  }, [menu.id, menu.shortCode, menu.menuStatus, menu.isActive]);

  // Track which product size IDs are already used in past orders (deletion forbidden)
  const [orderedSizeIds, setOrderedSizeIds] = useState<Set<string>>(new Set());
  const [sizeFeedback, setSizeFeedback] = useState<Record<string, string>>({});
  const [photoUploadError, setPhotoUploadError] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    apiFetchOrderedSizeIds()
      .then((ids) => {
        if (active) setOrderedSizeIds(new Set(ids));
      })
      .catch(() => {
        // Ignore non-blocking fetch error
      });
    return () => {
      active = false;
    };
  }, [menu.id, menu.shortCode]);

  const handleSaveMenuStatusClick = async () => {
    setSavingMenuStatus(true);
    setMenuStatusToast(null);
    try {
      const res = await onSaveMenuStatus(selectedMenuStatus);
      if (res.ok) {
        setMenuStatusToast({
          type: 'success',
          text: 'تم تحديث حالة المنيو بنجاح',
        });
        window.setTimeout(() => setMenuStatusToast(null), 3500);
      } else {
        setMenuStatusToast({
          type: 'error',
          text: res.error || 'تعذر تحديث حالة المنيو',
        });
      }
    } finally {
      setSavingMenuStatus(false);
    }
  };

  const effectiveMenuLang: Language =
    menuLangMode === 'ar' ? 'ar' : menuLangMode === 'en' ? 'en' : lang;
  const restaurantName =
    effectiveMenuLang === 'ar'
      ? menu.restaurantNameAr || menu.restaurantNameEn
      : menu.restaurantNameEn || menu.restaurantNameAr;

  const shareWaHref = buildWhatsAppShareHref(
    shortLinkUrl,
    restaurantName,
    effectiveMenuLang
  );

  // FEATURE 5: Generate QR Code ONLY when showQrCode toggle is ON
  useEffect(() => {
    if (menu.showQrCode !== true) {
      setInlineQrDataUrl('');
      return;
    }
    let active = true;
    generateQrWithLogoDataUrl(shortLinkUrl, menu.logo, 480)
      .then((url) => {
        if (active) setInlineQrDataUrl(url);
      })
      .catch(() => {
        if (active) setInlineQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [menu.showQrCode, shortLinkUrl, menu.logo]);

  // Hydrate per-restaurant hero video from IndexedDB when editing a menu
  useEffect(() => {
    if (menu.heroBgType !== 'video' || menu.heroVideoUrl) return;
    let active = true;
    const videoKey = resolveRestaurantVideoKey(menu);
    loadHeroVideoUrl(videoKey).then((blobUrl) => {
      if (active && blobUrl) {
        onChangeMenu((prev) => ({ ...prev, heroVideoUrl: blobUrl }));
      }
    });
    return () => {
      active = false;
    };
  }, [menu.id, menu.shortCode, menu.heroBgType, menu.heroVideoUrl, onChangeMenu]);

  const handleCopyCorrectLink = async () => {
    const result = onVerifyAndRepairLink();
    if (result.repaired) {
      setLinkBrokenFixing(true);
      setTimeout(() => setLinkBrokenFixing(false), 3200);
    } else {
      setLinkTestedOk(true);
      setTimeout(() => setLinkTestedOk(false), 2400);
    }
    try {
      await navigator.clipboard.writeText(result.shortUrl);
      setCopiedShortLink(true);
      setTimeout(() => setCopiedShortLink(false), 2200);
    } catch {
      // Clipboard fallback
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEnhancingLogo(true);
    try {
      const keepOriginal = menu.keepOriginalLogo !== false;
      const res = await fixLogoImage(file, keepOriginal);
      const sourceToUpload = res.fixedDataUrl || file;
      const prevPublicId = menu.logoPublicId;
      try {
        const cloud = await uploadMediaToR2(sourceToUpload, 'avatars', `logo-${Date.now()}.jpg`);
        if (prevPublicId && prevPublicId !== cloud.public_id) {
          void deleteMediaAndDb(prevPublicId);
        }
        onChangeMenu((prev) => ({
          ...prev,
          logo: cloud.secure_url,
          logoPublicId: cloud.public_id,
          originalLogo: undefined,
        }));
      } catch {
        if (res.fixedDataUrl) {
          onChangeMenu((prev) => ({
            ...prev,
            logo: res.fixedDataUrl,
            originalLogo: res.originalPreviewUrl,
          }));
        }
      }
    } finally {
      setEnhancingLogo(false);
      e.target.value = '';
    }
  };

  const handleDeleteLogo = async () => {
    const publicId = menu.logoPublicId;
    onChangeMenu((prev) => ({
      ...prev,
      logo: '',
      logoPublicId: undefined,
      originalLogo: undefined,
    }));
    if (publicId) {
      await deleteMediaAndDb(publicId);
    }
  };

  const handleUploadBrandOrMenuBg = async (
    target: 'brand' | 'menu',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBg(target);
    try {
      const cloud = await uploadMediaToR2(file, 'uploads');
      const prevPublicId =
        target === 'brand' ? menu.brandBgImagePublicId : menu.menuBgImagePublicId;
      if (prevPublicId && prevPublicId !== cloud.public_id) {
        void deleteMediaAndDb(prevPublicId);
      }
      onChangeMenu((prev) =>
        target === 'brand'
          ? {
              ...prev,
              brandBgImage: cloud.secure_url,
              brandBgImagePublicId: cloud.public_id,
            }
          : {
              ...prev,
              menuBgImage: cloud.secure_url,
              menuBgImagePublicId: cloud.public_id,
              menuBgMode: 'custom',
            }
      );
    } finally {
      setUploadingBg(null);
      e.target.value = '';
    }
  };

  const handleDeleteBrandOrMenuBg = async (target: 'brand' | 'menu') => {
    const publicId =
      target === 'brand' ? menu.brandBgImagePublicId : menu.menuBgImagePublicId;
    onChangeMenu((prev) =>
      target === 'brand'
        ? { ...prev, brandBgImage: '', brandBgImagePublicId: undefined }
        : {
            ...prev,
            menuBgImage: '',
            menuBgImagePublicId: undefined,
            menuBgMode: prev.menuBgMode === 'custom' ? 'solid' : prev.menuBgMode,
          }
    );
    if (publicId) {
      await deleteMediaAndDb(publicId);
    }
  };

  const handleUploadHeroVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setHeroVideoError(null);
    setUploadingHeroVideo(true);
    setHeroVideoProgress(5);
    try {
      const { blob } = await processHeroVideoFile(file, (pct) => {
        setHeroVideoProgress(pct);
      });
      const videoKey = resolveRestaurantVideoKey(menu);
      await saveHeroVideoBlob(videoKey, blob);
      const localUrl = URL.createObjectURL(blob);

      let resolvedUrl = localUrl;
      let resolvedPublicId: string | undefined;
      try {
        const cloud = await uploadHeroVideoToR2(blob);
        if (cloud?.secure_url) {
          resolvedUrl = cloud.secure_url;
          resolvedPublicId = cloud.public_id;
          if (menu.heroVideoPublicId && menu.heroVideoPublicId !== cloud.public_id) {
            void deleteMediaAndDb(menu.heroVideoPublicId);
          }
        }
      } catch {
        // Keep local IndexedDB video URL if cloud video upload is unavailable or over size
      }

      onChangeMenu((prev) => ({
        ...prev,
        heroBgType: 'video',
        heroVideoUrl: resolvedUrl,
        heroVideoPublicId: resolvedPublicId ?? prev.heroVideoPublicId,
        heroVideoAutoPlayMuted: prev.heroVideoAutoPlayMuted ?? true,
        heroVideoLoop: prev.heroVideoLoop ?? true,
        heroVideoUseCover: prev.heroVideoUseCover ?? true,
      }));
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر معالجة الفيديو، جرب ملف MP4 أو MOV بحجم أصغر.';
      setHeroVideoError(msg);
    } finally {
      setUploadingHeroVideo(false);
      setHeroVideoProgress(0);
      e.target.value = '';
    }
  };

  const handleDeleteHeroVideo = async () => {
    const prevPublicId = menu.heroVideoPublicId;
    const videoKey = resolveRestaurantVideoKey(menu);
    await deleteHeroVideoBlob(videoKey);
    onChangeMenu((prev) => ({
      ...prev,
      heroVideoUrl: '',
      heroVideoPublicId: undefined,
    }));
    if (prevPublicId) {
      void deleteMediaAndDb(prevPublicId);
    }
  };

  const handleUploadHeroCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingHeroCover(true);
    try {
      const cloud = await uploadMediaToR2(file, 'uploads');
      const prevPublicId = menu.heroVideoCoverPublicId;
      if (prevPublicId && prevPublicId !== cloud.public_id) {
        void deleteMediaAndDb(prevPublicId);
      }
      onChangeMenu((prev) => ({
        ...prev,
        heroVideoCoverImage: cloud.secure_url,
        heroVideoCoverPublicId: cloud.public_id,
      }));
    } finally {
      setUploadingHeroCover(false);
      e.target.value = '';
    }
  };

  const handleDeleteHeroCover = async () => {
    const prevPublicId = menu.heroVideoCoverPublicId;
    onChangeMenu((prev) => ({
      ...prev,
      heroVideoCoverImage: '',
      heroVideoCoverPublicId: undefined,
    }));
    if (prevPublicId) {
      await deleteMediaAndDb(prevPublicId);
    }
  };

  const updateSocialLinks = (patch: Partial<SocialLinksConfig>) => {
    onChangeMenu((prev) => ({
      ...prev,
      socialLinks: {
        showPhone: true,
        showWhatsapp: true,
        showInstagram: true,
        showTiktok: true,
        showFacebook: true,
        ...(prev.socialLinks || {}),
        ...patch,
      },
    }));
  };

  // Branches handlers (up to 20 branches with Google Maps)
  const branches = menu.branches || [];
  const handleAddBranch = () => {
    if (branches.length >= 20) return;
    const id = `branch-${Date.now()}`;
    const newBranch: MenuBranch = {
      id,
      nameAr: '',
      nameEn: '',
      addressAr: '',
      addressEn: '',
      phone: '',
      whatsapp: '',
      workingHours: '',
      googleMapsUrl: '',
      googleMapsEmbedUrl: '',
    };
    onChangeMenu((prev) => ({
      ...prev,
      branches: [...(prev.branches || []), newBranch],
    }));
    setOpenBranchId(id);
  };

  const handleUpdateBranch = (id: string, patch: Partial<MenuBranch>) => {
    onChangeMenu((prev) => ({
      ...prev,
      branches: (prev.branches || []).map((b) =>
        b.id === id ? { ...b, ...patch } : b
      ),
    }));
  };

  const handleDeleteBranch = (id: string) => {
    onChangeMenu((prev) => ({
      ...prev,
      branches: (prev.branches || []).filter((b) => b.id !== id),
    }));
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const ar = newCatAr.trim();
    const en = newCatEn.trim();
    if (!ar && !en) return;
    const id = `cat-${Date.now()}`;
    const newCategory: MenuCategory = {
      id,
      nameAr: ar || en,
      nameEn: en || ar,
      items: [],
    };
    onChangeMenu((prev) => ({
      ...prev,
      categories: [...prev.categories, newCategory],
    }));
    setNewCatAr('');
    setNewCatEn('');
    setShowAddCategory(false);
    setOpenCatId(id);
  };

  const handleDeleteCategory = (catId: string) => {
    onChangeMenu((prev) => ({
      ...prev,
      categories: prev.categories.filter((c) => c.id !== catId),
    }));
  };

  const handleUpdateCategory = (
    catId: string,
    field: 'nameAr' | 'nameEn',
    value: string
  ) => {
    onChangeMenu((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === catId ? { ...c, [field]: value } : c
      ),
    }));
  };

  const handleAddItem = (catId: string) => {
    const newItem: MenuItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nameAr: 'صنف جديد',
      nameEn: 'New Dish',
      descAr: '',
      descEn: '',
      price: 120,
      image: '',
      isBestSeller: false,
      isAvailable: true,
      isEnhanced: false,
    };
    onChangeMenu((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === catId ? { ...c, items: [...c.items, newItem] } : c
      ),
    }));
  };

  const handleUpdateItem = (
    catId: string,
    itemId: string,
    patch: Partial<MenuItem>
  ) => {
    onChangeMenu((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === catId
          ? {
              ...c,
              items: c.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
            }
          : c
      ),
    }));
  };

  const handleDeleteItem = (catId: string, itemId: string) => {
    onChangeMenu((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === catId
          ? { ...c, items: c.items.filter((it) => it.id !== itemId) }
          : c
      ),
    }));
  };

  const handleToggleItemSizes = (catId: string, itemId: string, hasSizes: boolean) => {
    const currentItem = menu.categories
      .find((c) => c.id === catId)
      ?.items.find((it) => it.id === itemId);
    if (!currentItem) return;
    // Keep existing sizes preserved even when toggled OFF
    let sizes = currentItem.sizes || [];
    if (hasSizes && sizes.length === 0) {
      const base = Number(currentItem.price) || 100;
      sizes = [
        { id: `sz-${Date.now()}-1`, name: 'صغير', price: base, isActive: true, isDefault: true, sortOrder: 0 },
        { id: `sz-${Date.now()}-2`, name: 'وسط', price: base + 30, isActive: true, isDefault: false, sortOrder: 1 },
        { id: `sz-${Date.now()}-3`, name: 'كبير', price: base + 60, isActive: true, isDefault: false, sortOrder: 2 },
      ];
    }
    setSizeFeedback((prev) => ({ ...prev, [itemId]: '' }));
    handleUpdateItem(catId, itemId, { hasSizes, sizes });
  };

  const handleAddSizeToItem = (catId: string, itemId: string, presetName?: string) => {
    const currentItem = menu.categories
      .find((c) => c.id === catId)
      ?.items.find((it) => it.id === itemId);
    if (!currentItem) return;
    const sizes = [...(currentItem.sizes || [])];
    const targetName = (presetName || '').trim();
    if (
      targetName &&
      sizes.some((s) => (s.name || '').trim().toLowerCase() === targetName.toLowerCase())
    ) {
      setSizeFeedback((prev) => ({
        ...prev,
        [itemId]: isRtl
          ? `الحجم "${targetName}" موجود بالفعل في هذا الصنف`
          : `Size "${targetName}" already exists`,
      }));
      return;
    }
    const newSize: ProductSize = {
      id: `sz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: targetName || (isRtl ? 'حجم جديد' : 'New Size'),
      price: Number(currentItem.price) > 0 ? Number(currentItem.price) : 100,
      isActive: true,
      isDefault: sizes.filter((s) => s.isActive !== false).length === 0,
      sortOrder: sizes.length,
    };
    sizes.push(newSize);
    setSizeFeedback((prev) => ({ ...prev, [itemId]: '' }));
    handleUpdateItem(catId, itemId, { sizes, hasSizes: true });
  };

  const handleUpdateItemSize = (
    catId: string,
    itemId: string,
    sizeId: string,
    patch: Partial<ProductSize>
  ) => {
    const currentItem = menu.categories
      .find((c) => c.id === catId)
      ?.items.find((it) => it.id === itemId);
    if (!currentItem) return;
    let sizes = (currentItem.sizes || []).map((s) => {
      if (s.id === sizeId) {
        const next = { ...s, ...patch };
        if (patch.isActive === false) next.isDefault = false;
        return next;
      }
      if (patch.isDefault) {
        return { ...s, isDefault: false };
      }
      return s;
    });
    // Ensure there is always one active default size when active sizes exist
    const activeSizes = sizes.filter((s) => s.isActive !== false);
    if (activeSizes.length > 0 && !activeSizes.some((s) => s.isDefault)) {
      const firstActiveId = activeSizes[0].id;
      sizes = sizes.map((s) => ({ ...s, isDefault: s.id === firstActiveId }));
    }
    setSizeFeedback((prev) => ({ ...prev, [itemId]: '' }));
    handleUpdateItem(catId, itemId, { sizes });
  };

  const handleMoveItemSize = (
    catId: string,
    itemId: string,
    index: number,
    direction: -1 | 1
  ) => {
    const currentItem = menu.categories
      .find((c) => c.id === catId)
      ?.items.find((it) => it.id === itemId);
    if (!currentItem) return;
    const sizes = [...(currentItem.sizes || [])];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sizes.length) return;
    const [moved] = sizes.splice(index, 1);
    sizes.splice(targetIdx, 0, moved);
    const reindexed = sizes.map((s, idx) => ({ ...s, sortOrder: idx }));
    handleUpdateItem(catId, itemId, { sizes: reindexed });
  };

  const handleDeleteItemSize = (catId: string, itemId: string, sizeId: string) => {
    const currentItem = menu.categories
      .find((c) => c.id === catId)
      ?.items.find((it) => it.id === itemId);
    if (!currentItem) return;
    if (orderedSizeIds.has(sizeId)) {
      setSizeFeedback((prev) => ({
        ...prev,
        [itemId]: isRtl
          ? 'ممنوع حذف هذا الحجم لأنه مستخدم في طلبات سابقة — قم بإيقافه بدلاً من حذفه.'
          : 'This size cannot be deleted because it has past orders — disable it instead.',
      }));
      return;
    }
    let sizes = (currentItem.sizes || [])
      .filter((s) => s.id !== sizeId)
      .map((s, idx) => ({ ...s, sortOrder: idx }));
    const activeSizes = sizes.filter((s) => s.isActive !== false);
    if (activeSizes.length > 0 && !activeSizes.some((s) => s.isDefault)) {
      const firstActiveId = activeSizes[0].id;
      sizes = sizes.map((s) => ({ ...s, isDefault: s.id === firstActiveId }));
    }
    setSizeFeedback((prev) => ({ ...prev, [itemId]: '' }));
    handleUpdateItem(catId, itemId, {
      sizes,
      hasSizes: sizes.length > 0 ? currentItem.hasSizes : false,
    });
  };

  const handleItemPhotoUpload = async (
    catId: string,
    itemId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoUploadError((prev) => ({ ...prev, [itemId]: '' }));
    if (!file.type.startsWith('image/')) {
      setPhotoUploadError((prev) => ({
        ...prev,
        [itemId]: isRtl ? 'يرجى اختيار ملف صورة صالح فقط' : 'Please select a valid image file',
      }));
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setPhotoUploadError((prev) => ({
        ...prev,
        [itemId]: isRtl ? 'حجم الصورة يتجاوز الحد المسموح (10 ميجابايت)' : 'Image exceeds 10MB limit',
      }));
      e.target.value = '';
      return;
    }
    setEnhancingItemIds((prev) => ({ ...prev, [itemId]: true }));
    try {
      const result = await fixProductImage(file);
      const currentItem = menu.categories
        .find((c) => c.id === catId)
        ?.items.find((it) => it.id === itemId);
      const prevPublicId = currentItem?.imagePublicId;

      try {
        const cloud = await uploadMediaToR2(
          result.fixedDataUrl || file,
          'products',
          `dish-${itemId}.jpg`
        );
        if (prevPublicId && prevPublicId !== cloud.public_id) {
          void deleteMediaAndDb(prevPublicId);
        }
        handleUpdateItem(catId, itemId, {
          image: cloud.secure_url,
          imagePublicId: cloud.public_id,
          originalImage: undefined,
          imageSizeKb: result.sizeKb,
          isEnhanced: true,
        });
      } catch (uploadErr: any) {
        setPhotoUploadError((prev) => ({
          ...prev,
          [itemId]: isRtl
            ? `تعذر رفع الصورة للسحابة — تم حفظ نسخة محلية مؤقتة (${uploadErr?.message || 'تحقق من الاتصال'})`
            : `Cloud upload failed — saved local preview (${uploadErr?.message || 'check connection'})`,
        }));
        if (result.fixedDataUrl) {
          handleUpdateItem(catId, itemId, {
            image: result.fixedDataUrl,
            originalImage: result.originalPreviewUrl,
            imageSizeKb: result.sizeKb,
            isEnhanced: true,
          });
        }
      }
    } catch (err: any) {
      setPhotoUploadError((prev) => ({
        ...prev,
        [itemId]: isRtl
          ? `فشلت معالجة الصورة: ${err?.message || 'حاول بصورة أخرى'}`
          : `Failed to process image: ${err?.message || 'try another file'}`,
      }));
    } finally {
      setEnhancingItemIds((prev) => ({ ...prev, [itemId]: false }));
      e.target.value = '';
    }
  };

  const handleDeleteItemPhoto = async (
    catId: string,
    itemId: string,
    publicId?: string
  ) => {
    handleUpdateItem(catId, itemId, {
      image: '',
      imagePublicId: undefined,
      originalImage: undefined,
      imageSizeKb: undefined,
      isEnhanced: false,
    });
    if (publicId) {
      await deleteMediaAndDb(publicId);
    }
  };

  // Gallery 60 slots handlers
  const getGallerySlot = (slotNum: number): GalleryPhoto | undefined =>
    (menu.galleryPhotos || []).find((p) => p.slot === slotNum);

  const upsertGallerySlot = (slotNum: number, patch: Partial<GalleryPhoto>) => {
    onChangeMenu((prev) => {
      const existing = prev.galleryPhotos || [];
      const found = existing.find((p) => p.slot === slotNum);
      const next = found
        ? existing.map((p) => (p.slot === slotNum ? { ...p, ...patch } : p))
        : [
            ...existing,
            {
              slot: slotNum,
              image: patch.image || '',
              publicId: patch.publicId,
              caption: patch.caption || '',
              sizeKb: patch.sizeKb,
            },
          ];
      return { ...prev, galleryPhotos: next.sort((a, b) => a.slot - b.slot) };
    });
  };

  const deleteGallerySlot = async (slotNum: number) => {
    const existing = getGallerySlot(slotNum);
    onChangeMenu((prev) => ({
      ...prev,
      galleryPhotos: (prev.galleryPhotos || []).filter((p) => p.slot !== slotNum),
    }));
    if (existing?.publicId) {
      await deleteMediaAndDb(existing.publicId);
    }
  };

  const handleGalleryUpload = async (
    slotNum: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSlot(slotNum);
    try {
      const res = await fixGalleryPhoto(file);
      const prevPublicId = getGallerySlot(slotNum)?.publicId;
      try {
        const cloud = await uploadMediaToR2(
          res.dataUrl || file,
          'uploads',
          `gallery-${slotNum}.jpg`
        );
        if (prevPublicId && prevPublicId !== cloud.public_id) {
          void deleteMediaAndDb(prevPublicId);
        }
        upsertGallerySlot(slotNum, {
          image: cloud.secure_url,
          publicId: cloud.public_id,
          sizeKb: res.sizeKb,
        });
      } catch {
        if (res.dataUrl) {
          upsertGallerySlot(slotNum, { image: res.dataUrl, sizeKb: res.sizeKb });
        }
      }
    } finally {
      setUploadingSlot(null);
      e.target.value = '';
    }
  };

  const uploadedGalleryCount = (menu.galleryPhotos || []).filter((p) => !!p.image).length;

  const themeOrder: ThemeId[] = [
    'black-gold',
    'red-black',
    'green-white',
    'blue-white',
    'brown-beige',
    'pink-white',
  ];

  const welcomeOn =
    menu.showWelcomePhrase !== undefined
      ? menu.showWelcomePhrase
      : Boolean((menu.welcomeAr || '').trim() || (menu.welcomeEn || '').trim());

  const keepOriginalLogo = menu.keepOriginalLogo !== false;
  const allowCustomerColorChoice = menu.allowCustomerColorChoice === true;
  const showQrCode = menu.showQrCode === true;

  const handleDownloadInlineQr = async () => {
    if (!inlineQrDataUrl || qrBusy) return;
    setQrBusy(true);
    try {
      await downloadQrForPrinting(
        inlineQrDataUrl,
        restaurantName,
        menu.logo,
        effectiveMenuLang,
        menu.theme
      );
    } finally {
      setQrBusy(false);
    }
  };

  const handlePrintInlineQr = async () => {
    if (!inlineQrDataUrl || qrBusy) return;
    setQrBusy(true);
    try {
      await printQrPoster(
        inlineQrDataUrl,
        restaurantName,
        menu.logo,
        effectiveMenuLang,
        menu.theme
      );
    } finally {
      setQrBusy(false);
    }
  };

  return (
    <aside className="no-print w-full lg:w-[445px] xl:w-[485px] shrink-0 bg-white border-e border-slate-200 flex flex-col lg:h-screen lg:sticky lg:top-0">
      {/* Top Panel Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-white shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {isRtl ? (
              <ArrowRight className="w-3.5 h-3.5" />
            ) : (
              <ArrowLeft className="w-3.5 h-3.5" />
            )}
            <span>{copy.backToDashboard}</span>
          </button>
          <h1 className="text-base font-extrabold text-slate-900 truncate">
            {copy.appName}
          </h1>
        </div>
        <LanguageSwitch lang={lang} onChange={onChangeLang} />
      </div>

      {/* Unsaved Status Strip */}
      {hasUnsavedChanges && (
        <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 text-[11px] font-bold text-amber-900 flex items-center justify-between gap-2 shrink-0">
          <span>{copy.unsavedBanner}</span>
        </div>
      )}

      {/* Scrollable Editor Controls */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-5 space-y-6">
        {/* MENU STATUS (Single Source of Truth Control) */}
        <section
          className={`rounded-2xl border-2 p-4 space-y-3 transition-colors ${
            selectedMenuStatus === 'active'
              ? 'border-emerald-300 bg-emerald-50/70'
              : selectedMenuStatus === 'paused'
              ? 'border-amber-300 bg-amber-50/80'
              : 'border-red-300 bg-red-50/80'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Power
                className={`w-4 h-4 shrink-0 ${
                  selectedMenuStatus === 'active'
                    ? 'text-emerald-700'
                    : selectedMenuStatus === 'paused'
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              />
              <h2 className="text-sm font-extrabold text-slate-900">
                حالة المنيو
              </h2>
            </div>

            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                currentMenuStatus === 'active'
                  ? 'bg-emerald-600 text-white'
                  : currentMenuStatus === 'paused'
                  ? 'bg-amber-500 text-white'
                  : 'bg-red-600 text-white'
              }`}
            >
              {currentMenuStatus === 'active'
                ? 'الحالة الحالية: شغال'
                : currentMenuStatus === 'paused'
                ? 'الحالة الحالية: متوقف مؤقتاً'
                : 'الحالة الحالية: مغلق'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                { id: 'active', label: '🟢 شغال' },
                { id: 'paused', label: '🟡 متوقف مؤقتاً' },
                { id: 'closed', label: '🔴 مغلق' },
              ] as const
            ).map((opt) => {
              const isSelected = selectedMenuStatus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedMenuStatus(opt.id)}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-extrabold transition-all cursor-pointer text-center ${
                    isSelected
                      ? opt.id === 'active'
                        ? 'bg-emerald-600 border-emerald-700 text-white shadow-sm'
                        : opt.id === 'paused'
                        ? 'bg-amber-500 border-amber-600 text-white shadow-sm'
                        : 'bg-red-600 border-red-700 text-white shadow-sm'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={savingMenuStatus}
            onClick={() => void handleSaveMenuStatusClick()}
            className={`w-full h-11 rounded-xl text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-60 ${
              selectedMenuStatus === 'active'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : selectedMenuStatus === 'paused'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {savingMenuStatus ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>حفظ حالة المنيو</span>
          </button>

          {menuStatusToast && (
            <div
              className={`px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-2 ${
                menuStatusToast.type === 'success'
                  ? 'bg-emerald-100 border-emerald-300 text-emerald-900'
                  : 'bg-red-100 border-red-300 text-red-900'
              }`}
            >
              {menuStatusToast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
              )}
              <span>{menuStatusToast.text}</span>
            </div>
          )}
        </section>

        {/* FEATURE 7: Menu Language Mode (Admin Controlled: Arabic Only / English Only / Both) */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-slate-900 shrink-0" />
            <h2 className="text-sm font-extrabold text-slate-900">
              {copy.menuLangHeading}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                { id: 'ar', label: copy.menuLangArOnly },
                { id: 'en', label: copy.menuLangEnOnly },
                { id: 'both', label: copy.menuLangBoth },
              ] as const
            ).map((opt) => {
              const selected = menuLangMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChangeMenu((prev) => ({
                      ...prev,
                      menuLanguageMode: opt.id,
                    }))
                  }
                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer text-center ${
                    selected
                      ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* Restaurant Details + Logo (Feature 2: Keep Original Logo) */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-900 tracking-tight">
            {copy.restaurantInfo}
          </h2>

          <div
            className={`grid grid-cols-1 ${
              showArFields && showEnFields ? 'sm:grid-cols-2' : ''
            } gap-3`}
          >
            {showArFields && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {copy.restaurantNameAr}
                </label>
                <input
                  type="text"
                  dir="rtl"
                  value={menu.restaurantNameAr}
                  onChange={(e) =>
                    onChangeMenu((prev) => ({
                      ...prev,
                      restaurantNameAr: e.target.value,
                    }))
                  }
                  placeholder="اسم المطعم"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white font-ar"
                />
              </div>
            )}

            {showEnFields && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {copy.restaurantNameEn}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={menu.restaurantNameEn}
                  onChange={(e) =>
                    onChangeMenu((prev) => ({
                      ...prev,
                      restaurantNameEn: e.target.value,
                    }))
                  }
                  placeholder="Restaurant Name"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white font-en"
                />
              </div>
            )}
          </div>

          <div
            className={`grid grid-cols-1 ${
              showArFields && showEnFields ? 'sm:grid-cols-2' : ''
            } gap-3`}
          >
            {showArFields && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {lang === 'ar' ? 'الوصف المختصر (تحت الاسم)' : 'Subtitle (Arabic)'}
                </label>
                <input
                  type="text"
                  dir="rtl"
                  value={menu.subtitleAr || ''}
                  onChange={(e) =>
                    onChangeMenu((prev) => ({
                      ...prev,
                      subtitleAr: e.target.value,
                    }))
                  }
                  placeholder="أشهى المأكولات الإيطالية"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white font-ar"
                />
              </div>
            )}

            {showEnFields && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {lang === 'ar' ? 'الوصف المختصر إنجليزي' : 'Subtitle (English)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={menu.subtitleEn || ''}
                  onChange={(e) =>
                    onChangeMenu((prev) => ({
                      ...prev,
                      subtitleEn: e.target.value,
                    }))
                  }
                  placeholder="Authentic Italian Cuisine"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white font-en"
                />
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="block text-xs font-semibold text-slate-600">
                {copy.logoLabel}
              </label>

              <button
                type="button"
                onClick={() =>
                  onChangeMenu((prev) => ({
                    ...prev,
                    keepOriginalLogo: !keepOriginalLogo,
                  }))
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                  keepOriginalLogo
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-slate-300 text-slate-600'
                }`}
              >
                {copy.keepOriginalLogoToggle}: {keepOriginalLogo ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <label className="flex-1 flex items-center gap-2.5 h-11 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition-colors">
                {enhancingLogo ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                ) : menu.logo ? (
                  <img
                    src={normalizeMediaUrl(menu.logo, 160)}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-md object-contain border border-slate-200 shrink-0"
                  />
                ) : (
                  <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                )}
                <span className="truncate">
                  {enhancingLogo
                    ? copy.uploadingMedia
                    : menu.logo
                    ? copy.changeLogo
                    : copy.uploadLogo}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>

              {menu.logo && (
                <button
                  type="button"
                  onClick={handleDeleteLogo}
                  title={copy.deleteUploadedImageBtn}
                  className="h-11 px-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            {menu.logo && (
              <span className="inline-block text-[11px] font-bold text-emerald-700">
                ✓ {menu.logoPublicId ? copy.mediaSavedBadge : copy.logoFixedBadge}
              </span>
            )}
          </div>
        </section>

        {/* Welcome Phrase RIGHT UNDER Logo Upload */}
        <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <span>⭐</span>
              <span>{copy.welcomeHeading}</span>
            </h2>

            <button
              type="button"
              onClick={() =>
                onChangeMenu((prev) => ({
                  ...prev,
                  showWelcomePhrase: !welcomeOn,
                }))
              }
              className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                welcomeOn
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-slate-300 text-slate-600'
              }`}
            >
              {copy.showWelcomeToggle}: {welcomeOn ? 'ON' : 'OFF'}
            </button>
          </div>

          {showArFields && (
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 mb-1">
                <label>{copy.welcomeArLabel}</label>
                <span className="tabular-nums text-[11px]">
                  {(menu.welcomeAr || '').length} / 80
                </span>
              </div>
              <input
                type="text"
                dir="rtl"
                maxLength={80}
                value={menu.welcomeAr || ''}
                onChange={(e) => {
                  const val = e.target.value.slice(0, 80);
                  onChangeMenu((prev) => ({
                    ...prev,
                    welcomeAr: val,
                    showWelcomePhrase:
                      val.trim() || (prev.welcomeEn || '').trim()
                        ? prev.showWelcomePhrase ?? true
                        : false,
                  }));
                }}
                placeholder={copy.welcomeArPlaceholder}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-ar focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          )}

          {showEnFields && (
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 mb-1">
                <label>{copy.welcomeEnLabel}</label>
                <span className="tabular-nums text-[11px]">
                  {(menu.welcomeEn || '').length} / 80
                </span>
              </div>
              <input
                type="text"
                dir="ltr"
                maxLength={80}
                value={menu.welcomeEn || ''}
                onChange={(e) => {
                  const val = e.target.value.slice(0, 80);
                  onChangeMenu((prev) => ({
                    ...prev,
                    welcomeEn: val,
                    showWelcomePhrase:
                      val.trim() || (prev.welcomeAr || '').trim()
                        ? prev.showWelcomePhrase ?? true
                        : false,
                  }));
                }}
                placeholder={copy.welcomeEnPlaceholder}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-en focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowReadyPhrases((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-xs font-bold text-slate-800 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>{copy.chooseReadyPhrase}</span>
          </button>

          {showReadyPhrases && (
            <div className="space-y-1.5 pt-1">
              {showArFields &&
                READY_WELCOME_PHRASES.ar.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    dir="rtl"
                    onClick={() => {
                      onChangeMenu((prev) => ({
                        ...prev,
                        welcomeAr: phrase,
                        showWelcomePhrase: true,
                      }));
                      setShowReadyPhrases(false);
                    }}
                    className="w-full text-right px-3 py-2 rounded-lg bg-white hover:bg-amber-100/70 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer font-ar"
                  >
                    ⭐ {phrase}
                  </button>
                ))}
              {showEnFields &&
                READY_WELCOME_PHRASES.en.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    dir="ltr"
                    onClick={() => {
                      onChangeMenu((prev) => ({
                        ...prev,
                        welcomeEn: phrase,
                        showWelcomePhrase: true,
                      }));
                      setShowReadyPhrases(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg bg-white hover:bg-amber-100/70 border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer font-en"
                  >
                    ⭐ {phrase}
                  </button>
                ))}
            </div>
          )}
        </section>

        {/* Hero Background Behind Logo ("خلفية الشعار") */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-slate-900 shrink-0" />
                <span>خلفية الشعار</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                صورة أو فيديو افتتاحي خلف اللوجو + زر تثبيت المنيو كتطبيق
              </p>
            </div>
          </div>

          {/* Radio buttons: [صورة] أو [فيديو] */}
          <div className="grid grid-cols-2 gap-2">
            <label
              className={`flex items-center justify-center gap-2 h-10 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                (menu.heroBgType || 'image') === 'image'
                  ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <input
                type="radio"
                name={`heroBgType-${menu.id || 'draft'}`}
                value="image"
                checked={(menu.heroBgType || 'image') === 'image'}
                onChange={() =>
                  onChangeMenu((prev) => ({ ...prev, heroBgType: 'image' }))
                }
                className="sr-only"
              />
              <ImageIcon className="w-4 h-4 shrink-0" />
              <span>صورة</span>
            </label>

            <label
              className={`flex items-center justify-center gap-2 h-10 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                menu.heroBgType === 'video'
                  ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <input
                type="radio"
                name={`heroBgType-${menu.id || 'draft'}`}
                value="video"
                checked={menu.heroBgType === 'video'}
                onChange={() =>
                  onChangeMenu((prev) => ({ ...prev, heroBgType: 'video' }))
                }
                className="sr-only"
              />
              <Film className="w-4 h-4 shrink-0" />
              <span>فيديو</span>
            </label>
          </div>

          {/* Option A: Image Upload */}
          {(menu.heroBgType || 'image') === 'image' ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center justify-center gap-2 h-12 px-3 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer transition-colors">
                  {uploadingBg === 'brand' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                  ) : menu.brandBgImage ? (
                    <img
                      src={normalizeMediaUrl(menu.brandBgImage, 160)}
                      alt="Hero Background"
                      className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span className="truncate">
                    {uploadingBg === 'brand'
                      ? copy.uploadingMedia
                      : 'ارفع صورة الخلفية'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadBrandOrMenuBg('brand', e)}
                    className="hidden"
                  />
                </label>

                {menu.brandBgImage && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBrandOrMenuBg('brand')}
                    title={copy.deleteUploadedImageBtn}
                    className="h-12 px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              {!menu.brandBgImage && (
                <p className="text-[11px] text-slate-500">
                  في حالة عدم رفع صورة ستظهر صورة المأكولات الافتراضية بشكل سينمائي.
                </p>
              )}
            </div>
          ) : (
            /* Option B: Video Upload + Toggles + Cover Fallback */
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center justify-center gap-2 h-12 px-3 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer transition-colors">
                  {uploadingHeroVideo ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-600 shrink-0" />
                  ) : (
                    <Film className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                  <span className="truncate">
                    {uploadingHeroVideo
                      ? `جاري تحضير الفيديو... ${heroVideoProgress}%`
                      : menu.heroVideoUrl
                      ? 'تغيير الفيديو الافتتاحي (MP4 / MOV)'
                      : 'ارفع فيديو افتتاحي MP4 / MOV'}
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,.mp4,.mov,.webm"
                    onChange={handleUploadHeroVideo}
                    disabled={uploadingHeroVideo}
                    className="hidden"
                  />
                </label>

                {menu.heroVideoUrl && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteHeroVideo()}
                    title="حذف الفيديو"
                    className="h-12 px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {heroVideoError && (
                <p className="text-[11px] font-bold text-red-600">{heroVideoError}</p>
              )}

              {/* Video playback toggles */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <span>تشغيل تلقائي بدون صوت</span>
                  <input
                    type="checkbox"
                    checked={menu.heroVideoAutoPlayMuted !== false}
                    onChange={(e) =>
                      onChangeMenu((prev) => ({
                        ...prev,
                        heroVideoAutoPlayMuted: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-slate-900 rounded cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <span>تكرار</span>
                  <input
                    type="checkbox"
                    checked={menu.heroVideoLoop !== false}
                    onChange={(e) =>
                      onChangeMenu((prev) => ({
                        ...prev,
                        heroVideoLoop: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-slate-900 rounded cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <span>صورة غلاف أثناء التحميل</span>
                  <input
                    type="checkbox"
                    checked={menu.heroVideoUseCover !== false}
                    onChange={(e) =>
                      onChangeMenu((prev) => ({
                        ...prev,
                        heroVideoUseCover: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-slate-900 rounded cursor-pointer"
                  />
                </label>

                {menu.heroVideoUseCover !== false && (
                  <div className="pt-1 flex items-center gap-2">
                    <label className="flex-1 flex items-center gap-2 h-10 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer">
                      {uploadingHeroCover ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500 shrink-0" />
                      ) : menu.heroVideoCoverImage ? (
                        <img
                          src={normalizeMediaUrl(menu.heroVideoCoverImage, 120)}
                          alt="Cover"
                          className="w-6 h-6 rounded object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span className="truncate">
                        {uploadingHeroCover
                          ? copy.uploadingMedia
                          : 'ارفع صورة الغلاف (Cover Fallback)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadHeroCover}
                        className="hidden"
                      />
                    </label>
                    {menu.heroVideoCoverImage && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteHeroCover()}
                        title={copy.deleteUploadedImageBtn}
                        className="h-10 px-2.5 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Live Mobile Mockup Preview inside Dashboard Section */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>معاينة حية للموبايل</span>
              <span>65% Hero</span>
            </div>

            <div className="mx-auto w-full max-w-[270px] rounded-[28px] border-[6px] border-slate-900 bg-slate-950 shadow-xl overflow-hidden">
              <div className="relative h-[330px] w-full flex flex-col items-center justify-center text-center px-4 py-6 overflow-hidden">
                {menu.heroBgType === 'video' && menu.heroVideoUrl ? (
                  <video
                    src={menu.heroVideoUrl}
                    poster={
                      menu.heroVideoUseCover !== false
                        ? normalizeMediaUrl(
                            menu.heroVideoCoverImage || menu.brandBgImage,
                            800
                          ) || DEFAULT_HERO_FOOD_IMAGE
                        : undefined
                    }
                    autoPlay={menu.heroVideoAutoPlayMuted !== false}
                    muted
                    loop={menu.heroVideoLoop !== false}
                    playsInline
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={
                      normalizeMediaUrl(
                        menu.brandBgImage || menu.heroVideoCoverImage,
                        800
                      ) || DEFAULT_HERO_FOOD_IMAGE
                    }
                    alt={restaurantName}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}

                <div className="absolute inset-0 bg-black/25 pointer-events-none" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none" />

                <div className="absolute top-2.5 right-2.5 z-20 flex flex-col items-end gap-0.5">
                  <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white text-slate-950 font-extrabold text-[10px] shadow-lg">
                    <Download className="w-3 h-3 shrink-0" />
                    <span>تثبيت المنيو كتطبيق</span>
                  </div>
                </div>

                <div className="mt-6 w-20 h-20 rounded-full overflow-hidden border-[3px] border-white shadow-2xl bg-white flex items-center justify-center relative z-10 mb-2.5">
                  {menu.logo ? (
                    <img
                      src={normalizeMediaUrl(menu.logo, 200)}
                      alt={restaurantName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Sparkles className="w-7 h-7 text-amber-600" />
                  )}
                </div>

                <h3 className="text-lg font-extrabold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] relative z-10 leading-tight line-clamp-1">
                  {restaurantName || 'LA CASA ITALIANA'}
                </h3>

                {(menu.subtitleAr || menu.subtitleEn) && (
                  <p className="mt-1 text-[11px] font-medium text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] relative z-10 line-clamp-1">
                    {effectiveMenuLang === 'ar'
                      ? menu.subtitleAr || menu.subtitleEn
                      : menu.subtitleEn || menu.subtitleAr}
                  </p>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onConfirmEdits}
            className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>حفظ ونشر</span>
          </button>
        </section>

        <hr className="border-slate-100" />

        {/* 5 Phone Number Fields in Exact Order */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900">{copy.phonesHeading}</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                1. {copy.mainPhoneLabel}
              </label>
              <input
                type="tel"
                dir="ltr"
                required
                value={menu.phone}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, phone: e.target.value }))
                }
                placeholder={copy.phonePlaceholder}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                2. {copy.whatsappPhoneLabel}
              </label>
              <input
                type="tel"
                dir="ltr"
                required
                value={menu.whatsappPhone ?? ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, whatsappPhone: e.target.value }))
                }
                placeholder={copy.phonePlaceholder}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                3. {copy.phone2Label}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={menu.phone2 || ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, phone2: e.target.value }))
                }
                placeholder="01..."
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                4. {copy.phone3Label}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={menu.phone3 || ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, phone3: e.target.value }))
                }
                placeholder="01..."
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                5. {copy.phone4Label}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={menu.phone4 || ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, phone4: e.target.value }))
                }
                placeholder="01..."
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
            </div>
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* Restaurant Address Fields */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900">{copy.addressHeading}</h2>
          <div
            className={`grid grid-cols-1 ${
              showArFields && showEnFields ? 'sm:grid-cols-2' : ''
            } gap-3`}
          >
            {showArFields && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {copy.addressArLabel}
                </label>
                <input
                  type="text"
                  dir="rtl"
                  value={menu.addressAr || ''}
                  onChange={(e) =>
                    onChangeMenu((prev) => ({ ...prev, addressAr: e.target.value }))
                  }
                  placeholder={copy.addressArPlaceholder}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-ar focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                />
              </div>
            )}

            {showEnFields && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {copy.addressEnLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={menu.addressEn || ''}
                  onChange={(e) =>
                    onChangeMenu((prev) => ({ ...prev, addressEn: e.target.value }))
                  }
                  placeholder={copy.addressEnPlaceholder}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-en focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                />
              </div>
            )}
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* Social & Contact Links Section */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-slate-900 shrink-0" />
            <h2 className="text-sm font-extrabold text-slate-900">
              {copy.socialHeading}
            </h2>
          </div>

          <div className="space-y-2.5">
            {/* Phone Toggle Row */}
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Phone className="w-3.5 h-3.5 text-slate-600" />
                  <span>{copy.socialPhoneLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSocialLinks({
                      showPhone: !(menu.socialLinks?.showPhone ?? true),
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                    (menu.socialLinks?.showPhone ?? true)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {copy.showIconToggle}: {(menu.socialLinks?.showPhone ?? true) ? 'ON' : 'OFF'}
                </button>
              </div>
              <input
                type="tel"
                dir="ltr"
                value={menu.socialLinks?.phone ?? menu.phone ?? ''}
                onChange={(e) =>
                  updateSocialLinks({ phone: e.target.value })
                }
                placeholder={menu.phone || '01012345678'}
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            {/* WhatsApp Number & Direct Link */}
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{copy.socialWhatsappNumLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSocialLinks({
                      showWhatsapp: !(menu.socialLinks?.showWhatsapp ?? true),
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                    (menu.socialLinks?.showWhatsapp ?? true)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {copy.showIconToggle}: {(menu.socialLinks?.showWhatsapp ?? true) ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="tel"
                  dir="ltr"
                  value={menu.socialLinks?.whatsappNumber ?? menu.whatsappPhone ?? ''}
                  onChange={(e) =>
                    updateSocialLinks({ whatsappNumber: e.target.value })
                  }
                  placeholder={menu.whatsappPhone || '01012345678'}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <input
                  type="url"
                  dir="ltr"
                  value={menu.socialLinks?.whatsappLink ?? ''}
                  onChange={(e) =>
                    updateSocialLinks({ whatsappLink: e.target.value })
                  }
                  placeholder="https://wa.me/2010..."
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>

            {/* Instagram */}
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  {copy.socialInstagramLabel}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSocialLinks({
                      showInstagram: !(menu.socialLinks?.showInstagram ?? true),
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                    (menu.socialLinks?.showInstagram ?? true)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {copy.showIconToggle}: {(menu.socialLinks?.showInstagram ?? true) ? 'ON' : 'OFF'}
                </button>
              </div>
              <input
                type="url"
                dir="ltr"
                value={menu.socialLinks?.instagramLink ?? ''}
                onChange={(e) =>
                  updateSocialLinks({ instagramLink: e.target.value })
                }
                placeholder="https://instagram.com/your_restaurant"
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            {/* TikTok */}
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  {copy.socialTiktokLabel}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSocialLinks({
                      showTiktok: !(menu.socialLinks?.showTiktok ?? true),
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                    (menu.socialLinks?.showTiktok ?? true)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {copy.showIconToggle}: {(menu.socialLinks?.showTiktok ?? true) ? 'ON' : 'OFF'}
                </button>
              </div>
              <input
                type="url"
                dir="ltr"
                value={menu.socialLinks?.tiktokLink ?? ''}
                onChange={(e) =>
                  updateSocialLinks({ tiktokLink: e.target.value })
                }
                placeholder="https://tiktok.com/@your_restaurant"
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            {/* Facebook */}
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  {copy.socialFacebookLabel}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSocialLinks({
                      showFacebook: !(menu.socialLinks?.showFacebook ?? true),
                    })
                  }
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                    (menu.socialLinks?.showFacebook ?? true)
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {copy.showIconToggle}: {(menu.socialLinks?.showFacebook ?? true) ? 'ON' : 'OFF'}
                </button>
              </div>
              <input
                type="url"
                dir="ltr"
                value={menu.socialLinks?.facebookLink ?? ''}
                onChange={(e) =>
                  updateSocialLinks({ facebookLink: e.target.value })
                }
                placeholder="https://facebook.com/your_restaurant"
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* FEATURE 3: Up to 20 Branches + Google Maps + Google Reviews */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-slate-700 shrink-0" />
              <span>{copy.branchesHeading}</span>
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-400 tabular-nums">
                {branches.length} / 20
              </span>
              {branches.length < 20 && (
                <button
                  type="button"
                  onClick={handleAddBranch}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.addBranchBtn}</span>
                </button>
              )}
            </div>
          </div>

          {branches.length > 0 && (
            <div className="space-y-2.5">
              {branches.map((branch, index) => {
                const isOpen = openBranchId === branch.id;
                const branchHeading = isRtl
                  ? branch.nameAr || branch.nameEn || `${copy.branchLabelPrefix} ${index + 1}`
                  : branch.nameEn || branch.nameAr || `${copy.branchLabelPrefix} ${index + 1}`;
                return (
                  <div
                    key={branch.id}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border-b border-slate-100">
                      <button
                        type="button"
                        onClick={() => setOpenBranchId(isOpen ? '' : branch.id)}
                        className="flex-1 flex items-center gap-2 text-start min-w-0 cursor-pointer"
                      >
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                        <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">
                          {copy.branchLabelPrefix} {index + 1}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          · {branchHeading}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteBranch(branch.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{copy.deleteBranchBtn}</span>
                      </button>
                    </div>

                    {isOpen && (
                      <div className="p-3.5 space-y-2.5">
                        {showArFields && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {copy.branchNameArLabel}
                            </label>
                            <input
                              type="text"
                              dir="rtl"
                              value={branch.nameAr}
                              onChange={(e) =>
                                handleUpdateBranch(branch.id, { nameAr: e.target.value })
                              }
                              placeholder={copy.branchNameArPlaceholder}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-ar focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        )}

                        {showEnFields && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {copy.branchNameEnLabel}
                            </label>
                            <input
                              type="text"
                              dir="ltr"
                              value={branch.nameEn}
                              onChange={(e) =>
                                handleUpdateBranch(branch.id, { nameEn: e.target.value })
                              }
                              placeholder={copy.branchNameEnPlaceholder}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-en focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        )}

                        {showArFields && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {copy.branchAddressArLabel}
                            </label>
                            <input
                              type="text"
                              dir="rtl"
                              value={branch.addressAr}
                              onChange={(e) =>
                                handleUpdateBranch(branch.id, { addressAr: e.target.value })
                              }
                              placeholder={copy.branchAddressArPlaceholder}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-ar focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        )}

                        {showEnFields && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {copy.branchAddressEnLabel}
                            </label>
                            <input
                              type="text"
                              dir="ltr"
                              value={branch.addressEn}
                              onChange={(e) =>
                                handleUpdateBranch(branch.id, { addressEn: e.target.value })
                              }
                              placeholder={copy.branchAddressEnPlaceholder}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-en focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {copy.branchPhoneLabel}
                            </label>
                            <input
                              type="tel"
                              dir="ltr"
                              value={branch.phone || ''}
                              onChange={(e) =>
                                handleUpdateBranch(branch.id, { phone: e.target.value })
                              }
                              placeholder="01..."
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {copy.branchWhatsappLabel}
                            </label>
                            <input
                              type="tel"
                              dir="ltr"
                              value={branch.whatsapp || ''}
                              onChange={(e) =>
                                handleUpdateBranch(branch.id, { whatsapp: e.target.value })
                              }
                              placeholder="01..."
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {copy.branchHoursLabel}
                          </label>
                          <input
                            type="text"
                            value={branch.workingHours || ''}
                            onChange={(e) =>
                              handleUpdateBranch(branch.id, {
                                workingHours: e.target.value,
                              })
                            }
                            placeholder={copy.branchHoursPlaceholder}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <hr className="border-slate-100" />

        {/* Brand & Menu Backgrounds Section */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-slate-900 shrink-0" />
            <h2 className="text-sm font-extrabold text-slate-900">
              {copy.brandBgHeading}
            </h2>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              {copy.brandBgImageLabel}
            </label>
            <div className="flex items-center gap-2">
              <label className="flex-1 flex items-center gap-2 h-10 px-3 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                {uploadingBg === 'brand' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                ) : menu.brandBgImage ? (
                  <img
                    src={normalizeMediaUrl(menu.brandBgImage, 160)}
                    alt="Brand BG"
                    className="w-7 h-7 rounded-md object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                )}
                <span className="truncate">
                  {uploadingBg === 'brand'
                    ? copy.uploadingMedia
                    : copy.uploadBrandBgBtn}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUploadBrandOrMenuBg('brand', e)}
                  className="hidden"
                />
              </label>
              {menu.brandBgImage && (
                <button
                  type="button"
                  onClick={() => handleDeleteBrandOrMenuBg('brand')}
                  title={copy.deleteUploadedImageBtn}
                  className="h-10 px-2.5 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              {copy.menuBgModeLabel}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'solid', label: copy.menuBgModeSolid },
                  { id: 'brand', label: copy.menuBgModeBrand },
                  { id: 'custom', label: copy.menuBgModeCustom },
                ] as const
              ).map((m) => {
                const selected = (menu.menuBgMode || 'solid') === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onChangeMenu((prev) => ({ ...prev, menuBgMode: m.id }))
                    }
                    className={`px-2 py-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      selected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {(menu.menuBgMode || 'solid') === 'custom' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                {copy.menuBgImageLabel}
              </label>
              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center gap-2 h-10 px-3 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                  {uploadingBg === 'menu' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                  ) : menu.menuBgImage ? (
                    <img
                      src={normalizeMediaUrl(menu.menuBgImage, 160)}
                      alt="Menu BG"
                      className="w-7 h-7 rounded-md object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span className="truncate">
                    {uploadingBg === 'menu'
                      ? copy.uploadingMedia
                      : copy.galleryUploadBtn}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadBrandOrMenuBg('menu', e)}
                    className="hidden"
                  />
                </label>
                {menu.menuBgImage && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBrandOrMenuBg('menu')}
                    title={copy.deleteUploadedImageBtn}
                    className="h-10 px-2.5 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="text-xs font-semibold text-slate-700">
              {copy.menuBgColorLabel}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={menu.menuBgColor || '#F8FAFC'}
                onChange={(e) =>
                  onChangeMenu((prev) => ({
                    ...prev,
                    menuBgColor: e.target.value,
                  }))
                }
                className="w-9 h-8 rounded-md border border-slate-300 cursor-pointer bg-white p-0.5"
              />
              {menu.menuBgColor && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeMenu((prev) => ({ ...prev, menuBgColor: '' }))
                  }
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-900 underline cursor-pointer"
                >
                  {copy.cancel}
                </button>
              )}
            </div>
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* Working Hours, Services, Fees */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900">{copy.hoursHeading}</h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {copy.openFromLabel}
              </label>
              <input
                type="time"
                value={menu.openTime || ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, openTime: e.target.value }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {copy.closeToLabel}
              </label>
              <input
                type="time"
                value={menu.closeTime || ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({ ...prev, closeTime: e.target.value }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                onChangeMenu((prev) => ({ ...prev, hasDelivery: !prev.hasDelivery }))
              }
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                menu.hasDelivery
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              {copy.deliveryToggle}
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeMenu((prev) => ({ ...prev, hasTakeaway: !prev.hasTakeaway }))
              }
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                menu.hasTakeaway
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              {copy.takeawayToggle}
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeMenu((prev) => ({ ...prev, hasDineIn: !prev.hasDineIn }))
              }
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                menu.hasDineIn
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              {copy.dineInToggle}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {copy.minOrderLabel}
              </label>
              <input
                type="number"
                min={0}
                dir="ltr"
                value={menu.minOrder ?? 0}
                onChange={(e) =>
                  onChangeMenu((prev) => ({
                    ...prev,
                    minOrder: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {copy.deliveryFeeLabel}
              </label>
              <input
                type="number"
                min={0}
                dir="ltr"
                value={menu.deliveryFee ?? 0}
                onChange={(e) =>
                  onChangeMenu((prev) => ({
                    ...prev,
                    deliveryFee: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold tabular-nums"
              />
            </div>
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* FEATURE 6: Default Menu Color + Show Color Choice to Customer Toggle (Default OFF) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900 tracking-tight">
              {copy.colorTheme}
            </h2>

            <button
              type="button"
              onClick={() =>
                onChangeMenu((prev) => ({
                  ...prev,
                  allowCustomerColorChoice: !allowCustomerColorChoice,
                }))
              }
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                allowCustomerColorChoice
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-slate-300 text-slate-600'
              }`}
            >
              {copy.showCustomerColorToggle}: {allowCustomerColorChoice ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {themeOrder.map((themeId) => {
              const t = MENU_THEMES[themeId];
              const isSelected = menu.theme === themeId;
              return (
                <button
                  key={themeId}
                  type="button"
                  onClick={() => onChangeMenu((prev) => ({ ...prev, theme: themeId }))}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-start transition-all cursor-pointer ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-lg border border-black/15 shrink-0 flex items-center justify-center overflow-hidden"
                    style={{ backgroundColor: t.swatchPrimary }}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: t.swatchSecondary }}
                    />
                  </span>
                  <span className="text-xs font-bold truncate">
                    {lang === 'ar' ? t.labelAr : t.labelEn}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenDesignCustomizer}
            className="w-full py-2.5 px-3 rounded-xl border border-slate-900 bg-slate-900/5 hover:bg-slate-900 hover:text-white text-slate-900 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'تخصيص ألوان الأجزاء والشكل والخطوط'
                : 'Customize Section Colors & Design'}
            </span>
          </button>
        </section>

        <hr className="border-slate-100" />

        {/* Categories & Dishes */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 tracking-tight">
              {copy.categoriesHeading}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddCategory((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{copy.addNewCategory}</span>
            </button>
          </div>

          {showAddCategory && (
            <form
              onSubmit={handleAddCategory}
              className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            >
              {showArFields && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {copy.categoryNameAr}
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={newCatAr}
                    onChange={(e) => setNewCatAr(e.target.value)}
                    placeholder={copy.categoryPlaceholderAr}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-ar focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}
              {showEnFields && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    {copy.categoryNameEn}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={newCatEn}
                    onChange={(e) => setNewCatEn(e.target.value)}
                    placeholder={copy.categoryPlaceholderEn}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-en focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  {copy.saveCategory}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCategory(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  {copy.cancel}
                </button>
              </div>
            </form>
          )}

          {/* Category List */}
          <div className="space-y-3">
            {menu.categories.map((cat) => {
              const isOpen = openCatId === cat.id;
              const catTitle =
                effectiveMenuLang === 'ar'
                  ? cat.nameAr || cat.nameEn
                  : cat.nameEn || cat.nameAr;

              return (
                <div
                  key={cat.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-3.5 py-3 bg-slate-50/80 border-b border-slate-100">
                    <button
                      type="button"
                      onClick={() => setOpenCatId(isOpen ? '' : cat.id)}
                      className="flex-1 flex items-center gap-2 text-start min-w-0 cursor-pointer"
                    >
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {catTitle || (lang === 'ar' ? 'قسم بدون اسم' : 'Untitled Category')}
                      </span>
                      <span className="text-xs text-slate-400 tabular-nums shrink-0">
                        · {cat.items.length} {copy.dishesCount}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat.id)}
                      title={copy.deleteCategory}
                      aria-label={copy.deleteCategory}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {isOpen && (
                    <div className="p-3.5 space-y-4">
                      <div
                        className={`grid ${
                          showArFields && showEnFields ? 'grid-cols-2' : 'grid-cols-1'
                        } gap-2.5`}
                      >
                        {showArFields && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              {copy.categoryNameAr}
                            </label>
                            <input
                              type="text"
                              dir="rtl"
                              value={cat.nameAr}
                              onChange={(e) =>
                                handleUpdateCategory(cat.id, 'nameAr', e.target.value)
                              }
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-ar focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        )}
                        {showEnFields && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              {copy.categoryNameEn}
                            </label>
                            <input
                              type="text"
                              dir="ltr"
                              value={cat.nameEn}
                              onChange={(e) =>
                                handleUpdateCategory(cat.id, 'nameEn', e.target.value)
                              }
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-en focus:outline-none focus:ring-2 focus:ring-slate-900"
                            />
                          </div>
                        )}
                      </div>

                      <div className="space-y-4 divide-y divide-slate-100">
                        {cat.items.map((item) => {
                          const isEnhancing = !!enhancingItemIds[item.id];
                          const isAvailable = item.isAvailable !== false;
                          return (
                            <div key={item.id} className="pt-3 first:pt-0 space-y-2.5">
                              <div className="flex items-center gap-3">
                                <label className="relative w-16 h-16 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 overflow-hidden flex items-center justify-center cursor-pointer shrink-0">
                                  {isEnhancing ? (
                                    <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
                                  ) : item.image ? (
                                    <img
                                      src={normalizeMediaUrl(item.image, 160)}
                                      alt={
                                        effectiveMenuLang === 'ar'
                                          ? item.nameAr
                                          : item.nameEn
                                      }
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <ImagePlus className="w-5 h-5 text-slate-400" />
                                  )}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) =>
                                      handleItemPhotoUpload(cat.id, item.id, e)
                                    }
                                    className="hidden"
                                  />
                                </label>

                                <div className="flex-1 min-w-0 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <label className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer truncate">
                                        {isEnhancing
                                          ? copy.uploadingMedia
                                          : item.image
                                          ? copy.changePhoto
                                          : copy.uploadPhoto}
                                        <input
                                          type="file"
                                          accept="image/*"
                                          onChange={(e) =>
                                            handleItemPhotoUpload(cat.id, item.id, e)
                                          }
                                          className="hidden"
                                        />
                                      </label>

                                      {item.image && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleDeleteItemPhoto(
                                              cat.id,
                                              item.id,
                                              item.imagePublicId
                                            )
                                          }
                                          title={copy.deleteUploadedImageBtn}
                                          className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer shrink-0"
                                        >
                                          {copy.galleryDeleteBtn}
                                        </button>
                                      )}
                                    </div>
                                    {photoUploadError[item.id] && (
                                      <p className="text-[11px] font-bold text-red-600 mt-1">
                                        {photoUploadError[item.id]}
                                      </p>
                                    )}

                                    <div className="flex items-center gap-1 shrink-0 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleUpdateItem(cat.id, item.id, {
                                            isAvailable: !isAvailable,
                                          })
                                        }
                                        className={`px-2 py-1 rounded-md text-[10px] font-bold border cursor-pointer whitespace-nowrap ${
                                          isAvailable
                                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                            : 'bg-slate-200 border-slate-300 text-slate-700'
                                        }`}
                                      >
                                        {isAvailable
                                          ? copy.availableToggle
                                          : copy.soldOutLabel}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleUpdateItem(cat.id, item.id, {
                                            isBestSeller: !item.isBestSeller,
                                          })
                                        }
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                                          item.isBestSeller
                                            ? 'bg-amber-400/20 border-amber-400 text-amber-800'
                                            : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                                        }`}
                                      >
                                        <Star
                                          className={`w-3 h-3 ${
                                            item.isBestSeller
                                              ? 'fill-amber-500 text-amber-500'
                                              : ''
                                          }`}
                                        />
                                        <span>{copy.bestSellerToggle}</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleUpdateItem(cat.id, item.id, {
                                            isOffer: !item.isOffer,
                                          })
                                        }
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                                          item.isOffer
                                            ? 'bg-rose-500/15 border-rose-400 text-rose-700'
                                            : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                                        }`}
                                      >
                                        <Tag className="w-3 h-3" />
                                        <span>{copy.offersToggle}</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleDeleteItem(cat.id, item.id)}
                                        aria-label={copy.deleteItem}
                                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  {item.isEnhanced && item.image && (
                                    <p className="text-[11px] text-emerald-700 font-semibold tabular-nums">
                                      ✓ {item.imagePublicId ? copy.mediaSavedBadge : copy.enhancedBadge}
                                      {item.imageSizeKb ? ` · ${item.imageSizeKb} KB` : ''}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Before / After Comparison Preview */}
                              {item.originalImage && item.image && (
                                <div
                                  dir="ltr"
                                  className="grid grid-cols-2 gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200"
                                >
                                  <div className="space-y-1 text-center">
                                    <img
                                      src={item.originalImage}
                                      alt="Original"
                                      className="w-full aspect-square object-cover rounded-lg border border-slate-200"
                                    />
                                    <span className="block text-[10px] font-bold text-slate-500">
                                      {copy.beforeLabel}
                                    </span>
                                  </div>
                                  <div className="space-y-1 text-center">
                                    <img
                                      src={item.image}
                                      alt="Fixed 1080x1080"
                                      className="w-full aspect-square object-cover rounded-lg border border-emerald-400"
                                    />
                                    <span className="block text-[10px] font-bold text-emerald-700">
                                      {copy.afterLabel} (1080×1080)
                                    </span>
                                  </div>
                                </div>
                              )}

                              <div className="space-y-1.5">
                                <div
                                  className={`grid ${
                                    showArFields && showEnFields
                                      ? 'grid-cols-2'
                                      : 'grid-cols-1'
                                  } gap-2`}
                                >
                                  {showArFields && (
                                    <div>
                                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                                        {isRtl ? 'الاسم بالعربي' : 'Name (Arabic)'}
                                      </label>
                                      <input
                                        type="text"
                                        dir="rtl"
                                        value={item.nameAr}
                                        onChange={(e) => {
                                          handleUpdateItem(cat.id, item.id, {
                                            nameAr: e.target.value,
                                          });
                                        }}
                                        placeholder={isRtl ? 'الاسم بالعربي' : 'Name in Arabic'}
                                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-ar focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                                      />
                                    </div>
                                  )}
                                  {showEnFields && (
                                    <div>
                                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                                        {isRtl ? 'الاسم بالإنجليزي' : 'Name (English)'}
                                      </label>
                                      <input
                                        type="text"
                                        dir="ltr"
                                        value={item.nameEn}
                                        onChange={(e) => {
                                          handleUpdateItem(cat.id, item.id, {
                                            nameEn: e.target.value,
                                          });
                                        }}
                                        placeholder={isRtl ? 'الاسم بالإنجليزي' : 'Name in English'}
                                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-en focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Optional Description Fields with 0 / 100 character counters */}
                              <div className="space-y-1.5">
                                <div
                                  className={`grid grid-cols-1 ${
                                    showArFields && showEnFields ? 'sm:grid-cols-2' : ''
                                  } gap-2`}
                                >
                                  {showArFields && (
                                    <div>
                                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 mb-0.5">
                                        <span>{isRtl ? 'الوصف بالعربي' : 'Description (Arabic)'}</span>
                                        <span className="tabular-nums">
                                          {(item.descAr || '').length} / 100
                                        </span>
                                      </div>
                                      <textarea
                                        rows={2}
                                        dir="rtl"
                                        maxLength={100}
                                        value={item.descAr || ''}
                                        onChange={(e) => {
                                          handleUpdateItem(cat.id, item.id, {
                                            descAr: e.target.value.slice(0, 100),
                                          });
                                        }}
                                        placeholder={isRtl ? 'الوصف بالعربي' : 'Description in Arabic'}
                                        className="w-full p-2 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-ar resize-none focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                                      />
                                    </div>
                                  )}

                                  {showEnFields && (
                                    <div>
                                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 mb-0.5">
                                        <span>{isRtl ? 'الوصف بالإنجليزي' : 'Description (English)'}</span>
                                        <span className="tabular-nums">
                                          {(item.descEn || '').length} / 100
                                        </span>
                                      </div>
                                      <textarea
                                        rows={2}
                                        dir="ltr"
                                        maxLength={100}
                                        value={item.descEn || ''}
                                        onChange={(e) => {
                                          handleUpdateItem(cat.id, item.id, {
                                            descEn: e.target.value.slice(0, 100),
                                          });
                                        }}
                                        placeholder={isRtl ? 'الوصف بالإنجليزي' : 'Description in English'}
                                        className="w-full p-2 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-en resize-none focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-3">
                                <div className="flex items-center gap-2">
                                  <label className="text-xs font-semibold text-slate-600 shrink-0">
                                    {copy.itemPrice}:
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    dir="ltr"
                                    value={item.price}
                                    onChange={(e) =>
                                      handleUpdateItem(cat.id, item.id, {
                                        price: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="w-24 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                                  />
                                </div>

                                {item.isOffer && (
                                  <div className="flex items-center gap-2">
                                    <label className="text-[11px] font-semibold text-rose-600 shrink-0">
                                      {copy.oldPriceLabel}:
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      dir="ltr"
                                      value={item.oldPrice ?? ''}
                                      onChange={(e) =>
                                        handleUpdateItem(cat.id, item.id, {
                                          oldPrice: e.target.value
                                            ? Math.max(0, Number(e.target.value) || 0)
                                            : undefined,
                                        })
                                      }
                                      placeholder="200"
                                      className="w-24 h-9 px-2.5 rounded-lg border border-rose-200 bg-rose-50/40 text-xs font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-rose-500 focus:bg-white"
                                    />
                                  </div>
                                )}
                              </div>

                              <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5">
                                <label className="flex items-center gap-2 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={!!item.hasSizes}
                                    onChange={(e) => handleToggleItemSizes(cat.id, item.id, e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                                  />
                                  <span className="text-xs font-bold text-slate-800">
                                    {isRtl ? 'الصنف ده ليه أحجام' : 'Product has different sizes'}
                                  </span>
                                  {!item.hasSizes && (item.sizes || []).length > 0 && (
                                    <span className="text-[10px] font-semibold text-slate-500">
                                      ({isRtl ? `${(item.sizes || []).length} أحجام محفوظة` : `${(item.sizes || []).length} saved sizes`})
                                    </span>
                                  )}
                                </label>

                                {item.hasSizes && (
                                  <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                      <span className="text-xs font-bold text-slate-700">
                                        {isRtl ? 'أحجام الصنف وأسعارها:' : 'Product Sizes & Prices:'}
                                      </span>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        {['صغير', 'وسط', 'كبير'].map((preset) => (
                                          <button
                                            key={preset}
                                            type="button"
                                            onClick={() => handleAddSizeToItem(cat.id, item.id, preset)}
                                            className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-400 text-[10px] font-bold text-slate-700 cursor-pointer"
                                          >
                                            + {preset}
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          onClick={() => handleAddSizeToItem(cat.id, item.id)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 cursor-pointer"
                                        >
                                          <Plus className="w-3 h-3" />
                                          <span>{isRtl ? 'حجم مخصص' : 'Custom Size'}</span>
                                        </button>
                                      </div>
                                    </div>

                                    {sizeFeedback[item.id] && (
                                      <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                                        {sizeFeedback[item.id]}
                                      </p>
                                    )}

                                    <div className="space-y-2">
                                      {(item.sizes || []).map((sz, szIdx, szArr) => {
                                        const isSzActive = sz.isActive !== false;
                                        const isOrdered = orderedSizeIds.has(sz.id);
                                        return (
                                          <div
                                            key={sz.id}
                                            className={`flex items-center gap-1.5 flex-wrap sm:flex-nowrap bg-white p-2 rounded-lg border ${
                                              isSzActive ? 'border-slate-200' : 'border-slate-200 opacity-65 bg-slate-50'
                                            }`}
                                          >
                                            <div className="flex flex-col gap-0.5 shrink-0">
                                              <button
                                                type="button"
                                                disabled={szIdx === 0}
                                                onClick={() => handleMoveItemSize(cat.id, item.id, szIdx, -1)}
                                                title={isRtl ? 'تحريك لأعلى' : 'Move up'}
                                                className="p-0.5 rounded text-slate-400 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                              >
                                                <ChevronUp className="w-3 h-3" />
                                              </button>
                                              <button
                                                type="button"
                                                disabled={szIdx === szArr.length - 1}
                                                onClick={() => handleMoveItemSize(cat.id, item.id, szIdx, 1)}
                                                title={isRtl ? 'تحريك لأسفل' : 'Move down'}
                                                className="p-0.5 rounded text-slate-400 hover:text-slate-900 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                              >
                                                <ChevronDown className="w-3 h-3" />
                                              </button>
                                            </div>

                                            <input
                                              type="text"
                                              dir={isRtl ? 'rtl' : 'ltr'}
                                              value={sz.name}
                                              onChange={(e) => handleUpdateItemSize(cat.id, item.id, sz.id, { name: e.target.value })}
                                              placeholder={isRtl ? 'مثال: عائلي، جامبو، 250 جرام' : 'Size name'}
                                              className="flex-1 min-w-[100px] h-8 px-2 rounded-md border border-slate-200 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-slate-900"
                                            />
                                            <div className="flex items-center gap-1 shrink-0">
                                              <input
                                                type="number"
                                                min={0}
                                                step="any"
                                                dir="ltr"
                                                value={sz.price}
                                                onChange={(e) =>
                                                  handleUpdateItemSize(cat.id, item.id, sz.id, {
                                                    price: Math.max(0, Number(e.target.value) || 0),
                                                  })
                                                }
                                                placeholder={isRtl ? 'السعر' : 'Price'}
                                                className="w-20 h-8 px-2 rounded-md border border-slate-200 text-xs font-bold tabular-nums focus:outline-none focus:ring-1 focus:ring-slate-900"
                                              />
                                              <span className="text-[11px] font-bold text-slate-500">
                                                {isRtl ? 'جنيه' : 'EGP'}
                                              </span>
                                            </div>

                                            <button
                                              type="button"
                                              disabled={!isSzActive}
                                              onClick={() => handleUpdateItemSize(cat.id, item.id, sz.id, { isDefault: true })}
                                              title={isRtl ? 'الحجم الافتراضي' : 'Default size'}
                                              className={`px-2 py-1 rounded text-[10px] font-bold border cursor-pointer disabled:cursor-not-allowed whitespace-nowrap ${
                                                sz.isDefault && isSzActive
                                                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                                                  : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                                              }`}
                                            >
                                              {sz.isDefault && isSzActive
                                                ? isRtl
                                                  ? 'الافتراضي'
                                                  : 'Default'
                                                : isRtl
                                                ? 'افتراضي'
                                                : 'Set Default'}
                                            </button>

                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleUpdateItemSize(cat.id, item.id, sz.id, {
                                                  isActive: !isSzActive,
                                                })
                                              }
                                              title={isSzActive ? (isRtl ? 'إيقاف الحجم' : 'Disable size') : (isRtl ? 'تفعيل الحجم' : 'Enable size')}
                                              className={`px-2 py-1 rounded text-[10px] font-bold border cursor-pointer whitespace-nowrap ${
                                                isSzActive
                                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                                  : 'bg-slate-200 border-slate-300 text-slate-700'
                                              }`}
                                            >
                                              {isSzActive
                                                ? isRtl
                                                  ? 'مفعل'
                                                  : 'Active'
                                                : isRtl
                                                ? 'موقوف'
                                                : 'Disabled'}
                                            </button>

                                            <button
                                              type="button"
                                              onClick={() => handleDeleteItemSize(cat.id, item.id, sz.id)}
                                              title={
                                                isOrdered
                                                  ? isRtl
                                                    ? 'لا يمكن حذف حجم له طلبات — قم بإيقافه بدلاً من ذلك'
                                                    : 'Cannot delete ordered size — disable instead'
                                                  : isRtl
                                                  ? 'حذف الحجم'
                                                  : 'Delete size'
                                              }
                                              className={`p-1 rounded cursor-pointer ${
                                                isOrdered
                                                  ? 'text-slate-300 hover:text-amber-600 hover:bg-amber-50'
                                                  : 'text-slate-400 hover:text-red-600 hover:bg-red-50'
                                              }`}
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddItem(cat.id)}
                        className="w-full py-2.5 px-3 rounded-lg border border-dashed border-slate-300 hover:border-slate-900 hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>{copy.addNewItem}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <hr className="border-slate-100" />

        {/* 60 Optional Restaurant Photos Section */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setGalleryOpen((v) => !v)}
            className="w-full px-4 py-3 bg-slate-50 flex items-center justify-between gap-2 text-start cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Images className="w-4 h-4 text-slate-700 shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-slate-900">
                {copy.galleryHeading}
              </span>
            </div>
            <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">
              {uploadedGalleryCount} / 60
            </span>
          </button>

          {galleryOpen && (
            <div className="p-3.5 space-y-3 border-t border-slate-100">
              <div className="flex flex-wrap gap-1.5">
                {[0, 1, 2, 3, 4, 5].map((pageIdx) => {
                  const start = pageIdx * 10 + 1;
                  const end = start + 9;
                  return (
                    <button
                      key={pageIdx}
                      type="button"
                      onClick={() => setGalleryPage(pageIdx)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                        galleryPage === pageIdx
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {start}–{end}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                {Array.from({ length: 10 }, (_, idx) => galleryPage * 10 + idx + 1).map(
                  (slotNum) => {
                    const entry = getGallerySlot(slotNum);
                    const isUploading = uploadingSlot === slotNum;
                    return (
                      <div
                        key={slotNum}
                        className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center gap-2.5"
                      >
                        <span className="w-6 text-center text-xs font-extrabold text-slate-500 tabular-nums shrink-0">
                          {slotNum}
                        </span>

                        {entry?.image ? (
                          <img
                            src={entry.image}
                            alt={`Slot ${slotNum}`}
                            className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center shrink-0 text-slate-400">
                            <ImagePlus className="w-4 h-4" />
                          </div>
                        )}

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <input
                            type="text"
                            value={entry?.caption || ''}
                            onChange={(e) =>
                              upsertGallerySlot(slotNum, { caption: e.target.value })
                            }
                            placeholder={`${copy.galleryCaptionPlaceholder} (#${slotNum})`}
                            className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-1 focus:ring-slate-900"
                          />

                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 text-white text-[11px] font-bold cursor-pointer">
                              {isUploading ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Upload className="w-3 h-3" />
                              )}
                              <span>{copy.galleryUploadBtn}</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleGalleryUpload(slotNum, e)}
                                className="hidden"
                              />
                            </label>

                            {entry?.image && (
                              <button
                                type="button"
                                onClick={() => deleteGallerySlot(slotNum)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 text-red-600 hover:bg-red-50 text-[11px] font-bold cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{copy.galleryDeleteBtn}</span>
                              </button>
                            )}

                            {entry?.sizeKb && (
                              <span className="text-[10px] text-emerald-700 font-semibold tabular-nums">
                                {entry.sizeKb} KB
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            </div>
          )}
        </section>

        <hr className="border-slate-100" />

        {/* FEATURE 5: Optional QR Code Toggle & Actions (Default OFF) */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-slate-900 shrink-0" />
              <h2 className="text-sm font-extrabold text-slate-900">
                {copy.qrSectionTitle}
              </h2>
            </div>

            <button
              type="button"
              onClick={() =>
                onChangeMenu((prev) => ({
                  ...prev,
                  showQrCode: !showQrCode,
                }))
              }
              className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                showQrCode
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-slate-300 text-slate-600'
              }`}
            >
              {copy.showQrToggle}: {showQrCode ? 'ON' : 'OFF'}
            </button>
          </div>

          {showQrCode && (
            <div className="pt-2 space-y-3">
              <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col items-center text-center">
                {inlineQrDataUrl ? (
                  <img
                    src={inlineQrDataUrl}
                    alt={`QR ${restaurantName}`}
                    className="w-36 h-36 block"
                  />
                ) : (
                  <div className="w-36 h-36 bg-slate-100 animate-pulse rounded-xl" />
                )}
                <p className="mt-2 text-sm font-extrabold text-slate-900">
                  {restaurantName}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadInlineQr}
                  disabled={!inlineQrDataUrl || qrBusy}
                  className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.downloadQrBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintInlineQr}
                  disabled={!inlineQrDataUrl || qrBusy}
                  className="py-2.5 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.printQrBtn}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        <hr className="border-slate-100" />

        {/* FEATURE 4: Auto Check & Fix Menu Link Section (Hash Routing #/m/code) */}
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-slate-900 shrink-0" />
              <h2 className="text-sm font-extrabold text-slate-900">
                {copy.shortLinkTitle}
              </h2>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 text-xs font-extrabold ${
                isLinkHealthy ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isLinkHealthy ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
              <span>
                {isLinkHealthy ? copy.linkWorksLabel : copy.linkBrokenLabel}
              </span>
            </span>
          </div>

          <div
            dir="ltr"
            className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 font-bold text-xs sm:text-sm text-slate-900 flex items-center justify-between gap-2"
          >
            <span className="truncate select-all">
              {shortLinkUrl.replace(/^https?:\/\//, '')}
            </span>
          </div>

          {linkBrokenFixing && (
            <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{copy.linkBrokenFixingMsg}</span>
            </div>
          )}

          {linkTestedOk && !linkBrokenFixing && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{copy.linkWorksLabel}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {copy.shortLinkDomainLabel}
              </label>
              <input
                type="text"
                dir="ltr"
                value={menu.customDomain ?? resolveShortDomain()}
                onChange={(e) =>
                  onChangeMenu((prev) => ({
                    ...prev,
                    customDomain: e.target.value,
                  }))
                }
                placeholder="admin-menu.example.com"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                /#/m/ code
              </label>
              <input
                type="text"
                dir="ltr"
                value={menu.shortCode || ''}
                onChange={(e) =>
                  onChangeMenu((prev) => ({
                    ...prev,
                    shortCode: e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9-]/g, ''),
                  }))
                }
                placeholder="nile-grill"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-500">{copy.shortLinkDomainHint}</p>

          {/* BIG Test Menu Link button */}
          <a
            href={testLinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              const verified = onVerifyAndRepairLink();
              e.currentTarget.href = verified.testUrl;
              if (verified.repaired) {
                setLinkBrokenFixing(true);
                setTimeout(() => setLinkBrokenFixing(false), 3200);
              } else {
                setLinkTestedOk(true);
                setTimeout(() => setLinkTestedOk(false), 2600);
              }
            }}
            className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>{copy.testMenuLinkBtn}</span>
          </a>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopyCorrectLink}
              className="py-2.5 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedShortLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">{copy.linkCopied}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.copyCorrectLinkBtn}</span>
                </>
              )}
            </button>

            <a
              href={shareWaHref}
              target="_blank"
              rel="noopener noreferrer"
              className="py-2.5 px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{copy.shareOnWhatsapp}</span>
            </a>
          </div>
        </section>
      </div>

      {/* Bottom Sticky Actions: BIG Green Confirm Edits + Secondary Studio Actions */}
      <div className="p-4 border-t border-slate-200 bg-white shrink-0 space-y-2.5">
        {validationError && (
          <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{validationError}</span>
          </div>
        )}

        {justSavedSuccess && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-extrabold text-emerald-800 flex items-center justify-center gap-2 animate-welcome-fade">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{copy.menuSavedSuccess}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onConfirmEdits}
          className="w-full py-3.5 px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.99] cursor-pointer whitespace-nowrap"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{copy.confirmEditsBtn}</span>
        </button>

        <div className={`grid ${showQrCode ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
          <button
            type="button"
            onClick={onOpenDesignImages}
            className="py-2.5 px-3 rounded-xl border border-slate-900 bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{copy.designMenuImages}</span>
          </button>

          {showQrCode && (
            <button
              type="button"
              onClick={onGenerateQr}
              className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{copy.generateQr}</span>
            </button>
          )}
        </div>

        <p className="text-center text-[10px] text-slate-400 font-medium">
          {copy.autoSavedHint}
        </p>
      </div>
    </aside>
  );
}
