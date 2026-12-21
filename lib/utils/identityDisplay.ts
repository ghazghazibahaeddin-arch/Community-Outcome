// Shared identity display helpers so synthetic internal emails (.local)
// and invalid/placeholder social handles (@tg_123, @discord_user, @12345, @Discord)
// are never rendered as real user contact info or usernames.

const SYNTHETIC_EMAIL_DOMAINS = [
  '@discord.local',
  '@telegram.local',
  '@communityos.local',
  '@community-os.local',
  '@placeholder.local'
];

const INVALID_HANDLES = new Set([
  'discord',
  'telegram',
  'discord_user',
  'telegram_user',
  'connected',
  'linked',
  'unknown',
  'none',
  'null',
  'undefined',
  'user',
  'member'
]);

/**
 * Returns true if the email address is an internal synthetic placeholder
 * generated for OAuth/Telegram-only accounts (never a deliverable mailbox).
 */
export function isSyntheticEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return true;
  if (SYNTHETIC_EMAIL_DOMAINS.some((domain) => clean.endsWith(domain))) return true;
  if (/\.local$/i.test(clean) || /\.invalid$/i.test(clean)) return true;
  return false;
}

/**
 * Returns a clean real email string, or null when the stored value is empty
 * or a synthetic internal placeholder.
 */
export function getDisplayEmail(email?: string | null): string | null {
  if (isSyntheticEmail(email)) return null;
  return String(email).trim();
}

/**
 * Returns a localized email label suitable for display in profiles and tables.
 */
export function formatDisplayEmail(email?: string | null, lang: 'en' | 'ar' = 'en'): string {
  const real = getDisplayEmail(email);
  if (real) return real;
  return lang === 'ar' ? 'بريد إلكتروني غير مضاف' : 'No email added';
}

/**
 * Checks whether a Telegram/Discord username is a real human-readable handle
 * (rejects empty values, pure numeric IDs, synthetic tg_/discord_ IDs, and placeholders).
 */
export function isValidSocialHandle(handle?: string | null): boolean {
  const clean = String(handle || '').trim().replace(/^@+/, '');
  if (!clean) return false;
  if (clean.length < 2 || clean.length > 64) return false;
  const lower = clean.toLowerCase();
  if (INVALID_HANDLES.has(lower)) return false;
  if (/^\d+$/.test(clean)) return false;
  if (/^(tg|telegram|discord|usr|user)[_-]?\d+$/i.test(clean)) return false;
  return true;
}

/**
 * Returns "@username" strictly when the stored handle is a real social username;
 * otherwise returns null so UI shows "Connected" / "Not Linked" cleanly without fake @handles.
 */
export function formatSocialHandle(handle?: string | null): string | null {
  if (!isValidSocialHandle(handle)) return null;
  const clean = String(handle).trim().replace(/^@+/, '');
  return `@${clean}`;
}

/**
 * Unified role labels for consistent display across Header, Member Workspace,
 * Owner Workspace, and Action Links in both English and Arabic.
 */
export function formatRoleLabel(role?: string | null, lang: 'en' | 'ar' = 'en'): string {
  const normalized = String(role || 'member').trim().toLowerCase();
  const labels: Record<string, { en: string; ar: string }> = {
    platform_admin: { en: 'Platform Admin', ar: 'مدير المنصة' },
    community_owner: { en: 'Owner', ar: 'مالك' },
    admin: { en: 'Admin', ar: 'مشرف' },
    moderator: { en: 'Moderator', ar: 'مراقب' },
    reviewer: { en: 'Reviewer', ar: 'مراجع' },
    task_manager: { en: 'Task Manager', ar: 'مدير المهام' },
    event_organizer: { en: 'Event Organizer', ar: 'منظم فعاليات' },
    expert: { en: 'Expert', ar: 'خبير' },
    member: { en: 'Member', ar: 'عضو' },
    guest: { en: 'Guest', ar: 'زائر' }
  };
  const match = labels[normalized];
  if (match) return lang === 'ar' ? match.ar : match.en;
  return lang === 'ar' ? 'عضو' : normalized.replace(/_/g, ' ');
}

/**
 * Unified platform link badge label: returns "@handle" when valid,
 * "Connected" / "متصل" when linked without a public handle,
 * or "Not Linked" / "غير مربوط" when no platform ID is linked.
 */
export function formatPlatformIdentityStatus(
  platformId?: string | null,
  username?: string | null,
  lang: 'en' | 'ar' = 'en'
): { linked: boolean; handle: string | null; label: string } {
  const linked = Boolean(platformId && String(platformId).trim());
  if (!linked) {
    return {
      linked: false,
      handle: null,
      label: lang === 'ar' ? 'غير مربوط' : 'Not Linked'
    };
  }
  const handle = formatSocialHandle(username);
  return {
    linked: true,
    handle,
    label: handle || (lang === 'ar' ? 'متصل' : 'Connected')
  };
}
