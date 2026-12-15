import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  dbGetAdminCredential,
  dbGetOwnerAdmin,
  dbSetAdminCredential,
  dbUpsertOwnerAdmin,
} from './db.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (stays logged in until logout)
const SESSION_COOKIE_NAME = 'mm_admin_session';
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

async function getSigningSecret(): Promise<string> {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;

  try {
    const existing = await dbGetAdminCredential('session_signing_secret');
    if (existing && existing.length >= 32) {
      return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await dbSetAdminCredential('session_signing_secret', generated);
    return generated;
  } catch {
    return EPHEMERAL_FALLBACK_SECRET;
  }
}

export function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || process.env.OWNER_PASSWORD || '').trim();
}

export function getEnvAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || process.env.OWNER_EMAIL || '')
    .trim()
    .toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function timingSafeCompareText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function ensureEnvOwnerSynced(): Promise<{
  email: string;
  name: string;
  passwordHash: string;
} | null> {
  const envEmail = getEnvAdminEmail();
  const envPw = getEnvAdminPassword();
  const dbOwner = await dbGetOwnerAdmin().catch(() => null);

  if (envEmail) {
    const needsSync =
      !dbOwner ||
      dbOwner.email.toLowerCase() !== envEmail ||
      dbOwner.role !== 'owner' ||
      (envPw && (!dbOwner.passwordHash || !verifyPasswordHash(envPw, dbOwner.passwordHash)));

    if (needsSync) {
      await dbUpsertOwnerAdmin({
        email: envEmail,
        name: 'Khaled',
        passwordHash: envPw ? hashPassword(envPw) : dbOwner?.passwordHash || '',
      }).catch(() => undefined);
    }
    return {
      email: envEmail,
      name: 'Khaled',
      passwordHash: dbOwner?.passwordHash || '',
    };
  }

  if (dbOwner) {
    return {
      email: dbOwner.email.toLowerCase(),
      name: dbOwner.name || 'Khaled',
      passwordHash: dbOwner.passwordHash || '',
    };
  }

  return null;
}

