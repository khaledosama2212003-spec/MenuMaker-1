import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Facebook,
  Globe,
  Instagram,
  LocateFixed,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Palette,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
  Star,
  Tag,
  Trash2,
  Truck,
  Utensils,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  AppliedDiscountInfo,
  BranchRecord,
  CustomerThemeId,
  DeliveryZoneRecord,
  Language,
  MenuData,
  MenuItem,
  OrderPaymentMethod,
  OrderType,
  ProductSize,
  SelectiveColorPartKey,
  TemplateSectionId,
  TemplateSettings,
  ThemeId,
  resolveMenuStatus,
} from '../types/menu';
import { CUSTOMER_THEME_IDS, MENU_THEMES } from '../utils/themes';
import { resolveMenuAppearance } from '../utils/themeLibrary';
import { normalizeMediaUrl } from '../utils/r2Media';
import {
  buildGoogleMapsDirectionsHref,
  buildGoogleMapsHref,
  buildOrderWhatsAppMessage,
  buildSocialWhatsAppUrl,
  buildTelHref,
  buildWhatsAppHref,
  computeOrderTotals,
  extractGoogleMapsEmbedSrc,
  formatOrderAmount,
  formatWhatsAppNumber,
  isRestaurantOpenNow,
  normalizeDiscountCode,
  normalizeExternalUrl,
  sanitizeEgyptianLandlineInput,
  sanitizeEgyptianMobileInput,
  validateEgyptianLandline,
  validateEgyptianMobile,
} from '../utils/phone';
import { generateQrWithLogoDataUrl } from '../utils/qrHelper';
import {
  buildShortMenuLink,
  loadCustomerTheme,
  resolveWelcomePhrase,
  saveCustomerTheme,
} from '../utils/shortLink';
import {
  DEFAULT_HERO_FOOD_IMAGE,
  loadHeroVideoUrl,
  resolveRestaurantVideoKey,
} from '../utils/heroVideoStorage';
import { useMenuPWA } from '../utils/menuPwa';
import {
  apiFetchPublicDeliveryOptions,
  apiSubmitOrder,
  apiTrackItemClick,
  apiTrackMenuView,
  apiValidateDiscountCode,
} from '../utils/apiClient';

function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

interface CartEntry {
  cartKey: string;
  itemId: string;
  sizeId?: string;
  sizeName?: string;
  nameAr: string;
  nameEn: string;
  price: number;
  image?: string;
  quantity: number;
  notes?: string;
}

interface CustomerMenuViewProps {
  menu: MenuData;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  shortCode: string;
  customSettingsOverride?: TemplateSettings;
  highlightedPart?: SelectiveColorPartKey | null;
}

const CUSTOMER_LABELS = {
  ar: {
    chooseColor: 'اختار اللون',
    all: 'الكل',
    bestSeller: 'الأكثر مبيعا',
    bestSellersSection: 'الأكثر مبيعا',
    offersSection: 'العروض والخصومات',
    offerBadge: 'عرض خاص',
    soldOut: 'خلصان',
    currency: 'جنيه',
    callNow: 'اتصل الآن',
    orderNow: 'اطلب الآن',
    searchPlaceholder: 'ابحث عن صنف...',
    openNow: 'مفتوح الآن',
    closedNow: 'مغلق الآن',
    delivery: 'توصيل',
    takeaway: 'تيك أواي',
    dineIn: 'صالة',
    minOrder: 'الحد الأدنى',
    deliveryFee: 'التوصيل',
    galleryTitle: 'معرض الصور',
    contactTitle: 'تواصل معنا',
    ourLocationTitle: 'موقعنا',
    ourBranchesTitle: 'فروعنا',
    selectBranchPrompt: 'اختر الفرع لعرض الموقع على الخريطة:',
    getDirections: 'الاتجاهات (خرائط جوجل)',
    branchCall: 'اتصال',
    branchWhatsapp: 'واتساب',
    copyAddress: 'نسخ العنوان',
    addressCopied: 'تم النسخ',
    whatsappDirect: 'واتساب',
    scanToShare: 'امسح عشان تشارك المنيو',
    followUsTitle: 'تابعنا وتواصل معنا',
    unavailableTitle: 'المنيو ده مش متاح',
    unavailableDesc: 'يرجى التواصل مع المطعم مباشرة.',
  },
  en: {
    chooseColor: 'Choose Color',
    all: 'All',
    bestSeller: 'Best Seller',
    bestSellersSection: 'Best Sellers',
    offersSection: 'Special Offers',
    offerBadge: 'Offer',
    soldOut: 'Sold Out',
    currency: 'EGP',
    callNow: 'Call Now',
    orderNow: 'Order Now',
    searchPlaceholder: 'Search menu items...',
    openNow: 'Open Now',
    closedNow: 'Closed',
    delivery: 'Delivery',
    takeaway: 'Takeaway',
    dineIn: 'Dine In',
    minOrder: 'Min Order',
    deliveryFee: 'Delivery Fee',
    galleryTitle: 'Photo Gallery',
    contactTitle: 'Contact Us',
    ourLocationTitle: 'Our Location',
    ourBranchesTitle: 'Our Branches',
    selectBranchPrompt: 'Select branch to view on map:',
    getDirections: 'Get Directions',
    branchCall: 'Call',
    branchWhatsapp: 'WhatsApp',
    copyAddress: 'Copy Address',
    addressCopied: 'Copied',
    whatsappDirect: 'WhatsApp',
    scanToShare: 'Scan to share menu',
    followUsTitle: 'Follow & Contact Us',
    unavailableTitle: 'This menu is not available',
    unavailableDesc: 'Please contact the restaurant directly.',
  },
} as const;

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className || 'w-4 h-4'}
      aria-hidden="true"
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.87a8.16 8.16 0 0 0 4.76 1.52v-3.4a4.85 4.85 0 0 1-1-.3Z" />
    </svg>
  );
}

