
import crypto from 'node:crypto';
import type { UserRole } from '../src/lib/types';

// Password hashing
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;

  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;

  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');

  if (derived.length !== original.length) return false;

  return crypto.timingSafeEqual(derived, original);
}

// Session token
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Admin passcode
export function verifyEnvAdminPasscode(input: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (!envPass) return false;

  const a = Buffer.from(input);
  const b = Buffer.from(envPass);

  if (a.length !== b.length) return false;

  return crypto.timingSafeEqual(a, b);
}

// Role authorization
export function roleAllows(
  userRole: UserRole,
  required: UserRole[]
): boolean {
  return required.includes(userRole);
}

// Login rate limiting
interface LoginFailure {
  count: number;
  firstFailureAt: number;
}

const loginFailures = new Map<string, LoginFailure>();

const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function isLoginLimited(key: string): boolean {
  const entry = loginFailures.get(key);

  if (!entry) return false;

  if (Date.now() - entry.firstFailureAt >= LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return false;
  }

  return entry.count >= MAX_LOGIN_FAILURES;
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginFailures.get(key);

  if (!entry || now - entry.firstFailureAt >= LOGIN_WINDOW_MS) {
    loginFailures.set(key, {
      count: 1,
      firstFailureAt: now,
    });
    return;
  }

  entry.count += 1;
}

export function clearLoginFailures(key: string): void {
  loginFailures.delete(key);
}
