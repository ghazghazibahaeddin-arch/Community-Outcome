// Community OS — Pro Outbound Signed Webhooks (HMAC-SHA256 + SSRF Protection)
import crypto from 'crypto';
import { getRuntimeEnv, CloudflareEnv } from '../env';

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // RFC6598 CGNAT
  /^2(2[4-9]|3\d|4\d|5[0-5])\./, // Multicast & reserved
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::$/,
  /^::1$/,
  /^\[::1?\]$/,
  /^::ffff:/i,
  /^\[::ffff:/i,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
  /^\[fc[0-9a-f]{2}:/i,
  /^\[fd[0-9a-f]{2}:/i,
  /^\[fe80:/i
];

function isObfuscatedNumericHost(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '');
  if (/^\d+$/.test(clean)) return true; // Decimal IPv4 integer (e.g. 2130706433)
  if (/^0x[0-9a-f]+$/i.test(clean)) return true; // Hex IPv4
  // Octal/hex dotted quad segments like 0177.0.0.1 or 0x7f.0.0.1
  const parts = clean.split('.');
  if (parts.length === 4 && parts.every((p) => /^(0x[0-9a-f]+|\d+)$/i.test(p))) {
    if (parts.some((p) => /^0x/i.test(p) || (p.length > 1 && p.startsWith('0')))) {
      return true;
    }
  }
  return false;
}

function isPrivateIpv4Octets(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function validateOutboundWebhookUrl(
  rawUrl: string,
  explicitEnv?: CloudflareEnv
): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Webhook URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid webhook URL format.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Webhook URL must not include embedded credentials.' };
  }

  const env = getRuntimeEnv(explicitEnv);
  const isProd = env.NODE_ENV === 'production';

  if (isProd && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Production outbound webhooks must use https:// URLs.' };
  }
  if (!isProd && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Webhook URL must use https:// or http://.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    PRIVATE_HOST_PATTERNS.some((re) => re.test(host)) ||
    isObfuscatedNumericHost(host) ||
    isPrivateIpv4Octets(host)
  ) {
    return {
      valid: false,
      error: 'Webhook URL cannot target localhost, loopback, link-local, or private network addresses.'
    };
  }

  // Catch IPv4-mapped hex IPv6 created by URL parser (e.g. ::ffff:7f00:1)
  const ipv4MappedHex = host.match(/^\[?::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]?$/i);
  if (ipv4MappedHex) {
    const hi = parseInt(ipv4MappedHex[1], 16);
    const lo = parseInt(ipv4MappedHex[2], 16);
    const mapped = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    if (isPrivateIpv4Octets(mapped)) {
      return {
        valid: false,
        error: 'Webhook URL cannot target private IPv4-mapped IPv6 addresses.'
      };
    }
  }

  return { valid: true, normalized: parsed.toString() };
}

function getSecretEncryptionKey(explicitEnv?: CloudflareEnv): Buffer | null {
  const env = getRuntimeEnv(explicitEnv);
  const pickString = (v: unknown): string => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const resolved =
    pickString(env.WEBHOOK_ENCRYPTION_KEY) ||
    pickString(env.SUPABASE_SECRET_KEY) ||
    pickString(env.WHOP_WEBHOOK_SECRET) ||
    pickString(env.DISCORD_CLIENT_SECRET);
  if (!resolved) {
    if (env.NODE_ENV === 'test') {
      return crypto.createHash('sha256').update('community-os-test-webhook-key').digest();
    }
    return null;
  }
  return crypto.createHash('sha256').update(resolved).digest();
}

export function encryptWebhookSecret(secret: string, explicitEnv?: CloudflareEnv): string {
  const key = getSecretEncryptionKey(explicitEnv);
  if (!key) {
    throw new Error('WEBHOOK_ENCRYPTION_KEY is not configured; cannot encrypt webhook secret.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${enc.toString('hex')}`;
}

export function decryptWebhookSecret(payload: string, explicitEnv?: CloudflareEnv): string | null {
  try {
    const [ivHex, tagHex, encHex] = payload.split('.');
    if (!ivHex || !tagHex || !encHex) return null;
    const key = getSecretEncryptionKey(explicitEnv);
    if (!key) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

export function signOutboundWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
}

export async function deliverSignedWebhook(params: {
  webhookId: string;
  url: string;
  encryptedOrPlainSecret: string;
  eventType: string;
  data: Record<string, any>;
  explicitEnv?: CloudflareEnv;
}): Promise<{ success: boolean; statusCode?: number; error?: string }> {
  const urlCheck = validateOutboundWebhookUrl(params.url, params.explicitEnv);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { success: false, error: urlCheck.error || 'Blocked unsafe webhook target' };
  }

  const looksEncrypted = /^[0-9a-f]{24}\.[0-9a-f]{32}\.[0-9a-f]+$/i.test(params.encryptedOrPlainSecret || '');
  let secret: string | null = null;
  if (looksEncrypted) {
    secret = decryptWebhookSecret(params.encryptedOrPlainSecret, params.explicitEnv);
    if (!secret) {
      return {
        success: false,
        error: 'Failed to decrypt webhook signing secret; delivery aborted.'
      };
    }
  } else {
    secret = params.encryptedOrPlainSecret;
  }
  if (!secret) {
    return { success: false, error: 'Missing webhook signing secret; delivery aborted.' };
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const payload = JSON.stringify({
    id: `evt_${Date.now()}`,
    event: params.eventType,
    timestamp,
    data: params.data
  });
  const sig = signOutboundWebhookPayload(secret, timestamp, payload);

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(urlCheck.normalized, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'X-CommunityOS-Event': params.eventType,
        'X-CommunityOS-Timestamp': timestamp,
        'X-CommunityOS-Signature': `t=${timestamp},v1=${sig}`,
        'User-Agent': 'CommunityOS-Webhooks/1.0'
      },
      body: payload,
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (res.status >= 300 && res.status < 400) {
      return {
        success: false,
        statusCode: res.status,
        error: `Blocked HTTP redirect (HTTP ${res.status}) to prevent unsafe target forwarding`
      };
    }
    return {
      success: res.ok,
      statusCode: res.status,
      error: res.ok ? undefined : `HTTP ${res.status}`
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.name === 'AbortError' ? 'Webhook delivery timeout (5s)' : err?.message || 'Delivery failed'
    };
  }
}
