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
  /^0\.0\.0\.0$/,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^\[::1\]$/,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i
];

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

  const env = getRuntimeEnv(explicitEnv);
  const isProd = env.NODE_ENV === 'production';

  if (isProd && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Production outbound webhooks must use https:// URLs.' };
  }
  if (!isProd && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Webhook URL must use https:// or http://.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    return {
      valid: false,
      error: 'Webhook URL cannot target localhost, loopback, link-local, or private network addresses.'
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

let warnedMissingWebhookEncryptionKey = false;

function getSecretEncryptionKey(explicitEnv?: CloudflareEnv): Buffer {
  const env = getRuntimeEnv(explicitEnv);
  const pickString = (v: unknown): string => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const resolved =
    pickString(env.WEBHOOK_ENCRYPTION_KEY) ||
    pickString(env.SUPABASE_SECRET_KEY) ||
    pickString(env.WHOP_WEBHOOK_SECRET) ||
    pickString(env.DISCORD_CLIENT_SECRET);
  if (!resolved && env.NODE_ENV === 'production' && !warnedMissingWebhookEncryptionKey) {
    warnedMissingWebhookEncryptionKey = true;
    console.warn(
      '[Security Warning] WEBHOOK_ENCRYPTION_KEY is not configured. Run `npm run secrets:rotate` and set WEBHOOK_ENCRYPTION_KEY via `wrangler secret put WEBHOOK_ENCRYPTION_KEY`.'
    );
  }
  const material = resolved || 'community-os-dev-webhook-key';
  return crypto.createHash('sha256').update(material).digest();
}

export function encryptWebhookSecret(secret: string, explicitEnv?: CloudflareEnv): string {
  const iv = crypto.randomBytes(12);
  const key = getSecretEncryptionKey(explicitEnv);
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

  const secret = params.encryptedOrPlainSecret.includes('.')
    ? decryptWebhookSecret(params.encryptedOrPlainSecret, params.explicitEnv) || params.encryptedOrPlainSecret
    : params.encryptedOrPlainSecret;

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
