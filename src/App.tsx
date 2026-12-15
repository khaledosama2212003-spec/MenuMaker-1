import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import {
  GoogleReviewSlot,
  Language,
  MenuData,
  MenuStatus,
  MenuTemplate,
  RestaurantTypeId,
  TemplateColors,
  TemplateSettings,
  ThemeId,
  TrashedMenuItem,
} from './types/menu';
import { DEFAULT_MENU } from './data/defaultMenu';
import { getCopy } from './utils/i18n';
import { getPresetByType } from './utils/restaurantPresets';
import {
  apiFetchAllTemplateSettings,
  apiFetchFreshMenuByShortCode,
  apiFetchMenus,
  apiGetAdminStatus,
  apiLogoutAdmin,
  apiPermanentDeleteMenu,
  apiRestoreMenu,
  apiSaveMenu,
  apiSaveTemplateSettings,
  apiTrashMenus,
  apiUpdateAdminPassword,
  apiUpdateMenuStatus,
  getAdminSessionToken,
} from './utils/apiClient';
import { deleteImageFromCloudinaryAndDb } from './utils/cloudinary';
import {
  loadHeroVideoUrl,
  resolveRestaurantVideoKey,
} from './utils/heroVideoStorage';
import {
  ColorPalettePreset,
  buildDefaultTemplateSettings,
  loadAllTemplateSettingsFromStorage,
  resolveTemplateSettingsForTemplate,
  saveTemplateSettingsToStorage,
} from './utils/themeLibrary';
import {
  buildLocalTestMenuLink,
  buildShortMenuLink,
  checkMenuLinkHealth,
  clearDraftAutosave,
  extractShortCodeFromLocation,
  isShortCodeDeleted,
  loadClientMenus,
  loadDraftAutosave,
  loadMenuFromRegistry,
  loadTrashMenus,
  markCodesDeleted,
  purgeLiveMenuData,
  repairMenuLink,
  saveClientMenus,
  saveDraftAutosave,
  saveMenuToRegistry,
  saveTrashMenus,
  slugifyClientCode,
  unmarkCodeDeleted,
} from './utils/shortLink';
import { ControlPanel } from './components/ControlPanel';
import { MenuPreview } from './components/MenuPreview';
import { QrModal } from './components/QrModal';
import { DesignImagesModal } from './components/DesignImagesModal';
import { CustomerMenuView } from './components/CustomerMenuView';
import { OwnerAuthGate } from './components/OwnerAuthGate';
import { ClientDashboard } from './components/ClientDashboard';
import { TemplateCustomizerModal } from './components/TemplateCustomizerModal';

const LANG_STORAGE_KEY = 'menu_maker_lang_v1';

function getInitialLang(): Language {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'ar';
}

