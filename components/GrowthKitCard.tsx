'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, Send, Share2 } from 'lucide-react';
import { Community, Language } from '@/lib/types';

interface GrowthKitCardProps {
  community: Community;
  lang: Language;
  verifiedOutcomesCount?: number;
  compact?: boolean;
}

export const GrowthKitCard: React.FC<GrowthKitCardProps> = ({
  community,
  lang,
  verifiedOutcomesCount = 0,
  compact = false
}) => {
  const isAr = lang === 'ar';
  const [shareUrl, setShareUrl] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const slugOrId = community.slug || community.id;
  const impactPath = `/impact/${slugOrId}`;
  const impactUrl = origin ? `${origin}${impactPath}` : impactPath;
  const badgeUrl = origin ? `${origin}/api/badge/${slugOrId}` : `/api/badge/${slugOrId}`;
  const badgeMarkdown = `[![${community.name} Verified Outcomes](${badgeUrl})](${impactUrl})`;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
      return;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) {
          setCopiedKey(key);
          setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
          return;
        }
      } catch {
        // fall through to manual message
      }
      setError(isAr ? 'تعذر النسخ التلقائي — انسخ الرابط يدوياً.' : 'Clipboard unavailable — copy manually.');
    }
  };

  const handleGenerateReferral = async () => {
    setIsGenerating(true);
    setError(null);
    setNeedsAuth(false);
    try {
      const res = await fetch('/api/referrals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: community.id, targetType: 'community' })
      });
      const json = (await res.json()) as any;
      if (res.status === 401) {
        setNeedsAuth(true);
        setError(isAr ? 'سجّل الدخول لتوليد رابط إحالة متتبّع.' : 'Sign in to create a tracked referral link.');
        return;
      }
      if (!res.ok || !json?.success || !json?.shareUrl) {
        setError(json?.error || (isAr ? 'تعذر توليد رابط الإحالة حالياً.' : 'Unable to create referral link right now.'));
        return;
      }
      setShareUrl(json.shareUrl);
      await copyText('ref', json.shareUrl);
    } catch (err: any) {
      setError(err?.message || (isAr ? 'خطأ في الاتصال أثناء توليد الرابط.' : 'Network error generating referral link.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const tgShareHref = `https://t.me/share/url?url=${encodeURIComponent(shareUrl || impactUrl)}&text=${encodeURIComponent(
    `${community.name} — ${verifiedOutcomesCount} verified outcomes on Community OS`
  )}`;
  const xShareHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    `${community.name} is tracking verified outcomes on Community OS.`
  )}&url=${encodeURIComponent(shareUrl || impactUrl)}`;

  return (
    <section
      dir={isAr ? 'rtl' : 'ltr'}
      className="rounded-xl border border-slate-800/80 bg-[#101724] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Share2 className="h-4 w-4 text-indigo-400" />
            <span>{isAr ? 'أدوات النمو والانتشار للمجتمع' : 'Community Growth & Share Kit'}</span>
          </h3>
          <p className="text-xs text-slate-400">
            {isAr
              ? 'شارك صفحة الأثر الموثّق، ولّد رابط إحالة متتبّعاً، وأضف شارة الأداء الحية في GitHub أو موقعك.'
              : 'Share your public impact report, generate tracked referral links, and embed a live GitHub README badge.'}
          </p>
        </div>
        <Link
          href={impactPath}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 hover:border-indigo-500/60 px-3 py-1.5 text-xs font-medium text-indigo-300 transition-colors whitespace-nowrap shrink-0"
        >
          <span>{isAr ? 'معاينة صفحة الأثر' : 'View Impact Page'}</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-800/60 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          <span>{error}</span>
          {needsAuth && (
            <Link
              href="/auth/login"
              className="rounded-md bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap"
            >
              {isAr ? 'تسجيل الدخول' : 'Sign in'}
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-2.5 sm:grid-cols-3">
        <button
          type="button"
          onClick={handleGenerateReferral}
          disabled={isGenerating}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
        >
          {copiedKey === 'ref' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>
            {isGenerating
              ? isAr
                ? 'جاري التوليد…'
                : 'Creating…'
              : copiedKey === 'ref'
              ? isAr
                ? 'تم نسخ رابط الإحالة'
                : 'Referral Copied'
              : isAr
              ? 'رابط إحالة متتبّع'
              : 'Copy Referral Link'}
          </span>
        </button>

        <a
          href={tgShareHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 hover:border-sky-500/60 px-3.5 py-2.5 text-xs font-semibold text-sky-300 transition-colors whitespace-nowrap"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{isAr ? 'مشاركة في تيليغرام' : 'Share on Telegram'}</span>
        </a>

        <a
          href={xShareHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 hover:border-slate-500 px-3.5 py-2.5 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{isAr ? 'مشاركة على X' : 'Share on X'}</span>
        </a>
      </div>

      {shareUrl && (
        <div className="rounded-lg border border-slate-800 bg-[#0a0e17] px-3 py-2 text-[11px] font-mono text-emerald-300 truncate">
          {shareUrl}
        </div>
      )}

      {!compact && (
        <div className="space-y-2 pt-2 border-t border-slate-800/70">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              {isAr ? 'شارة README الحية (SVG)' : 'Live README Badge (SVG)'}
            </span>
            <button
              type="button"
              onClick={() => copyText('badge', badgeMarkdown)}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              {copiedKey === 'badge' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'badge' ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ Markdown' : 'Copy Markdown'}</span>
            </button>
          </div>
          <code className="block rounded-lg border border-slate-800 bg-[#0a0e17] p-2.5 text-[11px] font-mono text-slate-400 break-all">
            {badgeMarkdown}
          </code>
        </div>
      )}
    </section>
  );
};