export function CustomerMenuView(props: CustomerMenuViewProps) {
  const { menu, lang } = props;
  const status = resolveMenuStatus(menu);
  const langMode = menu.menuLanguageMode || 'both';
  const effectiveLang: Language =
    langMode === 'ar' ? 'ar' : langMode === 'en' ? 'en' : lang;
  const isRtl = effectiveLang === 'ar';
  const restaurantName = isRtl
    ? menu.restaurantNameAr || menu.restaurantNameEn
    : menu.restaurantNameEn || menu.restaurantNameAr;

  const optimizedLogo = normalizeMediaUrl(menu.logo, 320);

  if (status === 'paused') {
    const sl = menu.socialLinks || {};
    const waNum = (
      sl.whatsappNumber ||
      menu.whatsappPhone ||
      sl.phone ||
      menu.phone ||
      ''
    ).trim();
    const restaurantTitle = restaurantName || 'المطعم';
    const waHref = sl.whatsappLink?.trim()
      ? normalizeExternalUrl(sl.whatsappLink)
      : waNum
      ? buildSocialWhatsAppUrl(waNum)
      : buildWhatsAppHref(waNum, restaurantTitle, effectiveLang);
    const contactHref =
      waHref && waHref !== '#' ? waHref : buildTelHref(sl.phone || menu.phone || '');

    return (
      <div
        dir="rtl"
        className="min-h-screen w-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-amber-50 via-white to-amber-50/70 text-slate-900 font-ar"
      >
        <div className="max-w-md w-full rounded-3xl bg-white border border-amber-200 shadow-xl p-8 flex flex-col items-center space-y-5">
          {optimizedLogo ? (
            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-amber-200 shadow-md bg-white flex items-center justify-center">
              <img
                src={optimizedLogo}
                alt={restaurantName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-20 h-20 rounded-full bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700">
              <UtensilsCrossed className="w-9 h-9" />
            </div>
          )}

          {restaurantName && (
            <p className="text-sm font-extrabold text-slate-700">
              {restaurantName}
            </p>
          )}

          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>متوقف مؤقتاً</span>
          </span>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
            المنيو متوقف مؤقتاً
          </h1>

          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            نعتذر، المنيو متوقف مؤقتاً، حاول مرة أخرى قريباً
          </p>

          {contactHref && contactHref !== '#' && (
            <a
              href={contactHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[48px] px-6 py-3 rounded-2xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>تواصل مع المطعم</span>
            </a>
          )}
        </div>
      </div>
    );
  }

  if (status === 'closed') {
    const hasHours = Boolean(
      (menu.openTime && menu.openTime.trim()) ||
        (menu.closeTime && menu.closeTime.trim())
    );
    return (
      <div
        dir="rtl"
        className="min-h-screen w-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-slate-100 via-white to-slate-100 text-slate-900 font-ar"
      >
        <div className="max-w-md w-full rounded-3xl bg-white border border-red-200 shadow-xl p-8 flex flex-col items-center space-y-5">
          {optimizedLogo ? (
            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-red-100 shadow-md bg-white flex items-center justify-center">
              <img
                src={optimizedLogo}
                alt={restaurantName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-20 h-20 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
              <UtensilsCrossed className="w-9 h-9" />
            </div>
          )}

          {restaurantName && (
            <p className="text-sm font-extrabold text-slate-700">
              {restaurantName}
            </p>
          )}

          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-100 text-red-700 text-xs font-extrabold">
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <span>مغلق</span>
          </span>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
            المطعم مغلق حالياً
          </h1>

          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            المطعم مغلق حالياً، سنعود قريباً
          </p>

          {hasHours && (
            <div className="w-full rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold text-slate-700">
              <Clock className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                ساعات العمل:{' '}
                <span dir="ltr">
                  {menu.openTime || '--:--'} – {menu.closeTime || '--:--'}
                </span>
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <ActiveCustomerMenuView {...props} />;
}

function ActiveCustomerMenuView({
  menu,
  lang,
  onChangeLang,
  shortCode,
  customSettingsOverride,
  highlightedPart = null,
}: CustomerMenuViewProps) {
  const langMode = menu.menuLanguageMode || 'both';
  const effectiveLang: Language =
    langMode === 'ar' ? 'ar' : langMode === 'en' ? 'en' : lang;
  const isRtl = effectiveLang === 'ar';
  const labels = CUSTOMER_LABELS[effectiveLang];

  const allowColorChoice = menu.allowCustomerColorChoice === true;

  const [selectedTheme, setSelectedTheme] = useState<ThemeId>(() => {
    if (allowColorChoice) {
      const saved = loadCustomerTheme(shortCode);
      if (saved && MENU_THEMES[saved]) return saved;
    }
    return menu.theme;
  });
  const [customerOverrodeTheme, setCustomerOverrodeTheme] = useState(false);

  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [selectedBranchIdx, setSelectedBranchIdx] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [bottomQrUrl, setBottomQrUrl] = useState<string>('');
  const [idbVideoUrl, setIdbVideoUrl] = useState<string>('');
  const [showIosInstallModal, setShowIosInstallModal] = useState(false);
  const [showDesktopInstallModal, setShowDesktopInstallModal] = useState(false);

  // Shopping Cart, Item Details Popup & WhatsApp Checkout State
  const cartStorageKey = `menu_cart_${shortCode || 'default'}`;
  const [cart, setCart] = useState<CartEntry[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(cartStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as CartEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [popupItem, setPopupItem] = useState<MenuItem | null>(null);
  const [popupQty, setPopupQty] = useState(1);
  const [popupNotes, setPopupNotes] = useState('');
  const [popupSizeId, setPopupSizeId] = useState<string>('');
  const [popupSizeError, setPopupSizeError] = useState<string | null>(null);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  const [orderType, setOrderType] = useState<OrderType>('delivery');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [whatsappSameAsPrimary, setWhatsappSameAsPrimary] = useState(false);
  const [landline, setLandline] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerLatitude, setCustomerLatitude] = useState<number | null>(null);
  const [customerLongitude, setCustomerLongitude] = useState<number | null>(null);
  const [phoneErrors, setPhoneErrors] = useState<{
    customerPhone?: string;
    secondaryPhone?: string;
    whatsappNumber?: string;
    landline?: string;
  }>({});
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>('cash');
  const [orderNotes, setOrderNotes] = useState('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [submittedOrderInfo, setSubmittedOrderInfo] = useState<{
    orderId: string;
    whatsappUrl: string;
    orderType: OrderType;
    subtotal: number;
    discountCode?: string | null;
    discountAmount: number;
    deliveryFee: number;
    total: number;
  } | null>(null);

  const [deliveryBranches, setDeliveryBranches] = useState<BranchRecord[]>([]);
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZoneRecord[]>([]);
  const [deliveryOptionsLoading, setDeliveryOptionsLoading] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [nearestDistanceKm, setNearestDistanceKm] = useState<number | null>(null);
  const [geoStatusMsg, setGeoStatusMsg] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  const [discountCodeInput, setDiscountCodeInput] = useState('');
  const [appliedDiscount, setAppliedDiscount] =
    useState<AppliedDiscountInfo | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [discountNotice, setDiscountNotice] = useState<string | null>(null);
  const [validatingDiscount, setValidatingDiscount] = useState(false);

  const isPreviewMode =
    shortCode.startsWith('preview-') ||
    shortCode.startsWith('selective-live-') ||
    shortCode.startsWith('palette-live-') ||
    shortCode.startsWith('tpl-') ||
    Boolean(customSettingsOverride);
  const {
    isInstalled: pwaInstalled,
    isIOS,
    canNativePrompt,
    triggerNativeInstall,
    markInstalledManually,
  } = useMenuPWA(menu, shortCode, effectiveLang, isPreviewMode);

  const rootPreviewRef = useRef<HTMLDivElement>(null);
  const colorDropdownRef = useRef<HTMLDivElement>(null);
  const categoriesAnchorRef = useRef<HTMLDivElement>(null);
  const galleryScrollRef = useRef<HTMLDivElement>(null);
  const viewTrackedKeyRef = useRef<string>('');
  const discountValidationSeqRef = useRef(0);
  const lastValidatedDiscountSigRef = useRef('');

  const analyticsMenuKey = menu.shortCode || menu.id || shortCode;

  useEffect(() => {
    if (isPreviewMode) return;
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, cartStorageKey, isPreviewMode]);

  useEffect(() => {
    if (isPreviewMode || !analyticsMenuKey) return;
    if (viewTrackedKeyRef.current === analyticsMenuKey) return;
    viewTrackedKeyRef.current = analyticsMenuKey;
    void apiTrackMenuView(analyticsMenuKey);
  }, [isPreviewMode, analyticsMenuKey]);

  useEffect(() => {
    if (isPreviewMode) return;
    let active = true;
    setDeliveryOptionsLoading(true);
    void apiFetchPublicDeliveryOptions()
      .then((res) => {
        if (!active) return;
        setDeliveryBranches(res.branches);
        setDeliveryZones(res.zones);
        setSelectedBranchId((prev) =>
          prev && res.branches.some((b) => b.id === prev) ? prev : ''
        );
        setSelectedZoneId((prev) =>
          prev && res.zones.some((z) => z.id === prev) ? prev : ''
        );
      })
      .finally(() => {
        if (active) setDeliveryOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isPreviewMode, cartDrawerOpen]);

  const getActiveSizes = (item: MenuItem): ProductSize[] => {
    if (!item.hasSizes || !Array.isArray(item.sizes)) return [];
    return item.sizes
      .filter((s) => s && s.isActive !== false && String(s.name || '').trim() !== '' && Number(s.price) > 0)
      .slice()
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  };

  const getDefaultActiveSize = (item: MenuItem): ProductSize | null => {
    const active = getActiveSizes(item);
    if (active.length === 0) return null;
    return active.find((s) => s.isDefault) || active[0];
  };

  const getMinDisplayPrice = (item: MenuItem): { hasSizes: boolean; price: number } => {
    const active = getActiveSizes(item);
    if (active.length === 0) {
      return { hasSizes: false, price: Number(item.price) || 0 };
    }
    const minPrice = Math.min(...active.map((s) => Number(s.price) || 0));
    return { hasSizes: true, price: minPrice };
  };

  const handleDishCardClick = (item: MenuItem) => {
    if (!isPreviewMode && analyticsMenuKey) {
      void apiTrackItemClick(analyticsMenuKey, {
        itemId: item.id,
        nameAr: item.nameAr,
        nameEn: item.nameEn,
      });
    }
    const defSize = getDefaultActiveSize(item);
    setPopupItem(item);
    setPopupQty(1);
    setPopupNotes('');
    setPopupSizeId(defSize ? defSize.id : '');
    setPopupSizeError(null);
  };

  const addItemToCart = (
    item: MenuItem,
    qty = 1,
    notes = '',
    selectedSize?: ProductSize | null
  ) => {
    if (item.isAvailable === false) return;
    const activeSizes = getActiveSizes(item);
    if (activeSizes.length > 0 && !selectedSize) {
      handleDishCardClick(item);
      return;
    }
    const sizeId = selectedSize ? selectedSize.id : undefined;
    const sizeName = selectedSize ? selectedSize.name : undefined;
    const unitPrice = selectedSize ? Number(selectedSize.price) || 0 : Number(item.price) || 0;
    const cleanNotes = notes.trim();
    const cartKeyParts = [item.id];
    if (sizeId) cartKeyParts.push(`sz:${sizeId}`);
    if (cleanNotes) cartKeyParts.push(`n:${cleanNotes}`);
    const cartKey = cartKeyParts.join('::');

    setCart((prev) => {
      const existing = prev.find((c) => c.cartKey === cartKey);
      if (existing) {
        return prev.map((c) =>
          c.cartKey === cartKey ? { ...c, quantity: c.quantity + qty } : c
        );
      }
      return [
        ...prev,
        {
          cartKey,
          itemId: item.id,
          sizeId,
          sizeName,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          price: unitPrice,
          image: item.image,
          quantity: qty,
          notes: cleanNotes || undefined,
        },
      ];
    });
  };

  const updateCartItemQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          c.cartKey === cartKey ? { ...c, quantity: c.quantity + delta } : c
        )
        .filter((c) => c.quantity > 0)
    );
  };

  const getItemCartCount = (itemId: string): number =>
    cart
      .filter((c) => c.itemId === itemId)
      .reduce((sum, c) => sum + c.quantity, 0);

  const selectedBranch = useMemo(
    () => deliveryBranches.find((b) => b.id === selectedBranchId) || null,
    [deliveryBranches, selectedBranchId]
  );

  const branchActiveZones = useMemo(
    () => deliveryZones.filter((z) => z.branchId === selectedBranchId),
    [deliveryZones, selectedBranchId]
  );

  const selectedZone = useMemo(
    () => branchActiveZones.find((z) => z.id === selectedZoneId) || null,
    [branchActiveZones, selectedZoneId]
  );

  const handleCaptureCustomerLocation = () => {
    setGeoStatusMsg(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatusMsg(
        isRtl
          ? 'المتصفح لا يدعم تحديد الموقع تلقائياً، يمكنك إكمال الطلب بكتابة العنوان يدوياً.'
          : 'Geolocation is not supported by your browser; you can complete your order by typing your address.'
      );
      return;
    }

    const branchesWithCoords = deliveryBranches.filter(
      (b) =>
        typeof b.latitude === 'number' &&
        Number.isFinite(b.latitude) &&
        typeof b.longitude === 'number' &&
        Number.isFinite(b.longitude)
    );

    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const userLat = Math.round(pos.coords.latitude * 1_000_000) / 1_000_000;
        const userLng = Math.round(pos.coords.longitude * 1_000_000) / 1_000_000;
        setCustomerLatitude(userLat);
        setCustomerLongitude(userLng);
        setCheckoutError(null);

        if (branchesWithCoords.length > 0) {
          let closest: BranchRecord | null = null;
          let minKm = Infinity;
          for (const b of branchesWithCoords) {
            const dist = haversineDistanceKm(
              userLat,
              userLng,
              b.latitude as number,
              b.longitude as number
            );
            if (dist < minKm) {
              minKm = dist;
              closest = b;
            }
          }
          if (closest) {
            if (closest.id !== selectedBranchId) {
              setSelectedZoneId('');
            }
            setSelectedBranchId(closest.id);
            setNearestDistanceKm(minKm);
          }
        }
        setGeoLoading(false);
      },
      () => {
        setGeoLoading(false);
        // Optional geolocation: allow customer to proceed normally with typed address
        setGeoStatusMsg(
          isRtl
            ? 'يمكنك الاستمرار في الطلب بكتابة العنوان يدوياً.'
            : 'Location was not shared — you can continue normally with your address.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const cartSummary = useMemo(() => {
    const count = cart.reduce((sum, c) => sum + c.quantity, 0);
    const rawSubtotal = cart.reduce((sum, c) => sum + c.price * c.quantity, 0);
    const rawDeliveryFee =
      orderType === 'delivery' && selectedZone
        ? Number(selectedZone.deliveryFee) || 0
        : 0;
    const rawDiscount = appliedDiscount
      ? Number(appliedDiscount.discountAmount) || 0
      : 0;
    const totals = computeOrderTotals({
      subtotal: rawSubtotal,
      discountAmount: rawDiscount,
      deliveryFee: rawDeliveryFee,
      orderType,
    });
    return { count, ...totals };
  }, [cart, orderType, selectedZone, appliedDiscount]);

  const handleApplyDiscountCode = async () => {
    const normalized = normalizeDiscountCode(discountCodeInput);
    setDiscountCodeInput(normalized);
    setDiscountNotice(null);
    if (!normalized) {
      setDiscountError(
        isRtl ? 'من فضلك اكتب كود الخصم أولاً' : 'Please enter a discount code'
      );
      return;
    }
    if (cartSummary.subtotal <= 0) {
      setDiscountError(
        isRtl ? 'أضف أصنافاً للسلة أولاً' : 'Add items to your cart first'
      );
      return;
    }

    const seq = ++discountValidationSeqRef.current;
    setValidatingDiscount(true);
    setDiscountError(null);
    try {
      const res = await apiValidateDiscountCode({
        code: normalized,
        subtotal: cartSummary.subtotal,
        branchId: selectedBranchId || undefined,
      });
      if (seq !== discountValidationSeqRef.current) return;
      if (res.ok && res.applied) {
        lastValidatedDiscountSigRef.current = `${res.applied.code}|${cartSummary.subtotal}|${selectedBranchId}`;
        setAppliedDiscount(res.applied);
        setDiscountCodeInput(res.applied.code);
        setDiscountError(null);
        setDiscountNotice(null);
      } else {
        lastValidatedDiscountSigRef.current = '';
        setAppliedDiscount(null);
        setDiscountError(
          res.error || (isRtl ? 'كود الخصم غير صالح' : 'Invalid discount code')
        );
      }
    } finally {
      if (seq === discountValidationSeqRef.current) {
        setValidatingDiscount(false);
      }
    }
  };

  const handleRemoveDiscountCode = () => {
    discountValidationSeqRef.current += 1;
    lastValidatedDiscountSigRef.current = '';
    setAppliedDiscount(null);
    setDiscountError(null);
    setDiscountNotice(null);
  };

  // Re-validate active discount code automatically if cart subtotal or selected branch changes
  useEffect(() => {
    const activeCode = appliedDiscount?.code;
    if (!activeCode) return;

    if (cartSummary.subtotal <= 0) {
      lastValidatedDiscountSigRef.current = '';
      setAppliedDiscount(null);
      setDiscountError(null);
      setDiscountNotice(null);
      return;
    }

    const sig = `${activeCode}|${cartSummary.subtotal}|${selectedBranchId}`;
    if (sig === lastValidatedDiscountSigRef.current) return;

    let cancelled = false;
    const seq = ++discountValidationSeqRef.current;
    setValidatingDiscount(true);

    void apiValidateDiscountCode({
      code: activeCode,
      subtotal: cartSummary.subtotal,
      branchId: selectedBranchId || undefined,
    })
      .then((res) => {
        if (cancelled || seq !== discountValidationSeqRef.current) return;
        if (res.ok && res.applied) {
          lastValidatedDiscountSigRef.current = `${res.applied.code}|${cartSummary.subtotal}|${selectedBranchId}`;
          setAppliedDiscount(res.applied);
          setDiscountError(null);
          setDiscountNotice(null);
        } else {
          lastValidatedDiscountSigRef.current = '';
          setAppliedDiscount(null);
          const reason =
            res.error ||
            (isRtl ? 'لم يعد مستوفياً لشروط الطلب' : 'No longer applies to order');
          setDiscountError(null);
          setDiscountNotice(
            isRtl
              ? `تم إلغاء كود الخصم (${activeCode}): ${reason}`
              : `Discount code (${activeCode}) removed: ${reason}`
          );
        }
      })
      .finally(() => {
        if (!cancelled && seq === discountValidationSeqRef.current) {
          setValidatingDiscount(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [appliedDiscount?.code, cartSummary.subtotal, selectedBranchId, isRtl]);

  useEffect(() => {
    if (!highlightedPart || !rootPreviewRef.current) return;
    const target = rootPreviewRef.current.querySelector<HTMLElement>(
      `[data-color-part="${highlightedPart}"]`
    );
    if (!target) return;
    // Scroll only the nearest scrollable preview container so outer page stays steady
    let scrollParent: HTMLElement | null = target.parentElement;
    while (scrollParent && scrollParent !== document.body) {
      const style = window.getComputedStyle(scrollParent);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        scrollParent.scrollHeight > scrollParent.clientHeight
      ) {
        const parentRect = scrollParent.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const offsetTop =
          targetRect.top -
          parentRect.top +
          scrollParent.scrollTop -
          scrollParent.clientHeight / 2 +
          targetRect.height / 2;
        scrollParent.scrollTo({
          top: Math.max(0, offsetTop),
          behavior: 'smooth',
        });
        break;
      }
      scrollParent = scrollParent.parentElement;
    }
  }, [highlightedPart]);

  useEffect(() => {
    let active = true;
    if (menu.heroBgType !== 'video' || menu.heroVideoUrl) {
      setIdbVideoUrl('');
      return;
    }
    const key = resolveRestaurantVideoKey(menu);
    loadHeroVideoUrl(key).then((url) => {
      if (active && url) setIdbVideoUrl(url);
    });
    return () => {
      active = false;
    };
  }, [menu.id, menu.shortCode, menu.heroBgType, menu.heroVideoUrl]);

  useEffect(() => {
    if (!allowColorChoice) {
      setSelectedTheme(menu.theme);
      setCustomerOverrodeTheme(false);
      setColorMenuOpen(false);
      return;
    }
    const saved = loadCustomerTheme(shortCode);
    if (saved && MENU_THEMES[saved]) {
      setSelectedTheme(saved);
      setCustomerOverrodeTheme(true);
    } else {
      setSelectedTheme(menu.theme);
      setCustomerOverrodeTheme(false);
    }
  }, [shortCode, menu.theme, allowColorChoice]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        colorDropdownRef.current &&
        !colorDropdownRef.current.contains(e.target as Node)
      ) {
        setColorMenuOpen(false);
      }
    }
    if (colorMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [colorMenuOpen]);

  useEffect(() => {
    if (menu.showQrCode !== true) {
      setBottomQrUrl('');
      return;
    }
    const cleanCode = shortCode.replace(/^preview-/, '') || menu.shortCode || 'menu';
    const targetUrl = buildShortMenuLink(cleanCode, menu.customDomain);
    let active = true;
    generateQrWithLogoDataUrl(targetUrl, menu.logo, 320)
      .then((url) => {
        if (active) setBottomQrUrl(url);
      })
      .catch(() => {
        if (active) setBottomQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [menu.showQrCode, menu.logo, menu.customDomain, menu.shortCode, shortCode]);

  const theme = resolveMenuAppearance(
    menu,
    selectedTheme,
    customSettingsOverride,
    customerOverrodeTheme && allowColorChoice
  );

  const headingFont = isRtl ? theme.arHeadingFont : theme.enHeadingFont;
  const bodyFont = isRtl ? theme.arBodyFont : theme.enBodyFont;

  const restaurantName = isRtl
    ? menu.restaurantNameAr || menu.restaurantNameEn
    : menu.restaurantNameEn || menu.restaurantNameAr;

  if (menu.isActive === false) {
    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-50 text-slate-900"
        style={{ fontFamily: bodyFont }}
      >
        <UtensilsCrossed className="w-12 h-12 text-slate-400 mb-4" />
        <h1 className="text-2xl font-extrabold mb-2">{labels.unavailableTitle}</h1>
        <p className="text-sm text-slate-600 max-w-sm">{labels.unavailableDesc}</p>
      </div>
    );
  }

  const handleChooseColor = (themeId: CustomerThemeId) => {
    if (!allowColorChoice) return;
    setSelectedTheme(themeId);
    setCustomerOverrodeTheme(true);
    saveCustomerTheme(shortCode, themeId);
    setColorMenuOpen(false);
  };

  const welcomePhrase = resolveWelcomePhrase(menu, effectiveLang);
  const address = isRtl
    ? menu.addressAr?.trim() || menu.addressEn?.trim() || ''
    : menu.addressEn?.trim() || menu.addressAr?.trim() || '';

  const openStatus = isRestaurantOpenNow(menu.openTime, menu.closeTime);

  const effectiveCategoryId =
    activeCategoryId === 'all' ||
    menu.categories.some((c) => c.id === activeCategoryId)
      ? activeCategoryId
      : 'all';

  const q = searchQuery.trim().toLowerCase();
  const visibleCategories = (
    effectiveCategoryId === 'all'
      ? menu.categories
      : menu.categories.filter((c) => c.id === effectiveCategoryId)
  )
    .map((cat) => ({
      ...cat,
      items: q
        ? cat.items.filter(
            (it) =>
              it.nameAr.toLowerCase().includes(q) ||
              it.nameEn.toLowerCase().includes(q) ||
              (it.descAr || '').toLowerCase().includes(q) ||
              (it.descEn || '').toLowerCase().includes(q)
          )
        : cat.items,
    }))
    .filter((cat) => !q || cat.items.length > 0);

  const allItems = menu.categories.flatMap((c) => c.items);
  const bestSellerItems = allItems.filter(
    (it) => it.isBestSeller && it.isAvailable !== false
  );
  const offerItems = allItems.filter(
    (it) =>
      (it.isOffer || (it.oldPrice && it.oldPrice > it.price)) &&
      it.isAvailable !== false
  );

  // Social & Contact links
  const sl = menu.socialLinks || {};
  const effectivePhone = (sl.phone || menu.phone || '').trim();
  const effectiveWaNum = (sl.whatsappNumber || menu.whatsappPhone || effectivePhone).trim();
  const explicitWaLink = sl.whatsappLink?.trim()
    ? normalizeExternalUrl(sl.whatsappLink)
    : '';
  const directWhatsappUrl =
    explicitWaLink || (effectiveWaNum ? buildSocialWhatsAppUrl(effectiveWaNum) : '');
  const formattedWaHref = buildWhatsAppHref(effectiveWaNum, restaurantName, effectiveLang);
  const whatsappOrderHref =
    explicitWaLink && !(sl.whatsappNumber?.trim() || menu.whatsappPhone?.trim())
      ? explicitWaLink
      : formattedWaHref !== '#'
      ? formattedWaHref
      : directWhatsappUrl || '#';
  const telHref = buildTelHref(effectivePhone);

  const showPhoneIcon = sl.showPhone !== false && Boolean(effectivePhone);
  const showWaIcon =
    sl.showWhatsapp !== false && Boolean(directWhatsappUrl || effectiveWaNum);
  const showIgIcon =
    sl.showInstagram !== false && Boolean(sl.instagramLink?.trim());
  const showTiktokIcon =
    sl.showTiktok !== false && Boolean(sl.tiktokLink?.trim());
  const showFbIcon =
    sl.showFacebook !== false && Boolean(sl.facebookLink?.trim());

  const igHref = normalizeExternalUrl(sl.instagramLink);
  const tiktokHref = normalizeExternalUrl(sl.tiktokLink);
  const fbHref = normalizeExternalUrl(sl.facebookLink);

  const galleryPhotos = (menu.galleryPhotos || []).filter((p) => !!p.image);
  const branches = (menu.branches || []).filter(
    (b) =>
      b.nameAr.trim() ||
      b.nameEn.trim() ||
      b.addressAr.trim() ||
      b.addressEn.trim() ||
      (b.googleMapsUrl || '').trim() ||
      (b.googleMapsEmbedUrl || '').trim()
  );

  const safeBranchIdx = Math.min(
    selectedBranchIdx,
    Math.max(0, branches.length - 1)
  );
  const activeBranch = branches[safeBranchIdx];

  const extraCallNumbers = [menu.phone2, menu.phone3, menu.phone4]
    .map((p) => (p || '').trim())
    .filter(Boolean);

  const handleCopyAddress = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 2000);
    } catch {
      // Ignore
    }
  };

  const scrollGallery = (dir: 'prev' | 'next') => {
    const el = galleryScrollRef.current;
    if (!el) return;
    const step = 280;
    const delta = dir === 'next' ? (isRtl ? -step : step) : isRtl ? step : -step;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const showLangToggle = langMode === 'both';

  const pc = theme.partColors || {};
  const heroOverlayColor = pc.heroOverlay;
  const restaurantNameColor = pc.restaurantName || '#FFFFFF';
  const restaurantSubtitleColor = pc.restaurantSubtitle || 'rgba(255,255,255,0.95)';
  const installBtnBgColor = pc.installBtnBg || '#FFFFFF';
  const installBtnTextColor = pc.installBtnText || '#0F172A';
  const categoryTitleColor = pc.categoryTitle || theme.accentBg;
  const itemCardBgColor = pc.itemCardBg || theme.surfaceBg;
  const itemNameColor = pc.itemName || theme.textPrimary;
  const itemPriceColor = pc.priceColor || theme.accentBg;
  const bottomBarBgColor = pc.bottomBarBg || theme.surfaceBg;
  const pageBgColor = pc.pageBg || theme.canvasBg;

  const getHighlightStyle = (part: SelectiveColorPartKey): React.CSSProperties => {
    if (highlightedPart !== part) return {};
    return {
      outline: '2.5px dashed #F59E0B',
      outlineOffset: part === 'heroOverlay' || part === 'pageBg' ? '-4px' : '3px',
      boxShadow: '0 0 0 4px rgba(245, 158, 11, 0.28)',
      borderRadius:
        part === 'heroOverlay' || part === 'pageBg' ? undefined : '8px',
    };
  };

  const cardContainerStyle: React.CSSProperties = {
    backgroundColor: itemCardBgColor,
    borderColor: theme.borderColor,
    borderRadius: `${theme.cardRadiusPx}px`,
    boxShadow: theme.cardStyle === 'minimal' ? 'none' : theme.shadowCss,
  };

  const rawHeroImg =
    theme.heroBackgroundImage || menu.brandBgImage || DEFAULT_HERO_FOOD_IMAGE;
  const optimizedHeroBg = normalizeMediaUrl(rawHeroImg, 1400) || DEFAULT_HERO_FOOD_IMAGE;
  const optimizedCoverFallback =
    normalizeMediaUrl(
      menu.heroVideoCoverImage || theme.heroBackgroundImage || menu.brandBgImage,
      1400
    ) || DEFAULT_HERO_FOOD_IMAGE;
  const effectiveHeroVideoUrl = menu.heroVideoUrl || idbVideoUrl;
  const isVideoHeroActive =
    menu.heroBgType === 'video' && Boolean(effectiveHeroVideoUrl);
  const heroSubtitle = isRtl
    ? menu.subtitleAr?.trim() || menu.subtitleEn?.trim() || ''
    : menu.subtitleEn?.trim() || menu.subtitleAr?.trim() || '';

  const optimizedMenuBg = normalizeMediaUrl(theme.menuBackgroundImage, 1600);
  const optimizedLogo = normalizeMediaUrl(menu.logo, 360);

  const handleInstallHeroClick = async () => {
    if (pwaInstalled) return;
    if (isIOS) {
      setShowIosInstallModal(true);
      return;
    }
    if (canNativePrompt) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'accepted') return;
    }
    setShowDesktopInstallModal(true);
  };

  const renderSection = (sectionId: TemplateSectionId) => {
    switch (sectionId) {
      case 'hero':
        return (
          <header
            key="hero"
            className="relative w-full min-h-[65svh] px-5 sm:px-8 pt-16 sm:pt-14 pb-10 text-center flex flex-col items-center justify-center border-b overflow-hidden"
            style={{
              backgroundColor: '#0B0B0D',
              borderColor: theme.borderColor,
            }}
          >
            {/* Full-Width Background Image / Video Behind Logo */}
            {isVideoHeroActive ? (
              <>
                {menu.heroVideoUseCover !== false && (
                  <img
                    src={optimizedCoverFallback}
                    alt={restaurantName}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
                <video
                  src={effectiveHeroVideoUrl}
                  poster={
                    menu.heroVideoUseCover !== false ? optimizedCoverFallback : undefined
                  }
                  autoPlay={menu.heroVideoAutoPlayMuted !== false}
                  muted
                  loop={menu.heroVideoLoop !== false}
                  playsInline
                  preload="metadata"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              </>
            ) : (
              <img
                src={optimizedHeroBg}
                alt={restaurantName}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

            {/* Hero Background Overlay (Selective or Default Gradient) */}
            <div
              data-color-part="heroOverlay"
              className={`absolute inset-0 pointer-events-none ${
                heroOverlayColor
                  ? ''
                  : 'bg-gradient-to-t from-black/70 via-black/35 to-black/25'
              }`}
              style={{
                ...(heroOverlayColor ? { backgroundColor: heroOverlayColor } : {}),
                ...getHighlightStyle('heroOverlay'),
              }}
            />

            {/* Restaurant Logo (large circle, white border, shadow) */}
            <div
              className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden border-4 border-white shadow-2xl mb-4 flex items-center justify-center relative z-10"
              style={{
                backgroundColor: menu.logo ? '#FFFFFF' : theme.surfaceElevated,
              }}
            >
              {optimizedLogo ? (
                <img
                  src={optimizedLogo}
                  alt={restaurantName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <UtensilsCrossed
                  className="w-11 h-11"
                  style={{ color: theme.accentBg }}
                />
              )}
            </div>

            {/* Optional Welcome Phrase */}
            {welcomePhrase && (
              <p className="animate-welcome-fade mb-2 text-xs sm:text-sm font-semibold tracking-wide max-w-md text-center text-[#FDE68A] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] relative z-10">
                ⭐ {welcomePhrase} ⭐
              </p>
            )}

            {/* Restaurant Name in big elegant font */}
            <h1
              data-color-part="restaurantName"
              className="text-3xl sm:text-5xl font-extrabold tracking-tight text-balance max-w-2xl drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] relative z-10 px-2"
              style={{
                fontFamily: headingFont,
                color: restaurantNameColor,
                ...getHighlightStyle('restaurantName'),
              }}
            >
              {restaurantName}
            </h1>

            {/* Subtitle below Restaurant Name */}
            {heroSubtitle && (
              <p
                data-color-part="restaurantSubtitle"
                className="mt-1.5 text-sm sm:text-base font-medium drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] max-w-lg relative z-10 px-2"
                style={{
                  color: restaurantSubtitleColor,
                  ...getHighlightStyle('restaurantSubtitle'),
                }}
              >
                {heroSubtitle}
              </p>
            )}

            {/* Optional Customer Color Choice */}
            {allowColorChoice && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 relative z-10">
                <div className="relative" ref={colorDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setColorMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: theme.surfaceBg,
                      borderColor: theme.borderColor,
                      color: theme.textPrimary,
                    }}
                  >
                    <Palette
                      className="w-4 h-4 shrink-0"
                      style={{ color: theme.accentBg }}
                    />
                    <span>{labels.chooseColor}</span>
                  </button>

                  {colorMenuOpen && (
                    <div
                      className={`absolute top-full mt-2 ${
                        isRtl ? 'left-0' : 'right-0'
                      } w-52 rounded-2xl border shadow-2xl p-2 z-40 space-y-1`}
                      style={{
                        backgroundColor: theme.surfaceBg,
                        borderColor: theme.borderColor,
                      }}
                    >
                      {CUSTOMER_THEME_IDS.map((cid) => {
                        const cTheme = MENU_THEMES[cid];
                        const active = selectedTheme === cid;
                        return (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => handleChooseColor(cid)}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                            style={{
                              backgroundColor: active
                                ? `${theme.accentBg}22`
                                : 'transparent',
                              color: theme.textPrimary,
                            }}
                          >
                            <span
                              className="w-5 h-5 rounded-full border border-black/20 shrink-0 flex items-center justify-center"
                              style={{ backgroundColor: cTheme.swatchPrimary }}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: cTheme.swatchSecondary }}
                              />
                            </span>
                            <span className="truncate">
                              {isRtl ? cTheme.labelAr : cTheme.labelEn}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Service Info Strip */}
            {(openStatus !== null ||
              menu.hasDelivery ||
              menu.hasTakeaway ||
              menu.hasDineIn ||
              (menu.minOrder && menu.minOrder > 0) ||
              (menu.deliveryFee && menu.deliveryFee > 0)) && (
              <div
                className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs font-semibold relative z-10"
                style={{
                  color: optimizedHeroBg
                    ? 'rgba(255,255,255,0.88)'
                    : theme.textSecondary,
                }}
              >
                {openStatus !== null && (
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      openStatus ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{openStatus ? labels.openNow : labels.closedNow}</span>
                  </span>
                )}
                {menu.hasDelivery && (
                  <span className="inline-flex items-center gap-1">
                    <Truck
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: theme.accentBg }}
                    />
                    <span>{labels.delivery}</span>
                  </span>
                )}
                {menu.hasTakeaway && (
                  <span className="inline-flex items-center gap-1">
                    <ShoppingBag
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: theme.accentBg }}
                    />
                    <span>{labels.takeaway}</span>
                  </span>
                )}
                {menu.hasDineIn && (
                  <span className="inline-flex items-center gap-1">
                    <Utensils
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: theme.accentBg }}
                    />
                    <span>{labels.dineIn}</span>
                  </span>
                )}
                {menu.minOrder !== undefined && menu.minOrder > 0 && (
                  <span className="tabular-nums">
                    {labels.minOrder}: {menu.minOrder} {labels.currency}
                  </span>
                )}
                {menu.deliveryFee !== undefined && menu.deliveryFee > 0 && (
                  <span className="tabular-nums">
                    {labels.deliveryFee}: {menu.deliveryFee} {labels.currency}
                  </span>
                )}
              </div>
            )}
          </header>
        );

      case 'bestSellers':
        if (bestSellerItems.length === 0) return null;
        return (
          <section key="bestSellers" className="w-full max-w-4xl mx-auto px-4 sm:px-6">
            <div
              className="pb-2.5 border-b mb-4 flex items-center gap-2"
              style={{ borderColor: theme.borderColor }}
            >
              <Star
                className="w-5 h-5 fill-current shrink-0"
                style={{ color: categoryTitleColor }}
              />
              <h2
                className="text-xl sm:text-2xl font-extrabold"
                style={{ fontFamily: headingFont, color: categoryTitleColor }}
              >
                {labels.bestSellersSection}
              </h2>
            </div>

            <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar snap-x">
              {bestSellerItems.map((item) => {
                const name = isRtl
                  ? item.nameAr || item.nameEn
                  : item.nameEn || item.nameAr;
                const imgUrl = normalizeMediaUrl(item.image, 560);
                return (
                  <div
                    key={`bs-${item.id}`}
                    onClick={() => handleDishCardClick(item)}
                    className="w-56 shrink-0 snap-start border overflow-hidden flex flex-col cursor-pointer active:scale-[0.99] transition-transform"
                    style={cardContainerStyle}
                  >
                    <div
                      className="aspect-square w-full overflow-hidden relative"
                      style={{ backgroundColor: theme.surfaceElevated }}
                    >
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <UtensilsCrossed
                            className="w-8 h-8 opacity-40"
                            style={{ color: theme.accentBg }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="p-3.5 space-y-1.5">
                      <h3
                        className="text-sm font-extrabold truncate"
                        style={{ fontFamily: headingFont, color: itemNameColor }}
                      >
                        {name}
                      </h3>
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className="text-sm sm:text-base font-extrabold tabular-nums"
                          style={{ color: itemPriceColor }}
                        >
                          {(() => {
                            const pi = getMinDisplayPrice(item);
                            return pi.hasSizes
                              ? isRtl
                                ? `يبدأ من ${pi.price} ${labels.currency}`
                                : `From ${pi.price} ${labels.currency}`
                              : `${pi.price} ${labels.currency}`;
                          })()}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (getActiveSizes(item).length > 0) {
                              handleDishCardClick(item);
                            } else {
                              addItemToCart(item, 1);
                            }
                          }}
                          aria-label={isRtl ? 'أضف للسلة' : 'Add to cart'}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white shadow-xs cursor-pointer shrink-0 transition-transform active:scale-95"
                          style={{
                            backgroundColor: theme.buttonBg,
                            color: theme.buttonText,
                          }}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );

      case 'offers':
        if (offerItems.length === 0) return null;
        return (
          <section key="offers" className="w-full max-w-4xl mx-auto px-4 sm:px-6">
            <div
              className="pb-2.5 border-b mb-4 flex items-center gap-2"
              style={{ borderColor: theme.borderColor }}
            >
              <Tag className="w-5 h-5 shrink-0" style={{ color: categoryTitleColor }} />
              <h2
                className="text-xl sm:text-2xl font-extrabold"
                style={{ fontFamily: headingFont, color: categoryTitleColor }}
              >
                {labels.offersSection}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {offerItems.map((item) => {
                const name = isRtl
                  ? item.nameAr || item.nameEn
                  : item.nameEn || item.nameAr;
                const desc = ((isRtl ? item.descAr : item.descEn) || '').trim();
                const imgUrl = normalizeMediaUrl(item.image, 600);
                return (
                  <div
                    key={`offer-${item.id}`}
                    onClick={() => handleDishCardClick(item)}
                    className="border overflow-hidden flex items-center gap-3.5 p-3 cursor-pointer active:scale-[0.99] transition-transform"
                    style={cardContainerStyle}
                  >
                    <div
                      className="w-24 h-24 rounded-xl overflow-hidden shrink-0"
                      style={{ backgroundColor: theme.surfaceElevated }}
                    >
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Tag
                            className="w-7 h-7 opacity-50"
                            style={{ color: theme.accentBg }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <span
                        className="text-[11px] font-extrabold uppercase tracking-wide"
                        style={{ color: itemPriceColor }}
                      >
                        {labels.offerBadge}
                      </span>
                      <h3
                        className="text-base font-extrabold truncate"
                        style={{ fontFamily: headingFont, color: itemNameColor }}
                      >
                        {name}
                      </h3>
                      {desc && (
                        <p
                          className="text-xs line-clamp-2"
                          style={{ color: theme.textSecondary }}
                        >
                          {desc}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-baseline gap-2 tabular-nums">
                          <span
                            className="text-base sm:text-lg font-extrabold"
                            style={{ color: itemPriceColor }}
                          >
                            {(() => {
                              const pi = getMinDisplayPrice(item);
                              return pi.hasSizes
                                ? isRtl
                                  ? `يبدأ من ${pi.price} ${labels.currency}`
                                  : `From ${pi.price} ${labels.currency}`
                                : `${pi.price} ${labels.currency}`;
                            })()}
                          </span>
                          {!getMinDisplayPrice(item).hasSizes &&
                            item.oldPrice &&
                            item.oldPrice > item.price && (
                              <span
                                className="text-xs line-through opacity-65"
                                style={{ color: theme.textSecondary }}
                              >
                                {item.oldPrice} {labels.currency}
                              </span>
                            )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (getActiveSizes(item).length > 0) {
                              handleDishCardClick(item);
                            } else {
                              addItemToCart(item, 1);
                            }
                          }}
                          aria-label={isRtl ? 'أضف للسلة' : 'Add to cart'}
                          className="w-8 h-8 rounded-full flex items-center justify-center shadow-xs cursor-pointer shrink-0 transition-transform active:scale-95"
                          style={{
                            backgroundColor: theme.buttonBg,
                            color: theme.buttonText,
                          }}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );

      case 'categories':
        return (
          <div key="categories" className="space-y-6">
            {/* Search Bar & Categories Tabs */}
            <div
              ref={categoriesAnchorRef}
              className="px-4 sm:px-6 py-4 border-y space-y-3"
              style={{
                borderColor: theme.borderColor,
              }}
            >
              <div className="max-w-4xl mx-auto relative">
                <Search
                  className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 ${
                    isRtl ? 'right-3.5' : 'left-3.5'
                  }`}
                  style={{ color: theme.textSecondary }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={labels.searchPlaceholder}
                  className={`w-full h-10 rounded-xl border text-sm focus:outline-none ${
                    isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'
                  }`}
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: theme.borderColor,
                    color: theme.textPrimary,
                  }}
                />
              </div>

              <div className="max-w-4xl mx-auto overflow-x-auto custom-scrollbar">
                <div className="flex items-center gap-2 min-w-max">
                  <button
                    type="button"
                    onClick={() => setActiveCategoryId('all')}
                    className="px-4 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    style={{
                      borderRadius: `${Math.min(14, Math.max(4, theme.cardRadiusPx))}px`,
                      backgroundColor:
                        effectiveCategoryId === 'all'
                          ? theme.tabActiveBg
                          : theme.tabInactiveBg,
                      color:
                        effectiveCategoryId === 'all'
                          ? theme.tabActiveText
                          : theme.tabInactiveText,
                    }}
                  >
                    {labels.all}
                  </button>

                  {menu.categories.map((cat) => {
                    const isActive = effectiveCategoryId === cat.id;
                    const label = isRtl
                      ? cat.nameAr || cat.nameEn
                      : cat.nameEn || cat.nameAr;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveCategoryId(cat.id)}
                        className="px-4 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        style={{
                          borderRadius: `${Math.min(14, Math.max(4, theme.cardRadiusPx))}px`,
                          backgroundColor: isActive
                            ? theme.tabActiveBg
                            : theme.tabInactiveBg,
                          color: isActive
                            ? theme.tabActiveText
                            : theme.tabInactiveText,
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Category Dish Grids */}
            <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 space-y-10">
              {visibleCategories.map((cat, catIdx) => {
                const catName = isRtl
                  ? cat.nameAr || cat.nameEn
                  : cat.nameEn || cat.nameAr;
                return (
                  <section key={cat.id} className="space-y-4">
                    <div
                      className="pb-2.5 border-b"
                      style={{ borderColor: theme.borderColor }}
                    >
                      <h2
                        data-color-part={catIdx === 0 ? 'categoryTitle' : undefined}
                        className="text-xl sm:text-2xl font-extrabold inline-block px-1"
                        style={{
                          fontFamily: headingFont,
                          color: categoryTitleColor,
                          ...(catIdx === 0 ? getHighlightStyle('categoryTitle') : {}),
                        }}
                      >
                        {catName}
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                      {cat.items.map((item, itemIdx) => {
                        const isFirstSampleItem = catIdx === 0 && itemIdx === 0;
                        const name = isRtl
                          ? item.nameAr || item.nameEn
                          : item.nameEn || item.nameAr;
                        const desc = ((isRtl ? item.descAr : item.descEn) || '').trim();
                        const soldOut = item.isAvailable === false;
                        const itemImgUrl = normalizeMediaUrl(item.image, 760);

                        return (
                          <article
                            key={item.id}
                            onClick={() => handleDishCardClick(item)}
                            data-color-part={isFirstSampleItem ? 'itemCardBg' : undefined}
                            className={`border overflow-hidden flex flex-col transition-all cursor-pointer active:scale-[0.99] ${
                              soldOut ? 'opacity-65 grayscale' : ''
                            }`}
                            style={{
                              ...cardContainerStyle,
                              ...(isFirstSampleItem
                                ? getHighlightStyle('itemCardBg')
                                : {}),
                            }}
                          >
                            <div
                              className="relative aspect-square w-full overflow-hidden"
                              style={{ backgroundColor: theme.surfaceElevated }}
                            >
                              {itemImgUrl ? (
                                <img
                                  src={itemImgUrl}
                                  alt={name}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <UtensilsCrossed
                                    className="w-10 h-10 opacity-40"
                                    style={{ color: theme.accentBg }}
                                  />
                                </div>
                              )}

                              {item.isBestSeller && !soldOut && (
                                <div
                                  className={`absolute top-3 ${
                                    isRtl ? 'right-3' : 'left-3'
                                  } inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold shadow-md`}
                                  style={{
                                    backgroundColor: theme.badgeGoldBg,
                                    color: theme.badgeGoldText,
                                  }}
                                >
                                  <Star className="w-3.5 h-3.5 fill-current shrink-0" />
                                  <span>{labels.bestSeller}</span>
                                </div>
                              )}

                              {soldOut && (
                                <div
                                  className={`absolute top-3 ${
                                    isRtl ? 'right-3' : 'left-3'
                                  } px-3 py-1.5 rounded-lg text-xs font-extrabold bg-slate-800 text-white shadow-md`}
                                >
                                  {labels.soldOut}
                                </div>
                              )}
                            </div>

                            <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3">
                              <div>
                                <h3
                                  data-color-part={
                                    isFirstSampleItem ? 'itemName' : undefined
                                  }
                                  className="text-lg sm:text-xl font-extrabold leading-snug inline-block"
                                  style={{
                                    fontFamily: headingFont,
                                    color: itemNameColor,
                                    ...(isFirstSampleItem
                                      ? getHighlightStyle('itemName')
                                      : {}),
                                  }}
                                >
                                  {name}
                                </h3>
                                {desc && (
                                  <p
                                    className="mt-1.5 text-xs sm:text-sm leading-relaxed"
                                    style={{ color: theme.textSecondary }}
                                  >
                                    {desc}
                                  </p>
                                )}
                              </div>

                              <div
                                className="pt-3 border-t flex items-center justify-between gap-2"
                                style={{ borderColor: theme.borderColor }}
                              >
                                <div className="flex items-baseline gap-2 tabular-nums">
                                  <span
                                    data-color-part={
                                      isFirstSampleItem ? 'priceColor' : undefined
                                    }
                                    className="text-xl sm:text-2xl font-extrabold inline-block px-1"
                                    style={{
                                      color: soldOut
                                        ? theme.textSecondary
                                        : itemPriceColor,
                                      ...(isFirstSampleItem
                                        ? getHighlightStyle('priceColor')
                                        : {}),
                                    }}
                                  >
                                    {(() => {
                                      const pi = getMinDisplayPrice(item);
                                      return pi.hasSizes
                                        ? isRtl
                                          ? `يبدأ من ${pi.price} ${labels.currency}`
                                          : `From ${pi.price} ${labels.currency}`
                                        : `${pi.price} ${labels.currency}`;
                                    })()}
                                  </span>
                                  {!getMinDisplayPrice(item).hasSizes &&
                                    item.oldPrice &&
                                    item.oldPrice > item.price && (
                                      <span
                                        className="text-xs line-through opacity-65"
                                        style={{ color: theme.textSecondary }}
                                      >
                                        {item.oldPrice} {labels.currency}
                                      </span>
                                    )}
                                </div>

                                {!soldOut && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex items-center gap-1.5 shrink-0"
                                  >
                                    {getItemCartCount(item.id) > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (getActiveSizes(item).length > 0) {
                                            handleDishCardClick(item);
                                          } else {
                                            addItemToCart(item, 1);
                                          }
                                        }}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold shadow-xs cursor-pointer transition-transform active:scale-95"
                                        style={{
                                          backgroundColor: theme.buttonBg,
                                          color: theme.buttonText,
                                        }}
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span className="tabular-nums">
                                          {getItemCartCount(item.id)}
                                        </span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (getActiveSizes(item).length > 0) {
                                            handleDishCardClick(item);
                                          } else {
                                            addItemToCart(item, 1);
                                          }
                                        }}
                                        aria-label={isRtl ? 'أضف للسلة' : 'Add to cart'}
                                        className="w-9 h-9 rounded-full flex items-center justify-center shadow-xs cursor-pointer transition-transform active:scale-95"
                                        style={{
                                          backgroundColor: theme.buttonBg,
                                          color: theme.buttonText,
                                        }}
                                      >
                                        <Plus className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              {visibleCategories.length === 0 && (
                <div
                  className="rounded-2xl border p-10 text-center space-y-2"
                  style={{
                    borderColor: theme.borderColor,
                    backgroundColor: theme.surfaceBg,
                  }}
                >
                  <UtensilsCrossed
                    className="w-10 h-10 mx-auto opacity-40"
                    style={{ color: theme.textSecondary }}
                  />
                  <p
                    className="text-sm font-extrabold"
                    style={{ color: theme.textPrimary }}
                  >
                    {searchQuery.trim()
                      ? isRtl
                        ? `لا توجد نتائج مطابقة للبحث "${searchQuery.trim()}"`
                        : `No dishes match "${searchQuery.trim()}"`
                      : isRtl
                      ? 'لا توجد أصناف في هذا القسم حالياً'
                      : 'No dishes available in this category yet'}
                  </p>
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="mt-2 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer"
                      style={{
                        backgroundColor: theme.buttonBg,
                        color: theme.buttonText,
                      }}
                    >
                      {isRtl ? 'مسح البحث' : 'Clear search'}
                    </button>
                  )}
                </div>
              )}

              {/* Gallery Photos */}
              {galleryPhotos.length > 0 && (
                <section className="space-y-4 pt-2">
                  <div
                    className="flex items-center justify-between gap-2 pb-2 border-b"
                    style={{ borderColor: theme.borderColor }}
                  >
                    <h2
                      className="text-xl sm:text-2xl font-extrabold"
                      style={{ fontFamily: headingFont, color: theme.accentBg }}
                    >
                      {labels.galleryTitle}
                    </h2>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => scrollGallery('prev')}
                        className="p-2 rounded-lg border cursor-pointer"
                        style={{
                          borderColor: theme.borderColor,
                          backgroundColor: theme.surfaceBg,
                          color: theme.textPrimary,
                        }}
                      >
                        {isRtl ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronLeft className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollGallery('next')}
                        className="p-2 rounded-lg border cursor-pointer"
                        style={{
                          borderColor: theme.borderColor,
                          backgroundColor: theme.surfaceBg,
                          color: theme.textPrimary,
                        }}
                      >
                        {isRtl ? (
                          <ChevronLeft className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div
                    ref={galleryScrollRef}
                    className="flex gap-4 overflow-x-auto snap-x snap-mandatory pb-2 custom-scrollbar"
                  >
                    {galleryPhotos.map((photo) => (
                      <figure
                        key={photo.slot}
                        className="w-64 sm:w-72 shrink-0 snap-start border overflow-hidden"
                        style={cardContainerStyle}
                      >
                        <img
                          src={normalizeMediaUrl(photo.image, 640)}
                          alt={photo.caption || restaurantName}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full aspect-square object-cover"
                        />
                        {photo.caption && (
                          <figcaption
                            className="p-3 text-xs font-semibold"
                            style={{ color: theme.textSecondary }}
                          >
                            {photo.caption}
                          </figcaption>
                        )}
                      </figure>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        );

      case 'branches':
        if (branches.length === 0 && deliveryBranches.length === 0) return null;
        return (
          <section key="branches" className="w-full max-w-4xl mx-auto px-4 sm:px-6 space-y-5">
            <div
              className="pb-2.5 border-b flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: theme.borderColor }}
            >
              <h2
                className="text-xl sm:text-2xl font-extrabold"
                style={{ fontFamily: headingFont, color: theme.accentBg }}
              >
                {(branches.length || deliveryBranches.length) === 1
                  ? labels.ourLocationTitle
                  : labels.ourBranchesTitle}
              </h2>

              {branches.length > 1 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="text-xs font-semibold"
                    style={{ color: theme.textSecondary }}
                  >
                    {labels.selectBranchPrompt}
                  </span>
                  <select
                    value={safeBranchIdx}
                    onChange={(e) => setSelectedBranchIdx(Number(e.target.value))}
                    className="h-9 px-3 rounded-xl border text-xs font-bold cursor-pointer focus:outline-none"
                    style={{
                      backgroundColor: theme.surfaceBg,
                      borderColor: theme.borderColor,
                      color: theme.textPrimary,
                    }}
                  >
                    {branches.map((b, idx) => {
                      const bTitle = isRtl
                        ? b.nameAr || b.nameEn || `${labels.ourBranchesTitle} ${idx + 1}`
                        : b.nameEn || b.nameAr || `Branch ${idx + 1}`;
                      return (
                        <option key={b.id} value={idx}>
                          {bTitle}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>

            {/* Active Branch Featured Card + Embedded Google Map */}
            {activeBranch && (() => {
              const bName = isRtl
                ? activeBranch.nameAr || activeBranch.nameEn
                : activeBranch.nameEn || activeBranch.nameAr;
              const bAddr = isRtl
                ? activeBranch.addressAr || activeBranch.addressEn
                : activeBranch.addressEn || activeBranch.addressAr;
              const embedSrc = extractGoogleMapsEmbedSrc(
                activeBranch.googleMapsEmbedUrl,
                activeBranch.googleMapsUrl,
                bAddr || bName
              );
              const directionsHref = buildGoogleMapsDirectionsHref(
                activeBranch.googleMapsUrl,
                bAddr || bName
              );

              return (
                <div className="border overflow-hidden" style={cardContainerStyle}>
                  {embedSrc && (
                    <div className="w-full h-64 sm:h-72 bg-slate-200 border-b" style={{ borderColor: theme.borderColor }}>
                      <iframe
                        title={bName || 'Google Map'}
                        src={embedSrc}
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                        className="w-full h-full border-0"
                        allowFullScreen
                      />
                    </div>
                  )}

                  <div className="p-5 space-y-3">
                    {bName && (
                      <h3
                        className="text-lg font-extrabold"
                        style={{ fontFamily: headingFont, color: theme.textPrimary }}
                      >
                        {bName}
                      </h3>
                    )}

                    {bAddr && (
                      <div
                        className="flex items-start gap-2 text-sm font-semibold"
                        style={{ color: theme.textSecondary }}
                      >
                        <MapPin
                          className="w-4 h-4 shrink-0 mt-0.5"
                          style={{ color: theme.accentBg }}
                        />
                        <span>{bAddr}</span>
                      </div>
                    )}

                    {activeBranch.workingHours && (
                      <div
                        className="flex items-center gap-2 text-xs font-semibold"
                        style={{ color: theme.textSecondary }}
                      >
                        <Clock
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: theme.accentBg }}
                        />
                        <span>{activeBranch.workingHours}</span>
                      </div>
                    )}

                    <div className="pt-2 flex flex-wrap gap-2">
                      <a
                        href={directionsHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold whitespace-nowrap"
                        style={{
                          backgroundColor: theme.buttonBg,
                          color: theme.buttonText,
                        }}
                      >
                        <Navigation className="w-3.5 h-3.5 shrink-0" />
                        <span>{labels.getDirections}</span>
                      </a>

                      {activeBranch.phone && (
                        <a
                          href={buildTelHref(activeBranch.phone)}
                          dir="ltr"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-bold tabular-nums whitespace-nowrap"
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.surfaceElevated,
                            color: theme.textPrimary,
                          }}
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{activeBranch.phone}</span>
                        </a>
                      )}

                      {activeBranch.whatsapp && (
                        <a
                          href={buildWhatsAppHref(
                            activeBranch.whatsapp,
                            bName || restaurantName,
                            effectiveLang
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{labels.branchWhatsapp}</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* All Branches Quick List when Multiple Branches Exist */}
            {branches.length > 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {branches.map((branch, idx) => {
                  const bName = isRtl
                    ? branch.nameAr || branch.nameEn
                    : branch.nameEn || branch.nameAr;
                  const bAddr = isRtl
                    ? branch.addressAr || branch.addressEn
                    : branch.addressEn || branch.addressAr;
                  const active = idx === safeBranchIdx;
                  const dirUrl = buildGoogleMapsDirectionsHref(
                    branch.googleMapsUrl,
                    bAddr || bName
                  );

                  return (
                    <div
                      key={branch.id}
                      onClick={() => setSelectedBranchIdx(idx)}
                      className="border p-4 space-y-2 cursor-pointer transition-all"
                      style={{
                        ...cardContainerStyle,
                        borderColor: active ? theme.accentBg : theme.borderColor,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4
                          className="text-sm font-extrabold truncate"
                          style={{ fontFamily: headingFont, color: theme.textPrimary }}
                        >
                          {bName || `${labels.ourBranchesTitle} ${idx + 1}`}
                        </h4>
                      </div>
                      {bAddr && (
                        <p
                          className="text-xs line-clamp-2"
                          style={{ color: theme.textSecondary }}
                        >
                          {bAddr}
                        </p>
                      )}
                      <div
                        className="flex flex-wrap gap-2 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={dirUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-bold hover:underline inline-flex items-center gap-1"
                          style={{ color: theme.accentBg }}
                        >
                          <Navigation className="w-3 h-3" />
                          <span>{labels.getDirections}</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Admin-Managed Active Branches with Direct Directions Link */}
            {deliveryBranches.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {deliveryBranches.map((branch) => (
                  <div
                    key={branch.id}
                    className="border p-4 space-y-2"
                    style={cardContainerStyle}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4
                        className="text-sm font-extrabold truncate"
                        style={{ fontFamily: headingFont, color: theme.textPrimary }}
                      >
                        {branch.name}
                      </h4>
                      {branch.googleMapsUrl && (
                        <a
                          href={branch.googleMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-extrabold shrink-0"
                          style={{
                            backgroundColor: theme.buttonBg,
                            color: theme.buttonText,
                          }}
                        >
                          <Navigation className="w-3 h-3 shrink-0" />
                          <span>{isRtl ? 'الاتجاهات' : 'Directions'}</span>
                        </a>
                      )}
                    </div>
                    {branch.address && (
                      <p
                        className="text-xs flex items-start gap-1.5"
                        style={{ color: theme.textSecondary }}
                      >
                        <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: theme.accentBg }} />
                        <span>{branch.address}</span>
                      </p>
                    )}
                    {branch.phone && (
                      <a
                        href={buildTelHref(branch.phone)}
                        dir="ltr"
                        className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums hover:underline"
                        style={{ color: theme.textPrimary }}
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>{branch.phone}</span>
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'footer':
        return (
          <div key="footer" className="space-y-6">
            {/* Contact Us + Social Links Card (WhatsApp FIRST inside Follow Us) */}
            {(effectivePhone ||
              effectiveWaNum ||
              directWhatsappUrl ||
              extraCallNumbers.length > 0 ||
              showIgIcon ||
              showTiktokIcon ||
              showFbIcon) && (
              <section className="w-full max-w-4xl mx-auto px-4 sm:px-6">
                <div className="border p-5 space-y-4" style={cardContainerStyle}>
                  <h2
                    className="text-lg font-extrabold"
                    style={{ fontFamily: headingFont, color: categoryTitleColor }}
                  >
                    {labels.contactTitle}
                  </h2>

                  {(showPhoneIcon || extraCallNumbers.length > 0) && (
                    <div className="flex flex-wrap gap-2.5">
                      {showPhoneIcon && (
                        <a
                          href={telHref}
                          dir="ltr"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold tabular-nums"
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.surfaceElevated,
                            color: theme.textPrimary,
                          }}
                        >
                          <Phone className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span>{effectivePhone}</span>
                        </a>
                      )}

                      {extraCallNumbers.map((num, idx) => (
                        <a
                          key={`${num}-${idx}`}
                          href={buildTelHref(num)}
                          dir="ltr"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold tabular-nums"
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.surfaceElevated,
                            color: theme.textPrimary,
                          }}
                        >
                          <Phone className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span>{num}</span>
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Follow & Contact Us Links — WhatsApp FIRST in the list */}
                  {(showWaIcon || showIgIcon || showTiktokIcon || showFbIcon) && (
                    <div
                      className={`flex flex-wrap items-center gap-2.5 ${
                        showPhoneIcon || extraCallNumbers.length > 0 ? 'pt-3 border-t' : ''
                      }`}
                      style={{ borderColor: theme.borderColor }}
                    >
                      <span
                        className="text-xs font-bold me-1"
                        style={{ color: theme.textSecondary }}
                      >
                        {labels.followUsTitle}:
                      </span>

                      {showWaIcon && (directWhatsappUrl || whatsappOrderHref !== '#') && (
                        <a
                          href={directWhatsappUrl || whatsappOrderHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold transition-transform hover:-translate-y-0.5 shadow-xs"
                        >
                          <MessageCircle className="w-4 h-4 shrink-0" />
                          <span>{labels.whatsappDirect}</span>
                        </a>
                      )}

                      {showIgIcon && (
                        <a
                          href={igHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-transform hover:-translate-y-0.5"
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.surfaceElevated,
                            color: theme.textPrimary,
                          }}
                        >
                          <Instagram className="w-4 h-4 text-pink-500 shrink-0" />
                          <span>Instagram</span>
                        </a>
                      )}

                      {showTiktokIcon && (
                        <a
                          href={tiktokHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-transform hover:-translate-y-0.5"
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.surfaceElevated,
                            color: theme.textPrimary,
                          }}
                        >
                          <TikTokIcon className="w-4 h-4 shrink-0" />
                          <span>TikTok</span>
                        </a>
                      )}

                      {showFbIcon && (
                        <a
                          href={fbHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-transform hover:-translate-y-0.5"
                          style={{
                            borderColor: theme.borderColor,
                            backgroundColor: theme.surfaceElevated,
                            color: theme.textPrimary,
                          }}
                        >
                          <Facebook className="w-4 h-4 text-blue-500 shrink-0" />
                          <span>Facebook</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Optional QR Code at Bottom */}
            {menu.showQrCode === true && bottomQrUrl && (
              <section className="flex flex-col items-center justify-center py-2">
                <div
                  className="border p-4 flex flex-col items-center text-center max-w-[220px]"
                  style={cardContainerStyle}
                >
                  <div className="bg-white p-2 rounded-xl mb-2.5">
                    <img
                      src={bottomQrUrl}
                      alt={`QR ${restaurantName}`}
                      className="w-28 h-28 block"
                    />
                  </div>
                  <p
                    className="text-sm font-extrabold"
                    style={{ color: theme.textPrimary }}
                  >
                    {restaurantName}
                  </p>
                  <p
                    className="mt-1 text-[11px] font-semibold"
                    style={{ color: theme.accentBg }}
                  >
                    {labels.scanToShare}
                  </p>
                </div>
              </section>
            )}

            {/* Bottom Bar (Call Now + Order Now straight to WhatsApp + Main Address at very bottom) */}
            <footer
              data-color-part="bottomBarBg"
              className="px-4 sm:px-6 py-6 border-t space-y-5"
              style={{
                backgroundColor: bottomBarBgColor,
                borderColor: theme.borderColor,
                ...getHighlightStyle('bottomBarBg'),
              }}
            >
              <div className="max-w-xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={telHref}
                  onClick={(e) => {
                    if (!effectivePhone) e.preventDefault();
                  }}
                  className="w-full py-4 px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-base flex items-center justify-center gap-2.5 shadow-md transition-colors whitespace-nowrap"
                >
                  <Phone className="w-5 h-5 shrink-0" />
                  <span>{labels.callNow}</span>
                </a>

                <a
                  href={whatsappOrderHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (!whatsappOrderHref || whatsappOrderHref === '#') {
                      e.preventDefault();
                    }
                  }}
                  className="w-full py-4 px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-base flex items-center justify-center gap-2.5 shadow-md transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-5 h-5 shrink-0" />
                  <span>{labels.orderNow}</span>
                </a>
              </div>

              {/* Restaurant Address Displayed at the Very Bottom of the Menu */}
              {address && (
                <div
                  className="max-w-4xl mx-auto pt-4 border-t flex flex-wrap items-center justify-between gap-3"
                  style={{ borderColor: theme.borderColor }}
                >
                  <a
                    href={buildGoogleMapsHref(address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold hover:underline"
                    style={{ color: theme.textPrimary }}
                  >
                    <MapPin
                      className="w-4 h-4 shrink-0"
                      style={{ color: categoryTitleColor }}
                    />
                    <span>{address}</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer whitespace-nowrap"
                    style={{
                      borderColor: theme.borderColor,
                      backgroundColor: theme.surfaceElevated,
                      color: theme.textPrimary,
                    }}
                  >
                    {copiedAddr ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{labels.addressCopied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{labels.copyAddress}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </footer>
          </div>
        );

      default:
        return null;
    }
  };

  const hasFloatingSocials =
    showWaIcon || showIgIcon || showTiktokIcon || showFbIcon || showPhoneIcon;

  return (
    <div
      ref={rootPreviewRef}
      data-color-part="pageBg"
      dir={isRtl ? 'rtl' : 'ltr'}
      className="min-h-screen flex flex-col transition-colors duration-200 relative"
      style={{
        fontFamily: bodyFont,
        backgroundColor: pageBgColor,
        color: theme.textPrimary,
        backgroundImage: optimizedMenuBg
          ? `linear-gradient(to bottom, ${
              theme.isDark ? 'rgba(10,10,14,0.82)' : 'rgba(255,255,255,0.86)'
            }, ${
              theme.isDark ? 'rgba(10,10,14,0.92)' : 'rgba(255,255,255,0.94)'
            }), url("${optimizedMenuBg}")`
          : undefined,
        backgroundSize: optimizedMenuBg ? 'cover' : undefined,
        backgroundAttachment: optimizedMenuBg ? 'fixed' : undefined,
        backgroundPosition: optimizedMenuBg ? 'center' : undefined,
        ...getHighlightStyle('pageBg'),
      }}
    >
      {/* Language Switch Icon Pinned at Very Top Left of the Page */}
      {showLangToggle && (
        <div
          dir="ltr"
          className="absolute top-3 left-3 z-30 no-print inline-flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-md border border-white/25 p-1 shadow-xl"
        >
          <Globe className="w-3.5 h-3.5 text-white/90 ms-1.5 shrink-0" />
          <button
            type="button"
            onClick={() => onChangeLang('ar')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer font-ar whitespace-nowrap ${
              effectiveLang === 'ar'
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-white/90 hover:text-white'
            }`}
          >
            عربي
          </button>
          <button
            type="button"
            onClick={() => onChangeLang('en')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer font-en whitespace-nowrap ${
              effectiveLang === 'en'
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-white/90 hover:text-white'
            }`}
          >
            EN
          </button>
        </div>
      )}

      {/* PWA Install Button Pinned at Very Top Right of the Page */}
      <div className="absolute top-3 right-3 z-30 no-print">
        {pwaInstalled ? (
          <button
            type="button"
            disabled
            data-color-part="installBtnBg"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full font-extrabold text-[11px] sm:text-xs shadow-xl opacity-90 cursor-not-allowed whitespace-nowrap"
            style={{
              backgroundColor: installBtnBgColor,
              color: installBtnTextColor,
              ...getHighlightStyle('installBtnBg'),
            }}
          >
            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span
              data-color-part="installBtnText"
              style={getHighlightStyle('installBtnText')}
            >
              تم التثبيت - افتح من الشاشة الرئيسية
            </span>
          </button>
        ) : (
          <button
            type="button"
            data-color-part="installBtnBg"
            onClick={() => void handleInstallHeroClick()}
            title="ثبته وافتحه في ثانية بعد كده"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full font-extrabold text-[11px] sm:text-xs shadow-xl transition-transform active:scale-95 cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: installBtnBgColor,
              color: installBtnTextColor,
              ...getHighlightStyle('installBtnBg'),
            }}
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span
              data-color-part="installBtnText"
              style={getHighlightStyle('installBtnText')}
            >
              تثبيت المنيو كتطبيق
            </span>
          </button>
        )}
      </div>

      {/* Sections Rendered Dynamically in Admin Layout Order */}
      <div
        className={
          theme.layoutOrder[0] === 'hero'
            ? theme.sectionPaddingClass.replace(/^py-\S+/, '')
            : theme.sectionPaddingClass
        }
      >
        {theme.layoutOrder.map((secId) => renderSection(secId))}
      </div>

      {/* Floating Social & Contact Action Buttons */}
      {hasFloatingSocials && (
        <div
          className={`fixed ${cartSummary.count > 0 ? 'bottom-20' : 'bottom-4'} ${
            isRtl ? 'left-3.5' : 'right-3.5'
          } z-30 flex flex-col gap-2 no-print transition-all`}
        >
          {showWaIcon && directWhatsappUrl && (
            <a
              href={directWhatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp"
              className="w-10 h-10 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105"
            >
              <MessageCircle className="w-5 h-5" />
            </a>
          )}
          {showIgIcon && (
            <a
              href={igHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              className="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-500 via-pink-600 to-purple-600 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105"
            >
              <Instagram className="w-5 h-5" />
            </a>
          )}
          {showTiktokIcon && (
            <a
              href={tiktokHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="TikTok"
              className="w-10 h-10 rounded-full bg-slate-900 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105"
            >
              <TikTokIcon className="w-5 h-5" />
            </a>
          )}
          {showFbIcon && (
            <a
              href={fbHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Facebook"
              className="w-10 h-10 rounded-full bg-[#1877F2] text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105"
            >
              <Facebook className="w-5 h-5" />
            </a>
          )}
          {showPhoneIcon && (
            <a
              href={telHref}
              aria-label={labels.callNow}
              className="w-10 h-10 rounded-full bg-slate-800 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105"
            >
              <Phone className="w-4 h-4" />
            </a>
          )}
        </div>
      )}

      {/* Sticky Bottom Cart Bar */}
      {cartSummary.count > 0 && (
        <div
          className={`sticky bottom-3 z-40 px-4 mt-4 no-print ${
            cartDrawerOpen ? 'hidden' : 'block'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setSubmittedOrderInfo(null);
              setCheckoutError(null);
              setCartDrawerOpen(true);
            }}
            className="w-full max-w-xl mx-auto rounded-2xl px-4 py-3.5 shadow-2xl flex items-center justify-between gap-3 cursor-pointer transition-transform active:scale-[0.99]"
            style={{
              backgroundColor: theme.buttonBg,
              color: theme.buttonText,
            }}
          >
            <div className="flex items-center gap-2.5">
              <span className="px-2.5 py-1 rounded-xl bg-black/20 text-xs font-extrabold tabular-nums">
                {cartSummary.count}
              </span>
              <span className="text-sm font-extrabold">
                {isRtl ? 'عرض السلة وإتمام الطلب' : 'View Cart & Checkout'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-sm font-extrabold tabular-nums">
              <span>
                {cartSummary.subtotal} {labels.currency}
              </span>
              <ShoppingBag className="w-4 h-4 shrink-0" />
            </div>
          </button>
        </div>
      )}

      {/* Item Details Popup */}
      {popupItem && (() => {
        const pName = isRtl
          ? popupItem.nameAr || popupItem.nameEn
          : popupItem.nameEn || popupItem.nameAr;
        const pDesc = ((isRtl ? popupItem.descAr : popupItem.descEn) || '').trim();
        const pImg = normalizeMediaUrl(popupItem.image, 900);
        const pSoldOut = popupItem.isAvailable === false;
        const activeSizes = getActiveSizes(popupItem);
        const hasActiveSizes = activeSizes.length > 0;
        const selectedSize = hasActiveSizes
          ? activeSizes.find((s) => s.id === popupSizeId) || null
          : null;
        const effectiveUnitPrice = selectedSize
          ? Number(selectedSize.price) || 0
          : hasActiveSizes
          ? Math.min(...activeSizes.map((s) => Number(s.price) || 0))
          : Number(popupItem.price) || 0;
        const lineTotal = Math.round(effectiveUnitPrice * popupQty * 100) / 100;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
            onClick={() => setPopupItem(null)}
          >
            <div
              role="dialog"
              aria-label={pName}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white text-slate-900 overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative h-56 sm:h-64 w-full bg-slate-100 shrink-0">
                {pImg ? (
                  <img
                    src={pImg}
                    alt={pName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <UtensilsCrossed className="w-12 h-12 text-slate-300" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setPopupItem(null)}
                  aria-label="إغلاق"
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      {pName}
                    </h2>
                    {pDesc && (
                      <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {pDesc}
                      </p>
                    )}
                  </div>
                  <span className="text-lg font-extrabold text-emerald-700 tabular-nums shrink-0">
                    {hasActiveSizes && !selectedSize
                      ? isRtl
                        ? `يبدأ من ${effectiveUnitPrice} ${labels.currency}`
                        : `From ${effectiveUnitPrice} ${labels.currency}`
                      : `${effectiveUnitPrice} ${labels.currency}`}
                  </span>
                </div>

                {!pSoldOut && (
                  <>
                    {hasActiveSizes && (
                      <div className="space-y-2">
                        <p className="text-xs font-extrabold text-slate-800">
                          {isRtl ? 'اختر الحجم *' : 'Choose Size *'}
                        </p>
                        <div className="grid grid-cols-1 gap-2">
                          {activeSizes.map((sz) => {
                            const isSelected = selectedSize?.id === sz.id;
                            return (
                              <button
                                key={sz.id}
                                type="button"
                                onClick={() => {
                                  setPopupSizeId(sz.id);
                                  setPopupSizeError(null);
                                }}
                                className={`w-full px-3.5 py-2.5 rounded-xl border-2 flex items-center justify-between text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'border-slate-900 bg-slate-900 text-white'
                                    : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-400'
                                }`}
                              >
                                <span className="flex items-center gap-2">
                                  <span
                                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                                      isSelected
                                        ? 'border-white bg-white'
                                        : 'border-slate-400 bg-transparent'
                                    }`}
                                  >
                                    {isSelected && (
                                      <span className="w-2 h-2 rounded-full bg-slate-900" />
                                    )}
                                  </span>
                                  <span>{sz.name}</span>
                                </span>
                                <span className="tabular-nums">
                                  {sz.price} {labels.currency}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        {popupSizeError && (
                          <p className="text-[11px] font-bold text-red-600">
                            {popupSizeError}
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        {isRtl
                          ? 'ملاحظات على الصنف (اختياري)'
                          : 'Item Notes (optional)'}
                      </label>
                      <input
                        type="text"
                        value={popupNotes}
                        onChange={(e) => setPopupNotes(e.target.value)}
                        placeholder={
                          isRtl
                            ? 'مثال: بدون بصل، صوص زيادة...'
                            : 'e.g. No onions, extra sauce...'
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
                        <button
                          type="button"
                          onClick={() => setPopupQty((q) => Math.max(1, q - 1))}
                          className="w-9 h-9 rounded-lg bg-white hover:bg-slate-100 text-slate-900 flex items-center justify-center cursor-pointer shadow-xs"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-8 text-center text-sm font-extrabold tabular-nums">
                          {popupQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPopupQty((q) => Math.min(99, q + 1))}
                          className="w-9 h-9 rounded-lg bg-white hover:bg-slate-100 text-slate-900 flex items-center justify-center cursor-pointer shadow-xs"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={hasActiveSizes && !selectedSize}
                        onClick={() => {
                          if (hasActiveSizes && !selectedSize) {
                            setPopupSizeError(
                              isRtl ? 'من فضلك اختر الحجم أولاً' : 'Please select a size first'
                            );
                            return;
                          }
                          addItemToCart(popupItem, popupQty, popupNotes, selectedSize);
                          setPopupItem(null);
                        }}
                        className="flex-1 h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4 shrink-0" />
                        <span>
                          {isRtl ? 'أضف للسلة' : 'Add to Cart'} • {lineTotal}{' '}
                          {labels.currency}
                        </span>
                      </button>
                    </div>
                  </>
                )}

                {pSoldOut && (
                  <div className="rounded-xl bg-slate-100 text-slate-600 text-center py-3 text-xs font-extrabold">
                    {labels.soldOut}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Cart & WhatsApp Checkout Drawer */}
      {cartDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
          onClick={() => setCartDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-label={isRtl ? 'سلة الطلبات' : 'Order Cart'}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white text-slate-900 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-emerald-600" />
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                  {submittedOrderInfo
                    ? isRtl
                      ? 'تم إرسال طلبك على واتساب'
                      : 'Order Sent via WhatsApp'
                    : isRtl
                    ? 'سلة الطلبات وإتمام الطلب'
                    : 'Your Order Cart'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submittedOrderInfo ? (
              <div className="p-6 text-center space-y-5 overflow-y-auto">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-xl font-extrabold text-slate-900">
                    {isRtl ? 'تم إرسال طلبك على واتساب' : 'Order Sent on WhatsApp'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600">
                    {isRtl
                      ? 'تم حفظ طلبك بنجاح! اضغط على الزر بالأسفل لو لم يفتح الواتساب تلقائياً.'
                      : 'Your order is saved! Tap below to continue on WhatsApp.'}
                  </p>
                  <p
                    dir="ltr"
                    className="inline-block px-3 py-1 rounded-lg bg-slate-100 text-xs font-mono font-bold text-slate-700"
                  >
                    #{submittedOrderInfo.orderId.slice(0, 12)}
                  </p>
                  <div className="max-w-xs mx-auto rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs text-start">
                    <div className="flex items-center justify-between text-slate-600 font-bold">
                      <span>{isRtl ? 'مجموع الأصناف' : 'Items Subtotal'}</span>
                      <span className="tabular-nums">
                        {formatOrderAmount(submittedOrderInfo.subtotal)} {labels.currency}
                      </span>
                    </div>
                    {submittedOrderInfo.discountAmount > 0 && (
                      <div className="flex items-center justify-between text-emerald-700 font-extrabold">
                        <span>
                          {isRtl
                            ? `خصم${submittedOrderInfo.discountCode ? ` (كود: ${submittedOrderInfo.discountCode})` : ''}`
                            : `Discount${submittedOrderInfo.discountCode ? ` (${submittedOrderInfo.discountCode})` : ''}`}
                        </span>
                        <span className="tabular-nums">
                          -{formatOrderAmount(submittedOrderInfo.discountAmount)} {labels.currency}
                        </span>
                      </div>
                    )}
                    {submittedOrderInfo.orderType === 'delivery' && (
                      <div className="flex items-center justify-between text-slate-600 font-bold">
                        <span>{labels.deliveryFee}</span>
                        <span className="tabular-nums">
                          {formatOrderAmount(submittedOrderInfo.deliveryFee)} {labels.currency}
                        </span>
                      </div>
                    )}
                    <div className="pt-1 border-t border-slate-200 flex items-center justify-between text-sm font-extrabold text-slate-900">
                      <span>{isRtl ? 'الإجمالي الكلي' : 'Total'}</span>
                      <span className="tabular-nums text-emerald-700">
                        {formatOrderAmount(submittedOrderInfo.total)} {labels.currency}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  {submittedOrderInfo.whatsappUrl &&
                    submittedOrderInfo.whatsappUrl !== '#' && (
                      <a
                        href={submittedOrderInfo.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md"
                      >
                        <MessageCircle className="w-5 h-5 shrink-0" />
                        <span>
                          {isRtl ? 'متابعة على واتساب' : 'Continue on WhatsApp'}
                        </span>
                      </a>
                    )}
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedOrderInfo(null);
                      setCartDrawerOpen(false);
                    }}
                    className="w-full min-h-[44px] px-5 py-2.5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-extrabold cursor-pointer"
                  >
                    {isRtl ? 'طلب جديد' : 'Start New Order'}
                  </button>
                </div>
              </div>
            ) : cart.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm font-bold text-slate-600">
                  {isRtl ? 'السلة فاضية حالياً' : 'Your cart is empty'}
                </p>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const cleanName = customerName.trim();
                  const effectiveWaVal = whatsappSameAsPrimary
                    ? customerPhone
                    : whatsappNumber;
                  const cleanAddress = customerAddress.trim();

                  if (!cleanName) {
                    setCheckoutError(
                      isRtl ? 'من فضلك اكتب اسمك' : 'Please enter your name'
                    );
                    return;
                  }

                  const nextPhoneErrors: {
                    customerPhone?: string;
                    secondaryPhone?: string;
                    whatsappNumber?: string;
                    landline?: string;
                  } = {};

                  const primaryCheck = validateEgyptianMobile(customerPhone, {
                    required: true,
                    labelAr: 'رقم الموبايل الأساسي',
                  });
                  if (!primaryCheck.ok) nextPhoneErrors.customerPhone = primaryCheck.error;

                  const secondaryCheck = validateEgyptianMobile(secondaryPhone, {
                    required: false,
                    labelAr: 'رقم الهاتف الإضافي',
                  });
                  if (!secondaryCheck.ok) nextPhoneErrors.secondaryPhone = secondaryCheck.error;

                  const waCheck = validateEgyptianMobile(effectiveWaVal, {
                    required: false,
                    labelAr: 'رقم الواتساب',
                  });
                  if (!waCheck.ok) nextPhoneErrors.whatsappNumber = waCheck.error;

                  const landlineCheck = validateEgyptianLandline(landline);
                  if (!landlineCheck.ok) nextPhoneErrors.landline = landlineCheck.error;

                  if (
                    nextPhoneErrors.customerPhone ||
                    nextPhoneErrors.secondaryPhone ||
                    nextPhoneErrors.whatsappNumber ||
                    nextPhoneErrors.landline
                  ) {
                    setPhoneErrors(nextPhoneErrors);
                    setCheckoutError(
                      nextPhoneErrors.customerPhone ||
                        nextPhoneErrors.secondaryPhone ||
                        nextPhoneErrors.whatsappNumber ||
                        nextPhoneErrors.landline ||
                        null
                    );
                    return;
                  }
                  setPhoneErrors({});

                  if (orderType === 'delivery') {
                    if (!selectedBranchId || !selectedBranch) {
                      setCheckoutError(
                        isRtl
                          ? 'من فضلك اختر الفرع أولاً'
                          : 'Please select a branch first'
                      );
                      return;
                    }
                    if (!selectedZoneId || !selectedZone) {
                      setCheckoutError(
                        isRtl
                          ? 'من فضلك اختر منطقة التوصيل'
                          : 'Please select a delivery zone'
                      );
                      return;
                    }
                    if (!cleanAddress) {
                      setCheckoutError(
                        isRtl
                          ? 'من فضلك اكتب العنوان بالتفصيل للتوصيل'
                          : 'Please enter your delivery address'
                      );
                      return;
                    }
                  }

                  setCheckoutError(null);
                  setSubmittingOrder(true);
                  try {
                    const waDigits = formatWhatsAppNumber(effectiveWaNum);
                    const previewCustomerMapUrl =
                      customerLatitude !== null && customerLongitude !== null
                        ? `https://www.google.com/maps?q=${customerLatitude},${customerLongitude}`
                        : '';

                    const branchTitle = selectedBranch?.name || '';
                    const zoneTitle = selectedZone?.name || '';
                    const draftMsg = buildOrderWhatsAppMessage({
                      orderId: null,
                      restaurantName,
                      customerName: cleanName,
                      customerPhone: primaryCheck.ok ? primaryCheck.value : customerPhone,
                      secondaryPhone:
                        secondaryCheck.ok && secondaryCheck.value
                          ? secondaryCheck.value
                          : '',
                      whatsappNumber:
                        waCheck.ok && waCheck.value ? waCheck.value : '',
                      landline:
                        landlineCheck.ok && landlineCheck.value
                          ? landlineCheck.value
                          : '',
                      orderType,
                      branchName: branchTitle,
                      deliveryZoneName: zoneTitle,
                      customerAddress: cleanAddress,
                      customerMapsUrl: previewCustomerMapUrl,
                      paymentMethod,
                      items: cart.map((it) => ({
                        nameAr: it.nameAr,
                        nameEn: it.nameEn,
                        sizeName: it.sizeName,
                        quantity: it.quantity,
                        notes: it.notes,
                      })),
                      subtotal: cartSummary.subtotal,
                      discountCode: appliedDiscount?.code || null,
                      discountAmount: cartSummary.discountAmount,
                      deliveryFee: cartSummary.deliveryFee,
                      orderNotes: orderNotes.trim(),
                      lang: isRtl ? 'ar' : 'en',
                    });
                    const draftWaUrl = waDigits
                      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
                          draftMsg
                        )}`
                      : '#';

                    const savedRes = await apiSubmitOrder({
                      menuId: menu.id || shortCode,
                      shortCode: menu.shortCode || shortCode,
                      restaurantName,
                      branchId: selectedBranchId || undefined,
                      deliveryZoneId:
                        orderType === 'delivery' ? selectedZoneId : undefined,
                      discountCode: appliedDiscount?.code || undefined,
                      customerName: cleanName,
                      customerPhone: primaryCheck.ok ? primaryCheck.value : customerPhone,
                      secondaryPhone:
                        secondaryCheck.ok && secondaryCheck.value
                          ? secondaryCheck.value
                          : undefined,
                      whatsappNumber:
                        waCheck.ok && waCheck.value ? waCheck.value : undefined,
                      landline:
                        landlineCheck.ok && landlineCheck.value
                          ? landlineCheck.value
                          : undefined,
                      customerAddress: orderType === 'delivery' ? cleanAddress : '',
                      customerLatitude: customerLatitude,
                      customerLongitude: customerLongitude,
                      orderType,
                      paymentMethod,
                      notes: orderNotes.trim(),
                      whatsappUrl: draftWaUrl,
                      items: cart.map((it) => ({
                        itemId: it.itemId,
                        sizeId: it.sizeId || undefined,
                        quantity: it.quantity,
                        notes: it.notes,
                      })),
                    });

                    if (!savedRes.ok) {
                      const errText =
                        savedRes.error ||
                        (isRtl
                          ? 'تعذر حفظ الطلب، يرجى مراجعة البيانات والمحاولة مرة أخرى'
                          : 'Failed to submit order, please review your selection');
                      if (
                        appliedDiscount &&
                        savedRes.error &&
                        (savedRes.error.includes('كود') ||
                          savedRes.error.includes('الخصم'))
                      ) {
                        lastValidatedDiscountSigRef.current = '';
                        setAppliedDiscount(null);
                        setDiscountError(savedRes.error);
                      }
                      setCheckoutError(errText);
                      return;
                    }

                    const finalOrderId =
                      savedRes.order?.id || `ORD-${Date.now().toString(36).toUpperCase()}`;
                    const authoritativeTotals = computeOrderTotals({
                      subtotal: savedRes.order?.subtotal ?? cartSummary.subtotal,
                      discountAmount:
                        savedRes.order?.discountAmount ?? cartSummary.discountAmount,
                      deliveryFee:
                        savedRes.order?.deliveryFee ?? cartSummary.deliveryFee,
                      orderType,
                    });
                    const authoritativeDiscountCode =
                      savedRes.order?.discountCode ?? appliedDiscount?.code ?? null;
                    const authoritativeBranch =
                      savedRes.order?.branchName || branchTitle;
                    const authoritativeZone =
                      savedRes.order?.deliveryZoneName || zoneTitle;
                    const authoritativeCustomerMapUrl =
                      savedRes.order?.customerMapsUrl || previewCustomerMapUrl;
                    const authoritativeItems =
                      Array.isArray(savedRes.order?.items) && savedRes.order.items.length > 0
                        ? savedRes.order.items
                        : cart.map((it) => ({
                            nameAr: it.nameAr,
                            nameEn: it.nameEn,
                            sizeName: it.sizeName,
                            quantity: it.quantity,
                            notes: it.notes,
                          }));

                    const finalWaMsg = buildOrderWhatsAppMessage({
                      orderId: finalOrderId,
                      restaurantName,
                      customerName: cleanName,
                      customerPhone: primaryCheck.ok ? primaryCheck.value : customerPhone,
                      secondaryPhone:
                        secondaryCheck.ok && secondaryCheck.value
                          ? secondaryCheck.value
                          : '',
                      whatsappNumber:
                        waCheck.ok && waCheck.value ? waCheck.value : '',
                      landline:
                        landlineCheck.ok && landlineCheck.value
                          ? landlineCheck.value
                          : '',
                      orderType,
                      branchName: authoritativeBranch,
                      deliveryZoneName: authoritativeZone,
                      customerAddress: cleanAddress,
                      customerMapsUrl: authoritativeCustomerMapUrl,
                      paymentMethod,
                      items: authoritativeItems,
                      subtotal: authoritativeTotals.subtotal,
                      discountCode: authoritativeDiscountCode,
                      discountAmount: authoritativeTotals.discountAmount,
                      deliveryFee: authoritativeTotals.deliveryFee,
                      total: authoritativeTotals.total,
                      orderNotes: orderNotes.trim(),
                      lang: isRtl ? 'ar' : 'en',
                    });
                    const finalWaUrl = waDigits
                      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
                          finalWaMsg
                        )}`
                      : '#';

                    lastValidatedDiscountSigRef.current = '';
                    setAppliedDiscount(null);
                    setDiscountCodeInput('');
                    setDiscountError(null);
                    setDiscountNotice(null);

                    setCart([]);
                    try {
                      localStorage.removeItem(cartStorageKey);
                    } catch {
                      // Ignore
                    }
                    setSubmittedOrderInfo({
                      orderId: finalOrderId,
                      whatsappUrl: finalWaUrl,
                      orderType,
                      subtotal: authoritativeTotals.subtotal,
                      discountCode: authoritativeDiscountCode,
                      discountAmount: authoritativeTotals.discountAmount,
                      deliveryFee: authoritativeTotals.deliveryFee,
                      total: authoritativeTotals.total,
                    });

                    if (finalWaUrl && finalWaUrl !== '#') {
                      const anchor = document.createElement('a');
                      anchor.href = finalWaUrl;
                      anchor.target = '_blank';
                      anchor.rel = 'noopener noreferrer';
                      document.body.appendChild(anchor);
                      anchor.click();
                      document.body.removeChild(anchor);
                    }
                  } finally {
                    setSubmittingOrder(false);
                  }
                }}
                className="flex-1 overflow-y-auto p-5 space-y-4"
              >
                {/* Cart Items List */}
                <div className="space-y-2.5">
                  {cart.map((c) => {
                    const cName = isRtl ? c.nameAr || c.nameEn : c.nameEn || c.nameAr;
                    return (
                      <div
                        key={c.cartKey}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                            {cName}
                            {c.sizeName ? ` - ${c.sizeName}` : ''}
                          </p>
                          {c.notes && (
                            <p className="text-[11px] text-amber-700 font-semibold truncate">
                              {c.notes}
                            </p>
                          )}
                          <p className="text-[11px] font-semibold text-slate-500 tabular-nums mt-0.5">
                            {isRtl ? 'سعر الوحدة:' : 'Unit:'} {c.price} {labels.currency} × {c.quantity}
                          </p>
                          <p className="text-xs font-extrabold text-emerald-700 tabular-nums">
                            {c.price * c.quantity} {labels.currency}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateCartItemQty(c.cartKey, -1)}
                            className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
                          >
                            {c.quantity <= 1 ? (
                              <Trash2 className="w-3.5 h-3.5 text-red-500" />
                            ) : (
                              <Minus className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <span className="w-6 text-center text-xs font-extrabold tabular-nums">
                            {c.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartItemQty(c.cartKey, 1)}
                            className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Delivery vs Pickup */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderType('delivery')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      orderType === 'delivery'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <Truck className="w-4 h-4" />
                    <span>{isRtl ? 'توصيل (دليفري)' : 'Delivery'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderType('pickup')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      orderType === 'pickup'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>{isRtl ? 'استلام من المطعم' : 'Pickup'}</span>
                  </button>
                </div>

                {/* Customer Details */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isRtl ? 'اكتب اسمك *' : 'Your Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder={isRtl ? 'اكتب اسمك' : 'Enter your name'}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isRtl ? 'رقم الموبايل الأساسي *' : 'Primary Mobile Number *'}
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      dir="ltr"
                      required
                      value={customerPhone}
                      onChange={(e) => {
                        const sanitized = sanitizeEgyptianMobileInput(e.target.value);
                        setCustomerPhone(sanitized);
                        if (whatsappSameAsPrimary) {
                          setWhatsappNumber(sanitized);
                          setPhoneErrors((prev) => ({
                            ...prev,
                            customerPhone: undefined,
                            whatsappNumber: undefined,
                          }));
                        } else {
                          setPhoneErrors((prev) => ({
                            ...prev,
                            customerPhone: undefined,
                          }));
                        }
                        if (checkoutError) setCheckoutError(null);
                      }}
                      onBlur={() => {
                        if (customerPhone) {
                          const res = validateEgyptianMobile(customerPhone, {
                            required: true,
                            labelAr: 'رقم الموبايل الأساسي',
                          });
                          setPhoneErrors((prev) => ({
                            ...prev,
                            customerPhone: res.ok ? undefined : res.error,
                          }));
                        }
                      }}
                      placeholder="01012345678"
                      className={`w-full h-10 px-3 rounded-xl border bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:bg-white ${
                        phoneErrors.customerPhone
                          ? 'border-red-400 focus:ring-red-500'
                          : 'border-slate-300 focus:ring-slate-900'
                      }`}
                    />
                    {phoneErrors.customerPhone && (
                      <p className="mt-1 text-[11px] font-bold text-red-600">
                        {phoneErrors.customerPhone}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {isRtl ? 'رقم هاتف إضافي (اختياري)' : 'Extra Mobile (optional)'}
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        dir="ltr"
                        value={secondaryPhone}
                        onChange={(e) => {
                          const sanitized = sanitizeEgyptianMobileInput(e.target.value);
                          setSecondaryPhone(sanitized);
                          setPhoneErrors((prev) => ({ ...prev, secondaryPhone: undefined }));
                          if (checkoutError) setCheckoutError(null);
                        }}
                        onBlur={() => {
                          const res = validateEgyptianMobile(secondaryPhone, {
                            required: false,
                            labelAr: 'رقم الهاتف الإضافي',
                          });
                          setPhoneErrors((prev) => ({
                            ...prev,
                            secondaryPhone: res.ok ? undefined : res.error,
                          }));
                        }}
                        placeholder="01112345678"
                        className={`w-full h-10 px-3 rounded-xl border bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:bg-white ${
                          phoneErrors.secondaryPhone
                            ? 'border-red-400 focus:ring-red-500'
                            : 'border-slate-300 focus:ring-slate-900'
                        }`}
                      />
                      {phoneErrors.secondaryPhone && (
                        <p className="mt-1 text-[11px] font-bold text-red-600">
                          {phoneErrors.secondaryPhone}
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-bold text-slate-700">
                          {isRtl ? 'رقم الواتساب (اختياري)' : 'WhatsApp (optional)'}
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={whatsappSameAsPrimary}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setWhatsappSameAsPrimary(checked);
                              if (checked) {
                                setWhatsappNumber(customerPhone);
                                setPhoneErrors((prev) => ({
                                  ...prev,
                                  whatsappNumber: undefined,
                                }));
                              }
                            }}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600"
                          />
                          <span>{isRtl ? 'نفس رقم الموبايل' : 'Same as mobile'}</span>
                        </label>
                      </div>
                      <input
                        type="tel"
                        inputMode="numeric"
                        dir="ltr"
                        value={whatsappSameAsPrimary ? customerPhone : whatsappNumber}
                        onChange={(e) => {
                          const sanitized = sanitizeEgyptianMobileInput(e.target.value);
                          if (whatsappSameAsPrimary) setWhatsappSameAsPrimary(false);
                          setWhatsappNumber(sanitized);
                          setPhoneErrors((prev) => ({ ...prev, whatsappNumber: undefined }));
                          if (checkoutError) setCheckoutError(null);
                        }}
                        onBlur={() => {
                          const val = whatsappSameAsPrimary ? customerPhone : whatsappNumber;
                          const res = validateEgyptianMobile(val, {
                            required: false,
                            labelAr: 'رقم الواتساب',
                          });
                          setPhoneErrors((prev) => ({
                            ...prev,
                            whatsappNumber: res.ok ? undefined : res.error,
                          }));
                        }}
                        placeholder="01212345678"
                        className={`w-full h-10 px-3 rounded-xl border bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:bg-white ${
                          phoneErrors.whatsappNumber
                            ? 'border-red-400 focus:ring-red-500'
                            : 'border-slate-300 focus:ring-slate-900'
                        }`}
                      />
                      {phoneErrors.whatsappNumber && (
                        <p className="mt-1 text-[11px] font-bold text-red-600">
                          {phoneErrors.whatsappNumber}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isRtl ? 'رقم التليفون الأرضي (اختياري)' : 'Landline Phone (optional)'}
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      dir="ltr"
                      value={landline}
                      onChange={(e) => {
                        setLandline(sanitizeEgyptianLandlineInput(e.target.value));
                        setPhoneErrors((prev) => ({ ...prev, landline: undefined }));
                        if (checkoutError) setCheckoutError(null);
                      }}
                      onBlur={() => {
                        const res = validateEgyptianLandline(landline);
                        setPhoneErrors((prev) => ({
                          ...prev,
                          landline: res.ok ? undefined : res.error,
                        }));
                      }}
                      placeholder="0223456789"
                      className={`w-full h-10 px-3 rounded-xl border bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:bg-white ${
                        phoneErrors.landline
                          ? 'border-red-400 focus:ring-red-500'
                          : 'border-slate-300 focus:ring-slate-900'
                      }`}
                    />
                    {phoneErrors.landline && (
                      <p className="mt-1 text-[11px] font-bold text-red-600">
                        {phoneErrors.landline}
                      </p>
                    )}
                  </div>

                  {orderType === 'delivery' && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-700" />
                          <span>
                            {isRtl
                              ? 'الفرع ومنطقة التوصيل *'
                              : 'Branch & Delivery Zone *'}
                          </span>
                        </span>

                        {deliveryBranches.length > 0 && (
                          <button
                            type="button"
                            disabled={geoLoading}
                            onClick={handleCaptureCustomerLocation}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
                          >
                            <LocateFixed
                              className={`w-3.5 h-3.5 ${
                                geoLoading ? 'animate-spin' : ''
                              }`}
                            />
                            <span>
                              {geoLoading
                                ? isRtl
                                  ? 'جاري التحديد...'
                                  : 'Locating...'
                                : isRtl
                                ? 'حدد أقرب فرع ليا'
                                : 'Find nearest branch'}
                            </span>
                          </button>
                        )}
                      </div>

                      {deliveryOptionsLoading ? (
                        <p className="text-xs font-semibold text-slate-500">
                          {isRtl
                            ? 'جاري تحميل الفروع ومناطق التوصيل...'
                            : 'Loading branches & delivery zones...'}
                        </p>
                      ) : deliveryBranches.length === 0 ||
                        deliveryZones.length === 0 ? (
                        <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
                          {isRtl
                            ? 'لا توجد فروع أو مناطق توصيل مفعلة حالياً للتوصيل. يمكنك اختيار «استلام من المطعم» أو التواصل مع المطعم.'
                            : 'No active branches or delivery zones are configured right now. You can switch to Pickup.'}
                        </p>
                      ) : (
                        <>
                          {nearestDistanceKm !== null && selectedBranch && (
                            <p className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                              {isRtl
                                ? `تم اختيار أقرب فرع لك: ${selectedBranch.name} (على بُعد ${nearestDistanceKm.toFixed(1)} كم تقريباً)`
                                : `Nearest branch selected: ${selectedBranch.name} (~${nearestDistanceKm.toFixed(1)} km away)`}
                            </p>
                          )}

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {isRtl ? 'اختر الفرع *' : 'Select Branch *'}
                            </label>
                            <div className="flex items-center gap-2">
                              <select
                                value={selectedBranchId}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  setSelectedBranchId(nextId);
                                  setSelectedZoneId('');
                                  setNearestDistanceKm(null);
                                  setCheckoutError(null);
                                }}
                                className="flex-1 h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                              >
                                <option value="">
                                  {isRtl
                                    ? '-- اختر الفرع أولاً --'
                                    : '-- Select a branch first --'}
                                </option>
                                {deliveryBranches.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name}
                                    {b.address ? ` — ${b.address}` : ''}
                                  </option>
                                ))}
                              </select>
                              {selectedBranch?.googleMapsUrl && (
                                <a
                                  href={selectedBranch.googleMapsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-10 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                                >
                                  <Navigation className="w-3.5 h-3.5" />
                                  <span>{isRtl ? 'الاتجاهات' : 'Directions'}</span>
                                </a>
                              )}
                            </div>
                          </div>

                          {selectedBranchId && (
                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                {isRtl
                                  ? 'اختر منطقة التوصيل *'
                                  : 'Select Delivery Zone *'}
                              </label>
                              {branchActiveZones.length === 0 ? (
                                <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                                  {isRtl
                                    ? 'لا توجد مناطق توصيل مفعلة لهذا الفرع حالياً، يرجى اختيار فرع آخر.'
                                    : 'No active delivery zones for this branch; please select another branch.'}
                                </p>
                              ) : (
                                <select
                                  value={selectedZoneId}
                                  onChange={(e) => {
                                    setSelectedZoneId(e.target.value);
                                    setCheckoutError(null);
                                  }}
                                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                                >
                                  <option value="">
                                    {isRtl
                                      ? '-- اختر منطقة التوصيل --'
                                      : '-- Select delivery zone --'}
                                  </option>
                                  {branchActiveZones.map((z) => (
                                    <option key={z.id} value={z.id}>
                                      {z.name} — {z.deliveryFee}{' '}
                                      {labels.currency} (
                                      {isRtl
                                        ? `${z.estimatedMinutes} دقيقة`
                                        : `${z.estimatedMinutes} min`}
                                      )
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          )}

                          {selectedZone && (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2">
                              <span>
                                {isRtl ? 'رسوم التوصيل:' : 'Delivery fee:'}{' '}
                                <strong className="text-emerald-700">
                                  {selectedZone.deliveryFee} {labels.currency}
                                </strong>
                              </span>
                              <span>
                                {isRtl ? 'الوقت المتوقع:' : 'ETA:'}{' '}
                                <strong>
                                  {selectedZone.estimatedMinutes}{' '}
                                  {isRtl ? 'دقيقة' : 'min'}
                                </strong>
                              </span>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {orderType === 'pickup' && deliveryBranches.length > 0 && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {isRtl
                          ? 'فرع الاستلام (اختياري)'
                          : 'Pickup Branch (optional)'}
                      </label>
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedBranchId}
                          onChange={(e) => {
                            setSelectedBranchId(e.target.value);
                            setSelectedZoneId('');
                          }}
                          className="flex-1 h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                        >
                          <option value="">
                            {isRtl ? '-- أي فرع --' : '-- Any branch --'}
                          </option>
                          {deliveryBranches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        {selectedBranch?.googleMapsUrl && (
                          <a
                            href={selectedBranch.googleMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-10 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'الاتجاهات' : 'Directions'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {orderType === 'delivery' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          {isRtl ? 'العنوان بالتفصيل *' : 'Delivery Address *'}
                        </label>
                        <button
                          type="button"
                          disabled={geoLoading}
                          onClick={handleCaptureCustomerLocation}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-[11px] font-extrabold cursor-pointer"
                        >
                          <LocateFixed
                            className={`w-3.5 h-3.5 text-emerald-600 ${
                              geoLoading ? 'animate-spin' : ''
                            }`}
                          />
                          <span>
                            {geoLoading
                              ? isRtl
                                ? 'جاري التحديد...'
                                : 'Locating...'
                              : isRtl
                              ? 'حدد موقعي'
                              : 'Detect my location'}
                          </span>
                        </button>
                      </div>

                      {customerLatitude !== null && customerLongitude !== null && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-extrabold text-emerald-800">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{isRtl ? 'تم تحديد موقعك' : 'Your location is captured'}</span>
                          </span>
                          <div className="flex items-center gap-2">
                            <a
                              href={`https://www.google.com/maps?q=${customerLatitude},${customerLongitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>{isRtl ? 'عرض على الخريطة' : 'View on map'}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setCustomerLatitude(null);
                                setCustomerLongitude(null);
                              }}
                              title={isRtl ? 'إلغاء الموقع' : 'Clear location'}
                              className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {geoStatusMsg && customerLatitude === null && (
                        <p className="text-[11px] font-semibold text-slate-500">
                          {geoStatusMsg}
                        </p>
                      )}

                      <input
                        type="text"
                        required
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        placeholder={
                          isRtl
                            ? 'الشارع، رقم العمارة، الدور، الشقة...'
                            : 'Street, building, floor, apartment...'
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      {isRtl ? 'طريقة الدفع' : 'Payment Method'}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'cash', ar: 'كاش', en: 'Cash' },
                          { id: 'vodafone_cash', ar: 'فودافون كاش', en: 'Vodafone' },
                          { id: 'instapay', ar: 'إنستاباي', en: 'InstaPay' },
                        ] as const
                      ).map((pm) => (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => setPaymentMethod(pm.id)}
                          className={`py-2 px-2 rounded-xl border text-[11px] font-extrabold cursor-pointer transition-colors ${
                            paymentMethod === pm.id
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          {isRtl ? pm.ar : pm.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isRtl ? 'ملاحظات عامة (اختياري)' : 'Order Notes (optional)'}
                    </label>
                    <textarea
                      rows={2}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={
                        isRtl
                          ? 'أي تعليمات إضافية للمطعم أو الدليفري...'
                          : 'Any extra instructions...'
                      }
                      className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white resize-none"
                    />
                  </div>
                </div>

                {/* Discount Code Input */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                  <label className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                    <Tag className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{isRtl ? 'كود الخصم (اختياري)' : 'Discount Code (optional)'}</span>
                  </label>

                  {appliedDiscount ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span dir="ltr" className="font-mono">
                            {appliedDiscount.code}
                          </span>
                        </p>
                        <p className="text-[11px] font-bold text-emerald-700 mt-0.5 tabular-nums">
                          {isRtl
                            ? `تم خصم ${cartSummary.discountAmount} ${labels.currency} من قيمة الأصناف`
                            : `Saved ${cartSummary.discountAmount} ${labels.currency} on items`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveDiscountCode}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-xs font-extrabold text-emerald-800 cursor-pointer shrink-0"
                      >
                        {isRtl ? 'إلغاء' : 'Remove'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={discountCodeInput}
                        onChange={(e) => {
                          setDiscountCodeInput(normalizeDiscountCode(e.target.value));
                          if (discountError) setDiscountError(null);
                          if (discountNotice) setDiscountNotice(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleApplyDiscountCode();
                          }
                        }}
                        placeholder={isRtl ? 'مثال: SAVE20' : 'e.g. SAVE20'}
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={() => void handleApplyDiscountCode()}
                        disabled={validatingDiscount || !discountCodeInput.trim()}
                        className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer shrink-0"
                      >
                        {validatingDiscount
                          ? isRtl
                            ? 'جاري التحقق...'
                            : 'Checking...'
                          : isRtl
                          ? 'تطبيق'
                          : 'Apply'}
                      </button>
                    </div>
                  )}

                  {discountError && (
                    <p className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                      {discountError}
                    </p>
                  )}

                  {discountNotice && !discountError && (
                    <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {discountNotice}
                    </p>
                  )}
                </div>

                {/* Totals */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600 font-bold">
                    <span>{isRtl ? 'مجموع الأصناف' : 'Items Subtotal'}</span>
                    <span className="tabular-nums">
                      {formatOrderAmount(cartSummary.subtotal)} {labels.currency}
                    </span>
                  </div>
                  {appliedDiscount && cartSummary.discountAmount > 0 && (
                    <div className="flex items-center justify-between text-emerald-700 font-extrabold">
                      <span>
                        {isRtl
                          ? `خصم (كود: ${appliedDiscount.code})`
                          : `Discount (${appliedDiscount.code})`}
                      </span>
                      <span className="tabular-nums">
                        -{formatOrderAmount(cartSummary.discountAmount)} {labels.currency}
                      </span>
                    </div>
                  )}
                  {orderType === 'delivery' && (
                    <div className="flex items-center justify-between text-slate-600 font-bold">
                      <span>{labels.deliveryFee}</span>
                      <span className="tabular-nums">
                        {selectedZone
                          ? `${formatOrderAmount(cartSummary.deliveryFee)} ${labels.currency}`
                          : isRtl
                          ? 'يُحدد باختيار المنطقة'
                          : 'Select zone'}
                      </span>
                    </div>
                  )}
                  <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between text-sm font-extrabold text-slate-900">
                    <span>{isRtl ? 'الإجمالي الكلي' : 'Final Total'}</span>
                    <span className="tabular-nums text-emerald-700">
                      {formatOrderAmount(cartSummary.total)} {labels.currency}
                    </span>
                  </div>
                </div>

                {checkoutError && (
                  <p className="text-xs font-extrabold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submittingOrder}
                  className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-md cursor-pointer"
                >
                  <MessageCircle className="w-5 h-5 shrink-0" />
                  <span>
                    {submittingOrder
                      ? isRtl
                        ? 'جاري تسجيل الطلب...'
                        : 'Submitting order...'
                      : isRtl
                      ? 'اطلب عبر واتساب'
                      : 'Order via WhatsApp'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* iPhone Safari Install Tutorial Modal */}
      {showIosInstallModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4 no-print"
          onClick={() => setShowIosInstallModal(false)}
        >
          <div
            role="dialog"
            aria-label="تثبيت المنيو على الآيفون"
            className="w-full max-w-md rounded-3xl bg-white text-slate-900 p-5 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-slate-900" />
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                  تثبيت {restaurantName} على الآيفون
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowIosInstallModal(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 text-center space-y-2.5">
              <div className="max-w-[240px] mx-auto rounded-xl bg-white border border-slate-200 px-4 py-2 flex items-center justify-between shadow-xs">
                <span className="text-slate-300 text-sm">‹</span>
                <span className="text-slate-300 text-sm">›</span>
                <div className="w-9 h-9 rounded-xl bg-amber-100 border-2 border-amber-500 flex items-center justify-center text-slate-900">
                  <svg
                    viewBox="0 0 24 24"
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 3v12" />
                    <path d="m8 7 4-4 4 4" />
                    <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
                  </svg>
                </div>
                <span className="text-slate-300 text-sm">□</span>
              </div>
              <p dir="rtl" className="text-xs font-extrabold text-slate-800">
                دوس على زر المشاركة &gt; Add to Home Screen &gt; Add
              </p>
            </div>

            <ol className="space-y-2 text-xs sm:text-sm font-bold text-slate-700">
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                  1
                </span>
                <span>دوس على زر المشاركة (Share) في أسفل Safari</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                  2
                </span>
                <span>اختار Add to Home Screen</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                  3
                </span>
                <span>اضغط Add عشان يظهر المنيو على الشاشة الرئيسية</span>
              </li>
            </ol>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  markInstalledManually();
                  setShowIosInstallModal(false);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>تم التثبيت</span>
              </button>
              <button
                type="button"
                onClick={() => setShowIosInstallModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Browser Install Guide Modal (when native prompt is unavailable on desktop/in-app browser) */}
      {showDesktopInstallModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={() => setShowDesktopInstallModal(false)}
        >
          <div
            role="dialog"
            aria-label="تثبيت المنيو كتطبيق"
            className="w-full max-w-md rounded-3xl bg-white text-slate-900 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                تثبيت منيو {restaurantName} كتطبيق
              </h2>
              <button
                type="button"
                onClick={() => setShowDesktopInstallModal(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              لتثبيت المنيو على جهازك، اضغط على أيقونة التثبيت في شريط العنوان أو من قائمة المتصفح (⋮) واختر «تثبيت التطبيق / Add to Home Screen».
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  markInstalledManually();
                  setShowDesktopInstallModal(false);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>تم التثبيت</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDesktopInstallModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
