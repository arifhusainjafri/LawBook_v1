import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';

// Session signing key — read from env or fall back to an in-memory random key.
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSigningKey(): Buffer {
  const fromEnv = process.env.SESSION_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (fromEnv && fromEnv.trim().length >= 16) {
    return crypto.createHash('sha256').update(fromEnv).digest();
  }
  return EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export interface SessionPayload {
  uid: string;
  email: string;
  iat: number;
  exp: number;
}

export function signSessionToken(uid: string, email: string, ttlHours = 72): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    uid,
    email,
    iat: now,
    exp: now + ttlHours * 3600,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function sha256Hex(content: Buffer | string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName || 'document');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return cleaned.slice(0, 120) || 'document';
}

export function resolveSafeSubpath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, ...segments);
  if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Blocked unsafe storage path traversal attempt.');
  }
  return target;
}

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/mp4',
  'audio/x-m4a',
  'video/mp4',
  'video/webm',
]);

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

// Check whether an IP address belongs to a private, loopback, or link-local range.
export function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === 'localhost' || normalized === '::1' || normalized === '0.0.0.0') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
    return true;
  }
  // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
  const ipv4Candidate = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  if (net.isIPv4(ipv4Candidate)) {
    const [a, b] = ipv4Candidate.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true; // multicast / reserved
  }
  return false;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid web address starting with https:// or http://.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only public http:// and https:// web addresses are allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private or internal network addresses are blocked for security.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Private IP addresses are blocked for security.');
    }
    return parsed;
  }

  try {
    const addresses = await dns.lookup(host, { all: true });
    if (!addresses.length) {
      throw new Error('Could not resolve that domain name.');
    }
    for (const entry of addresses) {
      if (isPrivateOrBlockedIp(entry.address)) {
        throw new Error('That address points to a private network and cannot be fetched.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private network')) {
      throw err;
    }
    throw new Error('Could not safely verify that domain name. Check the URL and try again.');
  }

  return parsed;
}

export function isSafeDisplayUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function stripSecretsForLog(message: string): string {
  return message
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]')
    .replace(/sb_secret_[0-9A-Za-z_-]+/g, '[redacted-key]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]');
}