export default function App() {
  const [lang, setLang] = useState<Language>(getInitialLang);
  const [customerShortCode, setCustomerShortCode] = useState<string | null>(
    extractShortCodeFromLocation
  );

  const [ownerUnlocked, setOwnerUnlocked] = useState<boolean>(() =>
    Boolean(getAdminSessionToken())
  );
  const [checkingOwnerSession, setCheckingOwnerSession] = useState<boolean>(
    () => !extractShortCodeFromLocation() && !getAdminSessionToken()
  );
  const [clients, setClients] = useState<MenuData[]>(() => loadClientMenus(DEFAULT_MENU));
  const [trashedMenus, setTrashedMenus] = useState<TrashedMenuItem[]>(() =>
    loadTrashMenus()
  );
  const [deleteSuccessMsg, setDeleteSuccessMsg] = useState<string | null>(null);
  const [activeClientId, setActiveClientId] = useState<string | null>(null);

  // Separate draftMenu from published clients (only updated on Confirm Edits)
  const [draftMenu, setDraftMenu] = useState<MenuData | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [justSavedSuccess, setJustSavedSuccess] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showLeaveWarning, setShowLeaveWarning] = useState(false);

  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor');
  const [qrTargetMenu, setQrTargetMenu] = useState<MenuData | null>(null);
  const [designModalOpen, setDesignModalOpen] = useState(false);
  const [designCustomizerOpen, setDesignCustomizerOpen] = useState(false);

  const [templateSettingsMap, setTemplateSettingsMap] = useState<
    Record<string, TemplateSettings>
  >(() => loadAllTemplateSettingsFromStorage());
  const [remoteCustomerMenu, setRemoteCustomerMenu] = useState<MenuData | null>(null);
  const [customerFetchState, setCustomerFetchState] = useState<
    'idle' | 'loading' | 'loaded' | 'not_found' | 'network_error'
  >('idle');

  const copy = getCopy(lang);

  // Listen to hash changes so #/m/abc123 works seamlessly
  useEffect(() => {
    const handleHashChange = () => {
      setCustomerShortCode(extractShortCodeFromLocation());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Sync HTML lang/dir attributes and persist language choice
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang]);

  // Keep Khaled logged in across reloads via signed HttpOnly session cookie
  useEffect(() => {
    if (customerShortCode) {
      setCheckingOwnerSession(false);
      return;
    }
    let active = true;
    apiGetAdminStatus()
      .then((status) => {
        if (!active) return;
        if (status.authenticated) {
          setOwnerUnlocked(true);
        }
      })
      .catch(() => {
        // Ignore; gate will check status
      })
      .finally(() => {
        if (active) setCheckingOwnerSession(false);
      });
    return () => {
      active = false;
    };
  }, [customerShortCode]);

  // ALWAYS re-fetch menuStatus & menu fresh from database (no browser/SW cache)
  useEffect(() => {
    if (!customerShortCode) {
      setRemoteCustomerMenu(null);
      setCustomerFetchState('idle');
      return;
    }
    let active = true;

    const fetchFreshStatus = (showLoader: boolean) => {
      if (showLoader) setCustomerFetchState('loading');
      apiFetchFreshMenuByShortCode(customerShortCode).then((result) => {
        if (!active) return;
        if (result.outcome === 'ok') {
          setRemoteCustomerMenu(result.menu);
          setCustomerFetchState('loaded');
          saveMenuToRegistry(customerShortCode, result.menu);
        } else if (result.outcome === 'not_found') {
          setRemoteCustomerMenu(null);
          setCustomerFetchState('not_found');
        } else {
          setCustomerFetchState('network_error');
        }
      });
    };

    fetchFreshStatus(true);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchFreshStatus(false);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      active = false;
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [customerShortCode]);

  // Hydrate clients, trashed menus, and independent template settings from Postgres/API
  useEffect(() => {
    if (customerShortCode || !ownerUnlocked) return;
    let active = true;
    Promise.all([apiFetchMenus(), apiFetchAllTemplateSettings()]).then(
      ([menusRes, settingsRes]) => {
        if (!active) return;
        if (menusRes && menusRes.menus.length > 0) {
          setClients((prev) => {
            const byId = new Map<string, MenuData>();
            for (const item of prev) {
              byId.set(item.id || item.shortCode || '', item);
            }
            for (const remote of menusRes.menus) {
              const key = remote.id || remote.shortCode || '';
              if (key) byId.set(key, remote);
              if (remote.shortCode) saveMenuToRegistry(remote.shortCode, remote);
            }
            return Array.from(byId.values());
          });
        }
        if (menusRes && menusRes.trashed.length > 0) {
          setTrashedMenus((prev) => {
            const byId = new Map<string, TrashedMenuItem>();
            for (const t of prev) {
              byId.set(t.menu.id || t.menu.shortCode || '', t);
            }
            for (const remoteT of menusRes.trashed) {
              const key = remoteT.menu.id || remoteT.menu.shortCode || '';
              if (key) byId.set(key, remoteT);
            }
            return Array.from(byId.values());
          });
        }
        if (settingsRes && Object.keys(settingsRes).length > 0) {
          setTemplateSettingsMap((prev) => {
            const merged = { ...prev, ...settingsRes };
            Object.entries(merged).forEach(([tid, ts]) => {
              saveTemplateSettingsToStorage(tid, ts);
            });
            return merged;
          });
        }
      }
    );
    return () => {
      active = false;
    };
  }, [customerShortCode, ownerUnlocked]);

  // Persist published client menus & trash lists
  useEffect(() => {
    if (customerShortCode) return;
    saveClientMenus(clients);
  }, [clients, customerShortCode]);

  useEffect(() => {
    if (customerShortCode) return;
    saveTrashMenus(trashedMenus);
  }, [trashedMenus, customerShortCode]);

  // Auto-save work-in-progress draft every 10 seconds
  useEffect(() => {
    if (!activeClientId || !draftMenu || !hasUnsavedChanges) return;
    const timer = window.setInterval(() => {
      saveDraftAutosave(activeClientId, draftMenu);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [activeClientId, draftMenu, hasUnsavedChanges]);

  // Warn owner if closing tab with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges && activeClientId) {
        e.preventDefault();
        e.returnValue = copy.unsavedModalTitle;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges, activeClientId, copy.unsavedModalTitle]);

  // Hydrate per-restaurant hero video URLs from IndexedDB on mount
  useEffect(() => {
    if (customerShortCode) return;
    let active = true;
    const videoClients = clients.filter(
      (c) => c.heroBgType === 'video' && !c.heroVideoUrl
    );
    if (videoClients.length === 0) return;

    Promise.all(
      videoClients.map(async (c) => ({
        key: c.id || c.shortCode || '',
        url: await loadHeroVideoUrl(resolveRestaurantVideoKey(c)),
      }))
    ).then((results) => {
      if (!active) return;
      const map = new Map<string, string>();
      results.forEach((r) => {
        if (r.key && r.url) map.set(r.key, r.url);
      });
      if (map.size === 0) return;
      setClients((prev) =>
        prev.map((c) => {
          const k = c.id || c.shortCode || '';
          const url = map.get(k);
          return url && !c.heroVideoUrl ? { ...c, heroVideoUrl: url } : c;
        })
      );
    });

    return () => {
      active = false;
    };
  }, [customerShortCode, clients.length]);

  const openClientInEditor = useCallback(
    (clientKey: string, listOverride?: MenuData[]) => {
      const sourceList = listOverride || clients;
      const found = sourceList.find((c) => (c.id || c.shortCode) === clientKey);
      if (!found) return;
      const autosaved = loadDraftAutosave(clientKey);
      const nextDraft = autosaved || found;
      setActiveClientId(clientKey);
      setDraftMenu(nextDraft);
      setHasUnsavedChanges(!!autosaved);
      setValidationError(null);
      setJustSavedSuccess(false);

      if (nextDraft.heroBgType === 'video' && !nextDraft.heroVideoUrl) {
        const videoKey = resolveRestaurantVideoKey(nextDraft);
        void loadHeroVideoUrl(videoKey).then((blobUrl) => {
          if (!blobUrl) return;
          setDraftMenu((prev) =>
            prev && (prev.id || prev.shortCode) === (nextDraft.id || nextDraft.shortCode) && !prev.heroVideoUrl
              ? { ...prev, heroVideoUrl: blobUrl }
              : prev
          );
        });
      }
    },
    [clients]
  );

  // Confirm Edits: validates Main Phone + WhatsApp, saves to localStorage & registry, refreshes live link
  const handleConfirmEdits = useCallback((): MenuData | null => {
    if (!draftMenu || !activeClientId) return null;

    if (!draftMenu.phone.trim()) {
      setValidationError(copy.mainPhoneRequiredError);
      return null;
    }
    if (!(draftMenu.whatsappPhone || '').trim()) {
      setValidationError(copy.whatsappRequiredError);
      return null;
    }

    setValidationError(null);
    const existingOtherCodes = clients
      .filter((c) => (c.id || c.shortCode) !== activeClientId)
      .map((c) => c.shortCode || '');

    const langMode = draftMenu.menuLanguageMode || 'both';
    const seedName =
      draftMenu.restaurantNameEn.trim() ||
      (langMode === 'ar' ? 'menu' : draftMenu.restaurantNameAr.trim() || 'menu');

    let finalCode = (draftMenu.shortCode || '').trim();
    if (!finalCode || isShortCodeDeleted(finalCode)) {
      finalCode = slugifyClientCode(seedName, existingOtherCodes);
    }

    const publishedRecord: MenuData = {
      ...draftMenu,
      shortCode: finalCode,
      keepOriginalLogo: draftMenu.keepOriginalLogo !== false,
      allowCustomerColorChoice: draftMenu.allowCustomerColorChoice === true,
      showQrCode: draftMenu.showQrCode === true,
      menuLanguageMode: langMode,
    };

    unmarkCodeDeleted(finalCode);
    setClients((prev) =>
      prev.map((c) =>
        (c.id || c.shortCode) === activeClientId ? publishedRecord : c
      )
    );
    saveMenuToRegistry(finalCode, publishedRecord);
    void apiSaveMenu(publishedRecord);
    if (publishedRecord.templateId && publishedRecord.templateSettings) {
      saveTemplateSettingsToStorage(
        publishedRecord.templateId,
        publishedRecord.templateSettings
      );
      void apiSaveTemplateSettings(
        publishedRecord.templateId,
        publishedRecord.templateSettings
      );
    }
    clearDraftAutosave(activeClientId);
    setDraftMenu(publishedRecord);
    setHasUnsavedChanges(false);
    setJustSavedSuccess(true);
    window.setTimeout(() => setJustSavedSuccess(false), 3200);
    return publishedRecord;
  }, [
    draftMenu,
    activeClientId,
    clients,
    copy.mainPhoneRequiredError,
    copy.whatsappRequiredError,
  ]);

  // FEATURE 4: Verify & Repair link for currently edited menu
  const handleVerifyAndRepairDraftLink = useCallback((): {
    shortUrl: string;
    testUrl: string;
    repaired: boolean;
  } => {
    const target = draftMenu || clients[0] || DEFAULT_MENU;
    const result = repairMenuLink(target, clients);
    if (result.wasRepaired && draftMenu) {
      setDraftMenu(result.repairedMenu);
      setClients((prev) =>
        prev.map((c) =>
          (c.id || c.shortCode) === activeClientId
            ? { ...c, shortCode: result.repairedMenu.shortCode }
            : c
        )
      );
    }
    return {
      shortUrl: result.shortUrl,
      testUrl: result.testUrl,
      repaired: result.wasRepaired,
    };
  }, [draftMenu, clients, activeClientId]);

  // FEATURE 4: Repair a client menu link directly from Dashboard
  const handleRepairClientLink = useCallback(
    (clientKey: string) => {
      const target = clients.find((c) => (c.id || c.shortCode) === clientKey);
      if (!target) {
        return {
          shortUrl: buildShortMenuLink('menu'),
          testUrl: buildLocalTestMenuLink('menu'),
          repaired: false,
        };
      }
      const result = repairMenuLink(target, clients);
      if (result.wasRepaired) {
        setClients((prev) =>
          prev.map((c) =>
            (c.id || c.shortCode) === clientKey ? result.repairedMenu : c
          )
        );
      }
      return {
        shortUrl: result.shortUrl,
        testUrl: result.testUrl,
        repaired: result.wasRepaired,
      };
    },
    [clients]
  );

  // FEATURE 1: Delete Menu(s) completely from active links/QR/photos & move backup to 7-day Trash
  const handleDeleteClients = useCallback(
    (clientKeys: string[]) => {
      if (clientKeys.length === 0) return;
      const toDelete = clients.filter((c) =>
        clientKeys.includes(c.id || c.shortCode || '')
      );
      if (toDelete.length === 0) return;

      const deletedCodes: string[] = [];
      const newTrashEntries: TrashedMenuItem[] = toDelete.map((m) => {
        if (m.shortCode) deletedCodes.push(m.shortCode);
        purgeLiveMenuData(m);
        return { menu: m, deletedAt: Date.now() };
      });

      markCodesDeleted(deletedCodes);
      void apiTrashMenus(clientKeys);
      setClients((prev) =>
        prev.filter((c) => !clientKeys.includes(c.id || c.shortCode || ''))
      );
      setTrashedMenus((prev) => [...newTrashEntries, ...prev]);

      if (activeClientId && clientKeys.includes(activeClientId)) {
        setActiveClientId(null);
        setDraftMenu(null);
        setHasUnsavedChanges(false);
      }

      setDeleteSuccessMsg(copy.menuDeletedSuccess);
      window.setTimeout(() => setDeleteSuccessMsg(null), 3200);
    },
    [clients, activeClientId, copy.menuDeletedSuccess]
  );

  const handleRestoreFromTrash = useCallback(
    (clientKey: string) => {
      const found = trashedMenus.find(
        (t) => (t.menu.id || t.menu.shortCode || '') === clientKey
      );
      if (!found) return;
      const restored = found.menu;
      const existingCodes = clients.map((c) => c.shortCode || '');
      let restoredCode = restored.shortCode || '';
      if (!restoredCode || existingCodes.includes(restoredCode)) {
        restoredCode = slugifyClientCode(
          restored.restaurantNameEn || 'menu',
          existingCodes
        );
      }
      const nextMenu: MenuData = { ...restored, shortCode: restoredCode };
      unmarkCodeDeleted(restoredCode);
      saveMenuToRegistry(restoredCode, nextMenu);
      void apiRestoreMenu(clientKey);

      setClients((prev) => [nextMenu, ...prev]);
      setTrashedMenus((prev) =>
        prev.filter((t) => (t.menu.id || t.menu.shortCode || '') !== clientKey)
      );
    },
    [trashedMenus, clients]
  );

  const handlePermanentDelete = useCallback(
    (clientKey: string) => {
      const target = trashedMenus.find(
        (t) => (t.menu.id || t.menu.shortCode || '') === clientKey
      );
      if (target) {
        const publicIds: string[] = [];
        if (target.menu.logoPublicId) publicIds.push(target.menu.logoPublicId);
        if (target.menu.brandBgImagePublicId) publicIds.push(target.menu.brandBgImagePublicId);
        if (target.menu.menuBgImagePublicId) publicIds.push(target.menu.menuBgImagePublicId);
        target.menu.categories.forEach((cat) =>
          cat.items.forEach((it) => {
            if (it.imagePublicId) publicIds.push(it.imagePublicId);
          })
        );
        (target.menu.galleryPhotos || []).forEach((g) => {
          if (g.publicId) publicIds.push(g.publicId);
        });
        publicIds.forEach((pid) => {
          void deleteImageFromCloudinaryAndDb(pid);
        });
      }
      void apiPermanentDeleteMenu(clientKey);
      setTrashedMenus((prev) =>
        prev.filter((t) => (t.menu.id || t.menu.shortCode || '') !== clientKey)
      );
    },
    [trashedMenus]
  );

  const handleSaveTemplateSettings = useCallback(
    async (templateId: string, settings: TemplateSettings) => {
      const normalized: TemplateSettings = {
        ...settings,
        template_id: templateId,
        updated_at: new Date().toISOString(),
      };
      setTemplateSettingsMap((prev) => ({
        ...prev,
        [templateId]: normalized,
      }));
      saveTemplateSettingsToStorage(templateId, normalized);
      await apiSaveTemplateSettings(templateId, normalized);
    },
    []
  );

  const handleApplyPaletteToClient = useCallback(
    async (clientKey: string, palette: ColorPalettePreset) => {
      let updatedMenu: MenuData | null = null;
      const standardThemes: ThemeId[] = [
        'black-gold',
        'red-black',
        'green-white',
        'blue-white',
        'brown-beige',
        'pink-white',
      ];
      const matchedTheme = standardThemes.includes(palette.id as ThemeId)
        ? (palette.id as ThemeId)
        : undefined;

      setClients((prev) =>
        prev.map((c) => {
          if ((c.id || c.shortCode) !== clientKey) return c;
          const baseSettings =
            c.templateSettings ||
            buildDefaultTemplateSettings(c.templateId || c.id || 'custom', c.theme);
          const nextSettings: TemplateSettings = {
            ...baseSettings,
            colors: {
              primary: palette.primary,
              secondary: palette.secondary,
              background: palette.background,
              text: palette.text,
              button: palette.button,
              paletteId: palette.id,
            },
            backgrounds: {
              ...baseSettings.backgrounds,
              menuBackgroundColor: palette.background,
            },
            updated_at: new Date().toISOString(),
          };
          updatedMenu = {
            ...c,
            theme: matchedTheme || c.theme,
            menuBgColor: palette.background,
            templateSettings: nextSettings,
          };
          return updatedMenu;
        })
      );

      if (updatedMenu) {
        const menuObj = updatedMenu as MenuData;
        if (menuObj.shortCode) saveMenuToRegistry(menuObj.shortCode, menuObj);
        await apiSaveMenu(menuObj);
      }
    },
    []
  );

  const handleApplyCustomColorsToClient = useCallback(
    async (clientKey: string, nextColors: TemplateColors) => {
      let updatedMenu: MenuData | null = null;

      setClients((prev) =>
        prev.map((c) => {
          if ((c.id || c.shortCode) !== clientKey) return c;
          const baseSettings =
            c.templateSettings ||
            buildDefaultTemplateSettings(c.templateId || c.id || 'custom', c.theme);
          const resolvedBg =
            nextColors.pageBg ||
            nextColors.background ||
            baseSettings.backgrounds?.menuBackgroundColor ||
            c.menuBgColor;
          const nextSettings: TemplateSettings = {
            ...baseSettings,
            colors: nextColors,
            backgrounds: {
              ...baseSettings.backgrounds,
              menuBackgroundColor: resolvedBg,
            },
            updated_at: new Date().toISOString(),
          };
          updatedMenu = {
            ...c,
            menuBgColor: resolvedBg,
            templateSettings: nextSettings,
          };
          return updatedMenu;
        })
      );

      if (draftMenu && (draftMenu.id || draftMenu.shortCode) === clientKey) {
        setDraftMenu((prev) => {
          if (!prev) return prev;
          const baseSettings =
            prev.templateSettings ||
            buildDefaultTemplateSettings(
              prev.templateId || prev.id || 'custom',
              prev.theme
            );
          const resolvedBg =
            nextColors.pageBg ||
            nextColors.background ||
            baseSettings.backgrounds?.menuBackgroundColor ||
            prev.menuBgColor;
          return {
            ...prev,
            menuBgColor: resolvedBg,
            templateSettings: {
              ...baseSettings,
              colors: nextColors,
              backgrounds: {
                ...baseSettings.backgrounds,
                menuBackgroundColor: resolvedBg,
              },
              updated_at: new Date().toISOString(),
            },
          };
        });
      }

      if (updatedMenu) {
        const menuObj = updatedMenu as MenuData;
        if (menuObj.shortCode) saveMenuToRegistry(menuObj.shortCode, menuObj);
        await apiSaveMenu(menuObj);
      }
    },
    [draftMenu]
  );

  const handleChangeClientMenuStatus = useCallback(
    async (
      clientKey: string,
      nextStatus: MenuStatus
    ): Promise<{ ok: boolean; error?: string }> => {
      const target =
        clients.find((c) => (c.id || c.shortCode) === clientKey) ||
        (draftMenu && (draftMenu.id || draftMenu.shortCode) === clientKey
          ? draftMenu
          : null);
      if (!target) {
        return { ok: false, error: 'المنيو غير موجود' };
      }

      const apiRes = await apiUpdateMenuStatus(clientKey, nextStatus, target);
      if (!apiRes.ok) {
        return { ok: false, error: apiRes.error || 'تعذر تحديث حالة المنيو' };
      }

      const nextIsActive = nextStatus === 'active';
      const applyStatus = (m: MenuData): MenuData => ({
        ...m,
        menuStatus: nextStatus,
        isActive: nextIsActive,
      });

      setClients((prev) =>
        prev.map((c) =>
          (c.id || c.shortCode) === clientKey ? applyStatus(c) : c
        )
      );
      if (draftMenu && (draftMenu.id || draftMenu.shortCode) === clientKey) {
        setDraftMenu((prev) => (prev ? applyStatus(prev) : prev));
      }
      if (target.shortCode) {
        saveMenuToRegistry(target.shortCode, applyStatus(target));
      }
      return { ok: true };
    },
    [clients, draftMenu]
  );

  const googleReviewsTimerRef = useRef<number | null>(null);

  const handleSaveClientGoogleReviews = useCallback(
    async (
      clientKey: string,
      patch: {
        googleReviewsEnabled?: boolean;
        googleMapsReviewLinks?: string[];
        googleReviewSlots?: GoogleReviewSlot[];
      },
      immediate?: boolean
    ) => {
      if (!clientKey) return;
      let latestUpdated: MenuData | null = null;

      setClients((prev) =>
        prev.map((c) => {
          if ((c.id || c.shortCode) !== clientKey) return c;
          latestUpdated = { ...c, ...patch };
          return latestUpdated;
        })
      );

      if (draftMenu && (draftMenu.id || draftMenu.shortCode) === clientKey) {
        setDraftMenu((prev) => {
          if (!prev) return prev;
          const next = { ...prev, ...patch };
          if (!latestUpdated) latestUpdated = next;
          return next;
        });
      }

      const fallbackSource =
        latestUpdated ||
        clients.find((c) => (c.id || c.shortCode) === clientKey) ||
        (draftMenu && (draftMenu.id || draftMenu.shortCode) === clientKey
          ? draftMenu
          : null);

      if (!fallbackSource) return;
      const merged: MenuData = { ...fallbackSource, ...patch };
      if (merged.shortCode) {
        saveMenuToRegistry(merged.shortCode, merged);
      }

      if (googleReviewsTimerRef.current) {
        window.clearTimeout(googleReviewsTimerRef.current);
        googleReviewsTimerRef.current = null;
      }

      if (immediate) {
        await apiSaveMenu(merged);
      } else {
        googleReviewsTimerRef.current = window.setTimeout(() => {
          void apiSaveMenu(merged);
        }, 350);
      }
    },
    [clients, draftMenu]
  );

  // STRICT CUSTOMER VIEW MODE: triggered on #/m/code (or ?m=code / /m/code)
  const customerMenu = useMemo(() => {
    if (!customerShortCode) return null;
    if (isShortCodeDeleted(customerShortCode)) return null;
    if (customerFetchState === 'not_found') return null;
    if (customerFetchState === 'loaded' && remoteCustomerMenu) {
      return remoteCustomerMenu;
    }
    if (customerFetchState === 'network_error') {
      const fromRegistry = loadMenuFromRegistry(customerShortCode);
      if (fromRegistry) return fromRegistry;
      return clients.find((c) => c.shortCode === customerShortCode) || null;
    }
    return null;
  }, [customerShortCode, clients, remoteCustomerMenu, customerFetchState]);

  if (customerShortCode) {
    if (customerFetchState === 'idle' || customerFetchState === 'loading') {
      return (
        <div
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-50 text-slate-700"
        >
          <UtensilsCrossed className="w-10 h-10 text-slate-400 mb-3 animate-pulse" />
          <p className="text-sm font-bold">
            {lang === 'ar' ? 'جاري التحقق من حالة المنيو...' : 'Checking menu status...'}
          </p>
        </div>
      );
    }

    if (!customerMenu) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-50 text-slate-900 font-ar"
        >
          <UtensilsCrossed className="w-12 h-12 text-slate-400 mb-4" />
          <h1 className="text-2xl font-extrabold mb-2">المنيو ده مش متاح</h1>
          <p className="text-sm font-semibold text-slate-500 font-en">
            This menu is not available
          </p>
        </div>
      );
    }

    return (
      <CustomerMenuView
        menu={customerMenu}
        lang={lang}
        onChangeLang={setLang}
        shortCode={customerShortCode}
      />
    );
  }

  if (checkingOwnerSession) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-100 text-slate-700"
      >
        <UtensilsCrossed className="w-10 h-10 text-slate-400 mb-3 animate-pulse" />
        <p className="text-sm font-bold">
          {lang === 'ar' ? 'جاري التحقق من جلسة المالك...' : 'Verifying owner session...'}
        </p>
      </div>
    );
  }

  // OWNER PASSWORD GATE (server-verified email + password session)
  if (!ownerUnlocked || !getAdminSessionToken()) {
    return (
      <OwnerAuthGate
        lang={lang}
        onChangeLang={setLang}
        onUnlocked={() => setOwnerUnlocked(true)}
      />
    );
  }

  const updateDraftMenu = (updater: (prev: MenuData) => MenuData) => {
    setDraftMenu((prev) => {
      if (!prev) return prev;
      return updater(prev);
    });
    setHasUnsavedChanges(true);
    setValidationError(null);
  };

  const handleCreateFromType = (typeId: RestaurantTypeId) => {
    const preset = getPresetByType(typeId);
    const existingCodes = clients.map((c) => c.shortCode || '');
    const code = slugifyClientCode(preset.defaultNameEn, existingCodes);
    const newClient: MenuData = {
      id: `client-${Date.now()}`,
      shortCode: code,
      restaurantType: typeId,
      restaurantNameAr: preset.defaultNameAr,
      restaurantNameEn: preset.defaultNameEn,
      menuLanguageMode: 'both',
      phone: '01012345678',
      whatsappPhone: '01012345678',
      logo: '',
      keepOriginalLogo: true,
      theme: preset.defaultTheme,
      allowCustomerColorChoice: false,
      showQrCode: false,
      categories: preset.categories.map((cat) => ({
        ...cat,
        items: cat.items.map((it) => ({ ...it })),
      })),
      createdAt: new Date().toISOString().slice(0, 10),
      isActive: true,
    };
    const nextList = [newClient, ...clients];
    setClients(nextList);
    void apiSaveMenu(newClient);
    openClientInEditor(newClient.id!, nextList);
  };

  const handleCreateFromTemplate = (template: MenuTemplate) => {
    const existingCodes = clients.map((c) => c.shortCode || '');
    const code = slugifyClientCode(template.nameEn, existingCodes);
    const resolvedSettings = resolveTemplateSettingsForTemplate(
      template,
      templateSettingsMap
    );
    const newClient: MenuData = {
      id: `client-${Date.now()}`,
      shortCode: code,
      templateId: template.id,
      templateSettings: resolvedSettings,
      restaurantType: template.restaurantType,
      restaurantNameAr: template.nameAr,
      restaurantNameEn: template.nameEn,
      menuLanguageMode: 'both',
      phone: '01012345678',
      whatsappPhone: '01012345678',
      logo: '',
      keepOriginalLogo: true,
      theme: template.theme,
      brandBgImage: resolvedSettings.backgrounds?.brandBackgroundImage || '',
      brandBgImagePublicId: resolvedSettings.backgrounds?.brandBackgroundPublicId,
      menuBgMode: resolvedSettings.backgrounds?.menuBackgroundMode || 'solid',
      menuBgImage: resolvedSettings.backgrounds?.menuBackgroundImage || '',
      menuBgImagePublicId: resolvedSettings.backgrounds?.menuBackgroundPublicId,
      menuBgColor:
        resolvedSettings.backgrounds?.menuBackgroundColor ||
        resolvedSettings.colors.background,
      allowCustomerColorChoice: false,
      showQrCode: false,
      categories: template.categories.map((cat) => ({
        ...cat,
        items: cat.items.map((it) => ({ ...it })),
      })),
      createdAt: new Date().toISOString().slice(0, 10),
      isActive: true,
    };
    const nextList = [newClient, ...clients];
    setClients(nextList);
    void apiSaveMenu(newClient);
    openClientInEditor(newClient.id!, nextList);
  };

  const handleDuplicateClient = (clientKey: string) => {
    const source = clients.find((c) => (c.id || c.shortCode) === clientKey);
    if (!source) return;
    const existingCodes = clients.map((c) => c.shortCode || '');
    const code = slugifyClientCode(source.restaurantNameEn, existingCodes);
    const copyMenu: MenuData = {
      ...source,
      id: `client-${Date.now()}`,
      shortCode: code,
      restaurantNameAr: `${source.restaurantNameAr} (نسخة)`,
      restaurantNameEn: `${source.restaurantNameEn} Copy`,
      createdAt: new Date().toISOString().slice(0, 10),
      isActive: true,
      categories: source.categories.map((cat) => ({
        ...cat,
        items: cat.items.map((it) => ({ ...it })),
      })),
    };
    setClients((prev) => [copyMenu, ...prev]);
    void apiSaveMenu(copyMenu);
  };

  const handleLockOwner = () => {
    void apiLogoutAdmin();
    setOwnerUnlocked(false);
  };

  const handleReloadAfterBackupRestore = async () => {
    const [menusRes, settingsRes] = await Promise.all([
      apiFetchMenus(),
      apiFetchAllTemplateSettings(),
    ]);
    if (menusRes) {
      setClients(menusRes.menus);
      setTrashedMenus(menusRes.trashed);
      saveClientMenus(menusRes.menus);
      saveTrashMenus(menusRes.trashed);
      menusRes.menus.forEach((m) => {
        if (m.shortCode) saveMenuToRegistry(m.shortCode, m);
      });
    }
    if (settingsRes) {
      setTemplateSettingsMap(settingsRes);
      Object.entries(settingsRes).forEach(([tid, ts]) => {
        saveTemplateSettingsToStorage(tid, ts);
      });
    }
  };

  const handleAttemptBackToDashboard = () => {
    if (hasUnsavedChanges) {
      setShowLeaveWarning(true);
    } else {
      setActiveClientId(null);
      setDraftMenu(null);
    }
  };

  // Multi-Client Seller Dashboard View
  if (!activeClientId || !draftMenu) {
    return (
      <>
        <ClientDashboard
          clients={clients}
          trashedMenus={trashedMenus}
          deleteSuccessMsg={deleteSuccessMsg}
          templateSettingsMap={templateSettingsMap}
          lang={lang}
          onChangeLang={setLang}
          onOpenEditor={(clientKey) => openClientInEditor(clientKey)}
          onCreateFromType={handleCreateFromType}
          onCreateFromTemplate={handleCreateFromTemplate}
          onDuplicateClient={handleDuplicateClient}
          onChangeClientMenuStatus={handleChangeClientMenuStatus}
          onDeleteClients={handleDeleteClients}
          onRestoreFromTrash={handleRestoreFromTrash}
          onPermanentDelete={handlePermanentDelete}
          onFixClientLink={handleRepairClientLink}
          onOpenClientQr={(client) => {
            if (client.showQrCode === true) setQrTargetMenu(client);
          }}
          onSaveTemplateSettings={handleSaveTemplateSettings}
          onApplyPaletteToClient={handleApplyPaletteToClient}
          onApplyCustomColorsToClient={handleApplyCustomColorsToClient}
          onSaveClientGoogleReviews={handleSaveClientGoogleReviews}
          onBackupRestored={handleReloadAfterBackupRestore}
          onUpdateOwnerPassword={(pw) => apiUpdateAdminPassword(pw)}
          onLockOwner={handleLockOwner}
        />

        {qrTargetMenu && qrTargetMenu.showQrCode === true && (
          <QrModal
            isOpen={!!qrTargetMenu}
            onClose={() => setQrTargetMenu(null)}
            shortLinkUrl={buildShortMenuLink(
              qrTargetMenu.shortCode || 'menu',
              qrTargetMenu.customDomain
            )}
            testTabUrl={buildLocalTestMenuLink(qrTargetMenu.shortCode || 'menu')}
            menu={qrTargetMenu}
            lang={lang}
          />
        )}
      </>
    );
  }

  // Client Studio Editor + Live Preview
  const activeCode = draftMenu.shortCode || 'menu';
  const shortLinkUrl = buildShortMenuLink(activeCode, draftMenu.customDomain);
  const testLinkUrl = buildLocalTestMenuLink(activeCode);
  const draftHealth = checkMenuLinkHealth(draftMenu, clients);

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className={`min-h-screen flex flex-col lg:flex-row bg-slate-100 ${
        lang === 'ar' ? 'font-ar' : 'font-en'
      }`}
    >
      {/* Mobile Switcher */}
      <div className="no-print lg:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3">
        <span className="font-extrabold text-base text-slate-900 truncate">
          {copy.appName}
        </span>
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setMobileTab('editor')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              mobileTab === 'editor'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            {copy.tabEditor}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('preview')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              mobileTab === 'preview'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            {copy.tabPreview}
          </button>
        </div>
      </div>

      {/* PART 1 - CONTROL PANEL */}
      <div className={mobileTab === 'editor' ? 'block' : 'hidden lg:block'}>
        <ControlPanel
          menu={draftMenu}
          lang={lang}
          shortLinkUrl={shortLinkUrl}
          testLinkUrl={testLinkUrl}
          isLinkHealthy={draftHealth.healthy}
          hasUnsavedChanges={hasUnsavedChanges}
          justSavedSuccess={justSavedSuccess}
          validationError={validationError}
          onChangeLang={setLang}
          onChangeMenu={updateDraftMenu}
          onConfirmEdits={handleConfirmEdits}
          onVerifyAndRepairLink={handleVerifyAndRepairDraftLink}
          onBackToDashboard={handleAttemptBackToDashboard}
          onOpenDesignImages={() => setDesignModalOpen(true)}
          onOpenDesignCustomizer={() => setDesignCustomizerOpen(true)}
          onGenerateQr={() => {
            if (draftMenu.showQrCode !== true) return;
            const published = handleConfirmEdits();
            if (published) setQrTargetMenu(published);
          }}
          onSaveMenuStatus={(nextStatus) =>
            handleChangeClientMenuStatus(
              activeClientId || draftMenu.id || draftMenu.shortCode || '',
              nextStatus
            )
          }
          onSaveGoogleReviews={(patch, immediate) =>
            handleSaveClientGoogleReviews(
              activeClientId || draftMenu.id || draftMenu.shortCode || '',
              patch,
              immediate
            )
          }
        />
      </div>

      {/* PART 2 - LIVE MENU PREVIEW */}
      <div className={mobileTab === 'preview' ? 'flex-1 flex' : 'hidden lg:flex lg:flex-1'}>
        <MenuPreview
          menu={draftMenu}
          lang={lang}
          shortLinkUrl={shortLinkUrl}
          testLinkUrl={testLinkUrl}
          onChangeLang={setLang}
          onOpenDesignImages={() => setDesignModalOpen(true)}
          onVerifyAndRepairLink={handleVerifyAndRepairDraftLink}
        />
      </div>

      {/* Unsaved Changes Warning Modal */}
      {showLeaveWarning && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowLeaveWarning(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-extrabold text-slate-900">
              {copy.unsavedModalTitle}
            </h2>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  clearDraftAutosave(activeClientId);
                  setHasUnsavedChanges(false);
                  setShowLeaveWarning(false);
                  setActiveClientId(null);
                  setDraftMenu(null);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {copy.discardAndLeaveBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  const published = handleConfirmEdits();
                  if (published) {
                    setShowLeaveWarning(false);
                    setActiveClientId(null);
                    setDraftMenu(null);
                  } else {
                    setShowLeaveWarning(false);
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-extrabold cursor-pointer"
              >
                {copy.saveAndLeaveBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional QR Code Modal (only opens if showQrCode is ON) */}
      {qrTargetMenu && qrTargetMenu.showQrCode === true && (
        <QrModal
          isOpen={!!qrTargetMenu}
          onClose={() => setQrTargetMenu(null)}
          shortLinkUrl={buildShortMenuLink(
            qrTargetMenu.shortCode || 'menu',
            qrTargetMenu.customDomain
          )}
          testTabUrl={buildLocalTestMenuLink(qrTargetMenu.shortCode || 'menu')}
          menu={qrTargetMenu}
          lang={lang}
        />
      )}

      {/* Design Menu as Images Modal */}
      <DesignImagesModal
        isOpen={designModalOpen}
        onClose={() => setDesignModalOpen(false)}
        menu={draftMenu}
        lang={lang}
      />

      {/* Per-Menu / Per-Template Live Design Customizer Modal */}
      {designCustomizerOpen && (
        <TemplateCustomizerModal
          isOpen={designCustomizerOpen}
          onClose={() => setDesignCustomizerOpen(false)}
          title={
            lang === 'ar'
              ? draftMenu.restaurantNameAr || draftMenu.restaurantNameEn
              : draftMenu.restaurantNameEn || draftMenu.restaurantNameAr
          }
          previewMenu={draftMenu}
          initialSettings={
            draftMenu.templateSettings ||
            buildDefaultTemplateSettings(
              draftMenu.templateId || draftMenu.id || 'custom',
              draftMenu.theme
            )
          }
          lang={lang}
          onChangeLang={setLang}
          onSave={async (nextSettings) => {
            const nextMenuSnapshot: MenuData = {
              ...draftMenu,
              templateSettings: nextSettings,
              brandBgImage:
                nextSettings.backgrounds?.brandBackgroundImage ??
                draftMenu.brandBgImage,
              brandBgImagePublicId:
                nextSettings.backgrounds?.brandBackgroundPublicId ??
                draftMenu.brandBgImagePublicId,
              menuBgMode:
                nextSettings.backgrounds?.menuBackgroundMode ??
                draftMenu.menuBgMode,
              menuBgImage:
                nextSettings.backgrounds?.menuBackgroundImage ??
                draftMenu.menuBgImage,
              menuBgImagePublicId:
                nextSettings.backgrounds?.menuBackgroundPublicId ??
                draftMenu.menuBgImagePublicId,
              menuBgColor:
                nextSettings.colors.pageBg ||
                nextSettings.backgrounds?.menuBackgroundColor ||
                nextSettings.colors.background,
            };
            updateDraftMenu(() => nextMenuSnapshot);
            setClients((prev) =>
              prev.map((c) =>
                (c.id || c.shortCode) ===
                (nextMenuSnapshot.id || nextMenuSnapshot.shortCode)
                  ? nextMenuSnapshot
                  : c
              )
            );
            if (nextMenuSnapshot.shortCode) {
              saveMenuToRegistry(nextMenuSnapshot.shortCode, nextMenuSnapshot);
            }
            void apiSaveMenu(nextMenuSnapshot);
            if (draftMenu.templateId) {
              await handleSaveTemplateSettings(draftMenu.templateId, nextSettings);
            }
          }}
        />
      )}
    </div>
  );
}
