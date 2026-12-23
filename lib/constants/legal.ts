// Community OS — Official Company Contact & Legal Policy Metadata (Single Source of Truth)

export const COMPANY_NAME = 'Community OS';
export const COMPANY_SUPPORT_EMAIL = 'ghazghazibahaeddin@gmail.com';
export const COMPANY_SUPPORT_MAILTO = `mailto:${COMPANY_SUPPORT_EMAIL}`;

export const CURRENT_PRIVACY_POLICY_VERSION = '2026-12-23';
export const CURRENT_TERMS_VERSION = '2026-12-23';
export const POLICY_LAST_UPDATED_LABEL_EN = 'December 23, 2026';
export const POLICY_LAST_UPDATED_LABEL_AR = '23 ديسمبر 2026';

export function buildSupportMailto(subject?: string): string {
  if (!subject) return COMPANY_SUPPORT_MAILTO;
  return `${COMPANY_SUPPORT_MAILTO}?subject=${encodeURIComponent(subject)}`;
}