export async function createAdminSessionToken(owner?: {
  email?: string;
  name?: string;
}): Promise<{
  token: string;
  expiresAt: number;
}> {
  const secret = await getSigningSecret();
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      role: 'owner',
      name: owner?.name || 'Khaled',
      email: owner?.email || '',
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

export async function verifyAdminSessionToken(token: string): Promise<{
  valid: boolean;
  email?: string;
  name?: string;
}> {
  if (!token || !token.includes('.')) return { valid: false };
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return { valid: false };
  try {
    const secret = await getSigningSecret();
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
    ) as { role?: string; exp?: number; email?: string; name?: string };
    if (decoded.role !== 'admin' && decoded.role !== 'owner') {
      return { valid: false };
    }
    if (!decoded.exp || decoded.exp < Date.now()) {
      return { valid: false };
    }
    return {
      valid: true,
      email: decoded.email || '',
      name: decoded.name || 'Khaled',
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
  cookieToken?: string
): Promise<{
  configured: boolean;
  envPasswordSet: boolean;
  envEmailSet: boolean;
  ownerEmailConfigured: boolean;
  authenticated: boolean;
  sessionToken?: string;
  owner: { name: string; email: string; role: 'owner' };
}> {
  const envPw = getEnvAdminPassword();
  const envEmail = getEnvAdminEmail();
  const ownerRow = await ensureEnvOwnerSynced();
  const legacyHash = await dbGetAdminCredential('admin_password_hash').catch(
    () => null
  );

  const configured = Boolean(envPw || ownerRow?.passwordHash || legacyHash);
  const candidateToken = bearerToken || cookieToken || '';
  const verified = candidateToken
    ? await verifyAdminSessionToken(candidateToken)
    : { valid: false };

  return {
    configured,
    envPasswordSet: Boolean(envPw),
    envEmailSet: Boolean(envEmail),
    ownerEmailConfigured: Boolean(envEmail || ownerRow?.email),
    authenticated: verified.valid,
    sessionToken: verified.valid ? candidateToken : undefined,
    owner: {
      name: ownerRow?.name || 'Khaled',
      email: ownerRow?.email || envEmail || '',
      role: 'owner',
    },
  };
}

export async function authenticateAdminLogin(params: {
  email?: string;
  password: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  token?: string;
  expiresAt?: number;
  owner?: { name: string; email: string; role: 'owner' };
  error?: string;
}> {
  const emailInput = (params.email || '').trim().toLowerCase();
  const trimmedPw = (params.password || '').trim();
  if (!trimmedPw) {
    return {
      ok: false,
      statusCode: 400,
      error: 'الإيميل أو الباسورد غلط',
    };
  }

  const ownerRow = await ensureEnvOwnerSynced();
  const envEmail = getEnvAdminEmail();
  const expectedOwnerEmail = envEmail || ownerRow?.email || '';

  if (expectedOwnerEmail) {
    if (!emailInput || emailInput !== expectedOwnerEmail) {
      return {
        ok: false,
        statusCode: 403,
        error: 'ليس لديك صلاحية مالك الأداة',
      };
    }
  }

  const envPw = getEnvAdminPassword();
  if (envPw) {
    if (!timingSafeCompareText(trimmedPw, envPw)) {
      return {
        ok: false,
        statusCode: 401,
        error: 'الإيميل أو الباسورد غلط',
      };
    }
    const ownerProfile = {
      name: 'Khaled',
      email: expectedOwnerEmail || emailInput,
      role: 'owner' as const,
    };
    const session = await createAdminSessionToken(ownerProfile);
    return { ok: true, ...session, owner: ownerProfile };
  }

  const storedHash =
    ownerRow?.passwordHash ||
    (await dbGetAdminCredential('admin_password_hash').catch(() => null));
  if (!storedHash) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Admin password not initialized yet',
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
    name: ownerRow?.name || 'Khaled',
    email: expectedOwnerEmail || emailInput,
    role: 'owner' as const,
  };
  const session = await createAdminSessionToken(ownerProfile);
  return { ok: true, ...session, owner: ownerProfile };
}

export async function setupInitialAdminPassword(params: {
  email?: string;
  password: string;
  name?: string;
}): Promise<{
  ok: boolean;
  token?: string;
  expiresAt?: number;
  owner?: { name: string; email: string; role: 'owner' };
  error?: string;
}> {
  const emailInput = (params.email || getEnvAdminEmail() || '').trim().toLowerCase();
  const trimmedPw = (params.password || '').trim();
  const safeName = (params.name || 'Khaled').trim() || 'Khaled';

  if (!emailInput || !emailInput.includes('@')) {
    return { ok: false, error: 'أدخل بريد مالك الأداة الإلكتروني بشكل صحيح' };
  }
  if (trimmedPw.length < 6) {
    return { ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' };
  }

  const envEmail = getEnvAdminEmail();
  if (envEmail && emailInput !== envEmail) {
    return { ok: false, error: 'ليس لديك صلاحية مالك الأداة' };
  }

  const envPw = getEnvAdminPassword();
  if (envPw) {
    return {
      ok: false,
      error: 'Admin password is already managed by server environment configuration',
    };
  }

  const existingOwner = await dbGetOwnerAdmin().catch(() => null);
  const existingLegacy = await dbGetAdminCredential('admin_password_hash').catch(
    () => null
  );
  if (existingOwner?.passwordHash || existingLegacy) {
    return { ok: false, error: 'Admin account has already been claimed' };
  }

  const passwordHash = hashPassword(trimmedPw);
  await dbUpsertOwnerAdmin({
    email: emailInput,
    name: safeName,
    passwordHash,
  });
  await dbSetAdminCredential('admin_password_hash', passwordHash);

  const ownerProfile = {
    name: safeName,
    email: emailInput,
    role: 'owner' as const,
  };
  const session = await createAdminSessionToken(ownerProfile);
  return { ok: true, ...session, owner: ownerProfile };
}

export async function updateAdminPassword(
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = newPassword.trim();
  if (trimmed.length < 6) {
    return { ok: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' };
  }
  if (getEnvAdminPassword()) {
    return {
      ok: false,
      error: 'Update ADMIN_PASSWORD in server Environment Variables',
    };
  }
  const hashed = hashPassword(trimmed);
  await dbSetAdminCredential('admin_password_hash', hashed);
  const existingOwner = await dbGetOwnerAdmin().catch(() => null);
  const targetEmail = existingOwner?.email || getEnvAdminEmail();
  if (targetEmail) {
    await dbUpsertOwnerAdmin({
      email: targetEmail,
      name: existingOwner?.name || 'Khaled',
      passwordHash: hashed,
    });
  }
  return { ok: true };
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
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match?.[1]?.trim() || '';

  if (bearerToken) {
    const check = await verifyAdminSessionToken(bearerToken);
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
    const check = await verifyAdminSessionToken(cookieToken);
    if (check.valid) {
      next();
      return;
    }
  }

  res.status(401).json({ error: 'Unauthorized: owner access required' });
}
