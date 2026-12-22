import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getCloudflareEnv, type CloudflareEnv } from './d1.js';
import {
  dbCountUsers,
  dbGetAdminCredential,
  dbGetOwnerAdmin,
  dbSetAdminCredential,
  dbUpsertOwnerAdmin,
} from './db.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (stays logged in until logout)
const SESSION_COOKIE_NAME = 'mm_admin_session';
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

async function getSigningSecret(env?: CloudflareEnv): Promise<string> {
  const cfEnv = getCloudflareEnv(env);
  const nodeEnv =
    typeof process !== 'undefined' && process.env ? process.env : undefined;
  const envSecret = String(
    cfEnv?.SESSION_SECRET || nodeEnv?.SESSION_SECRET || ''
  ).trim();
  if (envSecret) return envSecret;

  try {
    const existing = await dbGetAdminCredential('session_signing_secret', cfEnv);
    if (existing && existing.length >= 32) {
      return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await dbSetAdminCredential('session_signing_secret', generated, cfEnv);
    return generated;
  } catch {
    return EPHEMERAL_FALLBACK_SECRET;
  }
}

async function getSessionVersion(env?: CloudflareEnv): Promise<number> {
  try {
    const raw = await dbGetAdminCredential('session_version', env);
    const parsed = Number(raw || '1');
    return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
  } catch {
    return 1;
  }
}

async function bumpSessionVersion(env?: CloudflareEnv): Promise<number> {
  const next = (await getSessionVersion(env)) + 1;
  await dbSetAdminCredential('session_version', String(next), env);
  return next;
}

export function getEnvAdminPassword(env?: CloudflareEnv): string {
  const cfEnv = getCloudflareEnv(env);
  const nodeEnv =
    typeof process !== 'undefined' && process.env ? process.env : undefined;
  return String(
    cfEnv?.ADMIN_PASSWORD ||
      cfEnv?.OWNER_PASSWORD ||
      nodeEnv?.ADMIN_PASSWORD ||
      nodeEnv?.OWNER_PASSWORD ||
      ''
  ).trim();
}

export function getEnvAdminEmail(env?: CloudflareEnv): string {
  const cfEnv = getCloudflareEnv(env);
  const nodeEnv =
    typeof process !== 'undefined' && process.env ? process.env : undefined;
  return String(
    cfEnv?.ADMIN_EMAIL ||
      cfEnv?.OWNER_EMAIL ||
      nodeEnv?.ADMIN_EMAIL ||
      nodeEnv?.OWNER_EMAIL ||
      ''
  )
    .trim()
    .toLowerCase();
}

const PBKDF2_ITERATIONS = 100_000;

export function hashPassword(password: string): string {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const saltBytes = Buffer.from(saltHex, 'hex');
  const derived = crypto.pbkdf2Sync(password, saltBytes, PBKDF2_ITERATIONS, 32, 'sha256');
  return `pbkdf2$${saltHex}$${derived.toString('hex')}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  if (!stored) return false;
  if (stored.startsWith('pbkdf2$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, saltHex, expectedHex] = parts;
    if (!saltHex || !expectedHex) return false;
    try {
      const saltBytes = Buffer.from(saltHex, 'hex');
      const expected = Buffer.from(expectedHex, 'hex');
      if (saltBytes.length === 0 || expected.length === 0) return false;
      const derived = crypto.pbkdf2Sync(
        password,
        saltBytes,
        PBKDF2_ITERATIONS,
        expected.length,
        'sha256'
      );
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }

  // Legacy scrypt salt:hash support
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Ensures the primary owner exists in D1 (seeding from ADMIN_EMAIL / ADMIN_PASSWORD if empty)
 * and updates the stored owner credentials whenever ADMIN_EMAIL / ADMIN_PASSWORD change in env.
 */
async function ensureInitialOwnerSeeded(env?: CloudflareEnv): Promise<{
  email: string;
  name: string;
  passwordHash: string;
} | null> {
  const userCount = await dbCountUsers(env);
  const dbOwner = await dbGetOwnerAdmin(env);
  const envEmail = getEnvAdminEmail(env);
  const envPw = getEnvAdminPassword(env);

  if (envEmail && envPw) {
    const envDigest = crypto
      .createHash('sha256')
      .update(`${envEmail}\n${envPw}`)
      .digest('hex');
    const storedSync = await dbGetAdminCredential('env_admin_sync_hash', env).catch(
      () => null
    );

    if (!dbOwner || userCount === 0 || storedSync !== envDigest) {
      const alreadyMatches =
        dbOwner &&
        dbOwner.email.toLowerCase() === envEmail &&
        Boolean(dbOwner.passwordHash) &&
        verifyPasswordHash(envPw, dbOwner.passwordHash);

      if (alreadyMatches) {
        await dbSetAdminCredential('env_admin_sync_hash', envDigest, env).catch(
          () => undefined
        );
      } else {
        const passwordHash = hashPassword(envPw);
        await dbUpsertOwnerAdmin(
          {
            email: envEmail,
            name: dbOwner?.name || 'Admin',
            passwordHash,
          },
          env
        );
        await dbSetAdminCredential('admin_password_hash', passwordHash, env).catch(
          () => undefined
        );
        await dbSetAdminCredential('env_admin_sync_hash', envDigest, env).catch(
          () => undefined
        );
        if (storedSync) {
          await bumpSessionVersion(env).catch(() => undefined);
        }
        return {
          email: envEmail,
          name: dbOwner?.name || 'Admin',
          passwordHash,
        };
      }
    }
  }

  if (dbOwner) {
    return {
      email: dbOwner.email.toLowerCase(),
      name: dbOwner.name || 'Admin',
      passwordHash: dbOwner.passwordHash || '',
    };
  }

  return null;
}

export async function createAdminSessionToken(
  owner?: {
    email?: string;
    name?: string;
  },
  env?: CloudflareEnv
): Promise<{
  token: string;
  expiresAt: number;
}> {
  const secret = await getSigningSecret(env);
  const sv = await getSessionVersion(env);
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      role: 'owner',
      name: owner?.name || 'Admin',
      email: (owner?.email || '').toLowerCase(),
      sv,
      exp: expiresAt,
      nonce: crypto.randomBytes(8).toString('hex'),
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export async function verifyAdminSessionToken(
  token: string,
  env?: CloudflareEnv
): Promise<{
  valid: boolean;
  email?: string;
  name?: string;
}> {
  if (!token || !token.includes('.')) return { valid: false };
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return { valid: false };
  try {
    const secret = await getSigningSecret(env);
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false };
    }
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as { role?: string; exp?: number; email?: string; name?: string; sv?: number };
    if (decoded.role !== 'admin' && decoded.role !== 'owner') {
      return { valid: false };
    }
    if (!decoded.exp || decoded.exp < Date.now()) {
      return { valid: false };
    }
    const currentVersion = await getSessionVersion(env);
    const tokenVersion = Number(decoded.sv || 1);
    if (tokenVersion !== currentVersion) {
      return { valid: false };
    }
    const dbOwner = await dbGetOwnerAdmin(env).catch(() => null);
    if (
      dbOwner?.email &&
      decoded.email &&
      dbOwner.email.toLowerCase() !== decoded.email.toLowerCase()
    ) {
      return { valid: false };
    }
    return {
      valid: true,
      email: dbOwner?.email || decoded.email || '',
      name: dbOwner?.name || decoded.name || 'Admin',
    };
  } catch {
    return { valid: false };
  }
}

export function extractCookieValue(req: Request, name: string): string {
  const header = req.headers.cookie || '';
  if (!header) return '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (process.env.NODE_ENV || '').toLowerCase() === 'production';

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (process.env.NODE_ENV || '').toLowerCase() === 'production';

  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export async function getAdminAuthStatus(
  bearerToken?: string,
  cookieToken?: string,
  env?: CloudflareEnv
): Promise<{
  configured: boolean;
  envPasswordSet: boolean;
  envEmailSet: boolean;
  ownerEmailConfigured: boolean;
  authenticated: boolean;
  sessionToken?: string;
  owner: { name: string; email: string; role: 'owner' };
}> {
  const ownerRow = await ensureInitialOwnerSeeded(env);
  const legacyHash = await dbGetAdminCredential('admin_password_hash', env).catch(
    () => null
  );

  const configured = Boolean(ownerRow?.passwordHash || legacyHash);
  const candidateToken = bearerToken || cookieToken || '';
  const verified = candidateToken
    ? await verifyAdminSessionToken(candidateToken, env)
    : { valid: false };

  return {
    configured,
    envPasswordSet: false,
    envEmailSet: false,
    ownerEmailConfigured: Boolean(ownerRow?.email),
    authenticated: verified.valid,
    sessionToken: verified.valid ? candidateToken : undefined,
    owner: {
      name: ownerRow?.name || 'Admin',
      email: ownerRow?.email || '',
      role: 'owner',
    },
  };
}

export async function authenticateAdminLogin(params: {
  email?: string;
  password: string;
  env?: CloudflareEnv;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  token?: string;
  expiresAt?: number;
  owner?: { name: string; email: string; role: 'owner' };
  error?: string;
}> {
  const env = params.env;
  const emailInput = (params.email || '').trim().toLowerCase();
  const trimmedPw = (params.password || '').trim();
  if (!trimmedPw) {
    return {
      ok: false,
      statusCode: 400,
      error: 'الإيميل أو الباسورد غلط',
    };
  }

  // Always authenticate strictly against the D1 users/admins row once seeded
  const ownerRow = await ensureInitialOwnerSeeded(env);
  const expectedOwnerEmail = (ownerRow?.email || '').trim().toLowerCase();

  if (!expectedOwnerEmail) {
    return {
      ok: false,
      statusCode: 401,
      error: 'لم يتم إعداد حساب الأدمن بعد',
    };
  }

  if (!emailInput || emailInput !== expectedOwnerEmail) {
    return {
      ok: false,
      statusCode: 403,
      error: 'ليس لديك صلاحية مالك الأداة',
    };
  }

  const storedHash =
    ownerRow?.passwordHash ||
    (await dbGetAdminCredential('admin_password_hash', env).catch(() => null));
  if (!storedHash) {
    return {
      ok: false,
      statusCode: 401,
      error: 'لم يتم إعداد كلمة المرور بعد',
    };
  }
  if (!verifyPasswordHash(trimmedPw, storedHash)) {
    return {
      ok: false,
      statusCode: 401,
      error: 'الإيميل أو الباسورد غلط',
    };
  }

  const ownerProfile = {
    name: ownerRow?.name || 'Admin',
    email: expectedOwnerEmail,
    role: 'owner' as const,
  };
  const session = await createAdminSessionToken(ownerProfile, env);
  return { ok: true, ...session, owner: ownerProfile };
}

export async function setupInitialAdminPassword(params: {
  email?: string;
  password: string;
  name?: string;
  env?: CloudflareEnv;
}): Promise<{
  ok: boolean;
  token?: string;
  expiresAt?: number;
  owner?: { name: string; email: string; role: 'owner' };
  error?: string;
}> {
  const env = params.env;
  const emailInput = (params.email || getEnvAdminEmail(env) || '')
    .trim()
    .toLowerCase();
  const trimmedPw = (params.password || '').trim();
  const safeName = (params.name || 'Admin').trim() || 'Admin';

  if (!emailInput || !emailInput.includes('@')) {
    return { ok: false, error: 'أدخل بريد مالك الأداة الإلكتروني بشكل صحيح' };
  }
  if (trimmedPw.length < 6) {
    return { ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' };
  }

  const existingCount = await dbCountUsers(env).catch(() => 0);
  const existingOwner = await dbGetOwnerAdmin(env).catch(() => null);
  if (existingCount > 0 || existingOwner?.passwordHash) {
    return { ok: false, error: 'حساب الأدمن مُعد بالفعل' };
  }

  const passwordHash = hashPassword(trimmedPw);
  await dbUpsertOwnerAdmin(
    {
      email: emailInput,
      name: safeName,
      passwordHash,
    },
    env
  );
  await dbSetAdminCredential('admin_password_hash', passwordHash, env);

  const ownerProfile = {
    name: safeName,
    email: emailInput,
    role: 'owner' as const,
  };
  const session = await createAdminSessionToken(ownerProfile, env);
  return { ok: true, ...session, owner: ownerProfile };
}

export async function updateAdminPassword(
  newPassword: string,
  env?: CloudflareEnv
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = newPassword.trim();
  if (trimmed.length < 6) {
    return { ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' };
  }
  const hashed = hashPassword(trimmed);
  await dbSetAdminCredential('admin_password_hash', hashed, env);
  const existingOwner = await ensureInitialOwnerSeeded(env);
  const targetEmail = existingOwner?.email || getEnvAdminEmail(env);
  if (targetEmail) {
    await dbUpsertOwnerAdmin(
      {
        email: targetEmail,
        name: existingOwner?.name || 'Admin',
        passwordHash: hashed,
      },
      env
    );
  }
  await bumpSessionVersion(env);
  return { ok: true };
}

export async function updateAdminAccount(params: {
  newEmail?: string;
  currentPassword: string;
  newPassword?: string;
  confirmPassword?: string;
}): Promise<{
  ok: boolean;
  email?: string;
  loggedOut?: boolean;
  error?: string;
}> {
  const currentPassword = String(params.currentPassword || '').trim();
  const newEmailRaw = String(params.newEmail || '').trim().toLowerCase();
  const newPassword = String(params.newPassword || '').trim();
  const confirmPassword = String(params.confirmPassword || '').trim();

  if (!currentPassword) {
    return { ok: false, error: 'لازم تكتب الباسورد الحالي للتأكيد' };
  }

  const existingOwner = await ensureInitialOwnerSeeded();
  if (!existingOwner?.email) {
    return { ok: false, error: 'تعذر العثور على حساب الأدمن الحالي' };
  }

  const storedHash =
    existingOwner.passwordHash ||
    (await dbGetAdminCredential('admin_password_hash').catch(() => null));
  if (!storedHash || !verifyPasswordHash(currentPassword, storedHash)) {
    return { ok: false, error: 'الباسورد الحالي غلط' };
  }

  const emailChanged =
    Boolean(newEmailRaw) && newEmailRaw !== existingOwner.email.toLowerCase();
  if (newEmailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmailRaw)) {
    return { ok: false, error: 'الإيميل الجديد غير صالح' };
  }

  if (newPassword) {
    if (newPassword.length < 6) {
      return { ok: false, error: 'الباسورد الجديد لازم يكون 6 أحرف على الأقل' };
    }
    if (confirmPassword !== newPassword) {
      return { ok: false, error: 'تأكيد الباسورد الجديد مش مطابق' };
    }
  }

  if (!emailChanged && !newPassword) {
    return { ok: false, error: 'اكتب إيميل جديد أو باسورد جديد للتعديل' };
  }

  const nextEmail = emailChanged ? newEmailRaw : existingOwner.email.toLowerCase();
  const nextHash = newPassword ? hashPassword(newPassword) : storedHash;

  await dbUpsertOwnerAdmin({
    email: nextEmail,
    name: existingOwner.name || 'Admin',
    passwordHash: nextHash,
  });
  await dbSetAdminCredential('admin_password_hash', nextHash);
  await bumpSessionVersion();

  return {
    ok: true,
    email: nextEmail,
    loggedOut: true,
  };
}

function verifyCookieMutationOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin || '';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  if (!origin || !host) return true;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export async function requireAdminAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const reqEnv =
    (req as unknown as { cfEnv?: CloudflareEnv; env?: CloudflareEnv }).cfEnv ||
    (req as unknown as { env?: CloudflareEnv }).env;
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match?.[1]?.trim() || '';

  if (bearerToken) {
    const check = await verifyAdminSessionToken(bearerToken, reqEnv);
    if (check.valid) {
      next();
      return;
    }
  }

  const cookieToken = extractCookieValue(req, SESSION_COOKIE_NAME);
  if (cookieToken) {
    if (!verifyCookieMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-site request rejected' });
      return;
    }
    const check = await verifyAdminSessionToken(cookieToken, reqEnv);
    if (check.valid) {
      next();
      return;
    }
  }

  res.status(401).json({ error: 'Unauthorized: owner access required' });
}
