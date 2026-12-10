import crypto from 'node:crypto';

const ALPHANUMERIC =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function getRawSecret(): string {
  return (
    process.env.ENCRYPTION_SECRET ||
    process.env.ADMIN_PASSWORD ||
    'getkey-default-encryption-secret-v1-2026'
  );
}

function deriveAesKey(): Buffer {
  return crypto.createHash('sha256').update(getRawSecret()).digest();
}

export function generateId(prefix = 'gk'): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(5).toString('hex');
  return prefix ? `${prefix}_${ts}_${rand}` : `${ts}_${rand}`;
}

export function generateApiKeySecret(prefix = 'sk-gk-'): string {
  const length = 36;
  const bytes = crypto.randomBytes(length * 2);
  let chars = '';
  for (let i = 0; i < bytes.length && chars.length < length; i++) {
    // 248 is the largest multiple of 62 <= 255 to avoid modulo bias
    if (bytes[i] < 248) {
      chars += ALPHANUMERIC[bytes[i] % 62];
    }
  }
  while (chars.length < length) {
    const b = crypto.randomBytes(1)[0];
    if (b < 248) {
      chars += ALPHANUMERIC[b % 62];
    }
  }
  return `${prefix}${chars}`;
}

export function maskSecret(value?: string): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return `••••${trimmed.slice(-2)}`;
  }
  if (trimmed.length <= 14) {
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-3)}`;
  }
  return `${trimmed.slice(0, 6)}••••••••${trimmed.slice(-4)}`;
}

export function isMaskedSecret(value?: string): boolean {
  if (!value) return false;
  return value.startsWith('***') || value.includes('••••');
}

export function encryptText(plain: string): string {
  if (!plain) return '';
  if (plain.startsWith('enc:v1:')) return plain;
  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptText(cipherText: string): string {
  if (!cipherText) return '';
  if (!cipherText.startsWith('enc:v1:')) return cipherText;
  try {
    const parts = cipherText.split(':');
    if (parts.length !== 5) return cipherText;
    const [, , ivHex, tagHex, dataHex] = parts;
    const key = deriveAesKey();
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(dataHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function signAdminSession(payload?: Record<string, unknown>): string {
  const now = Date.now();
  const body = {
    role: 'admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
    ...(payload || {}),
  };
  const encodedPayload = Buffer.from(JSON.stringify(body), 'utf8').toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', getRawSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyAdminSessionToken(token?: string | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return false;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return false;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getRawSecret())
      .update(encodedPayload)
      .digest('base64url');

    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return false;
    }

    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as { exp?: number; role?: string };

    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
