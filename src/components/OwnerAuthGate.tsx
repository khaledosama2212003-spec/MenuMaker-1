import { useEffect, useState } from 'react';
import { Lock, Mail, ShieldCheck, UserCheck } from 'lucide-react';
import { Language } from '../types/menu';
import { getCopy } from '../utils/i18n';
import {
  apiGetAdminStatus,
  apiLoginAdmin,
  apiSetupAdminPassword,
} from '../utils/apiClient';
import { LanguageSwitch } from './LanguageSwitch';

interface OwnerAuthGateProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onUnlocked: () => void;
}

export function OwnerAuthGate({
  lang,
  onChangeLang,
  onUnlocked,
}: OwnerAuthGateProps) {
  const copy = getCopy(lang);
  const isRtl = lang === 'ar';

  const [checkingStatus, setCheckingStatus] = useState(true);
  const [isConfigured, setIsConfigured] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiGetAdminStatus()
      .then((status) => {
        if (!active) return;
        setIsConfigured(status.configured);
        setErrorMsg(null);
        if (status.authenticated) {
          onUnlocked();
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setIsConfigured(true);
        const msg =
          err instanceof Error && err.message
            ? err.message
            : isRtl
            ? 'تعذر الاتصال بالخادم أو قاعدة البيانات Cloudflare D1 (DB).'
            : 'Unable to reach server or Cloudflare D1 (DB) database.';
        setErrorMsg(msg);
      })
      .finally(() => {
        if (active) setCheckingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [onUnlocked, isRtl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPw = password.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg(
        isRtl
          ? 'من فضلك أدخل الإيميل بشكل صحيح'
          : 'Please enter a valid email address'
      );
      return;
    }

    if (!trimmedPw) {
      setErrorMsg(
        isRtl ? 'من فضلك أدخل كلمة المرور' : 'Please enter your password'
      );
      return;
    }

    if (!isConfigured && trimmedPw.length < 6) {
      setErrorMsg(copy.ownerPasswordMinLength);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = isConfigured
        ? await apiLoginAdmin({ email: trimmedEmail, password: trimmedPw })
        : await apiSetupAdminPassword({
            email: trimmedEmail,
            password: trimmedPw,
            name: 'Admin',
          });

      if (result.ok && result.token) {
        onUnlocked();
      } else {
        setErrorMsg(result.error || copy.ownerWrongPassword);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : isRtl
          ? 'تعذر الاتصال بالخادم أو قاعدة البيانات Cloudflare D1 (DB).'
          : 'Unable to reach server or Cloudflare D1 (DB) database.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4 ${
        isRtl ? 'font-ar' : 'font-en'
      }`}
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <span className="text-base font-extrabold text-slate-900">
            {copy.appName}
          </span>
          <LanguageSwitch lang={lang} onChange={onChangeLang} />
        </div>

        {checkingStatus ? (
          <div className="p-8 text-center text-sm font-semibold text-slate-500">
            {isRtl ? 'جاري التحقق...' : 'Checking security status...'}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                {isConfigured ? (
                  <Lock className="w-5 h-5" />
                ) : (
                  <ShieldCheck className="w-5 h-5" />
                )}
              </div>
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">
                  {isConfigured
                    ? isRtl
                      ? 'دخول مالك الأداة — Admin'
                      : 'Tool Owner Login — Admin'
                    : isRtl
                    ? 'تفعيل حساب مالك الأداة — Admin'
                    : 'Activate Owner Account — Admin'}
                </h1>
                <p className="text-xs text-slate-500">
                  {isConfigured
                    ? isRtl
                      ? 'سجّل بإيميل المالك وكلمة المرور للوصول إلى لوحة التحكم'
                      : 'Sign in with owner email and password to manage menus & orders'
                    : isRtl
                    ? 'عيّن إيميل المالك وكلمة المرور (6 أحرف على الأقل) لحماية اللوحة'
                    : 'Set owner email and a strong password (min 6 characters)'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-900">
              <UserCheck className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                {isRtl
                  ? 'صلاحية الدخول مخصصة لمالك الأداة (Admin) فقط'
                  : 'Access restricted strictly to Tool Owner (Admin)'}
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {isRtl ? 'البريد الإلكتروني للمالك' : 'Owner Email'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 left-3.5 pointer-events-none" />
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="name@example.com"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {copy.ownerPasswordLabel}
              </label>
              <input
                type="password"
                dir="ltr"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder={copy.ownerPasswordPlaceholder}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
              {errorMsg && (
                <p className="mt-2 text-xs font-extrabold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {errorMsg}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-extrabold transition-colors cursor-pointer"
            >
              {submitting
                ? isRtl
                  ? 'جاري الدخول...'
                  : 'Signing in...'
                : isConfigured
                ? copy.ownerUnlockBtn
                : copy.ownerSetupBtn}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
