'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Community, Contribution, Language, PlanEntitlements, User } from '@/lib/types';
import { isValidHttpUrl } from '@/lib/services/validation';
import {
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Globe,
  Lock,
  Share2,
  ShieldCheck,
  User as UserIcon
} from 'lucide-react';

export default function PublicContributionCardPage() {
  const params = useParams();
  const router = useRouter();
  const contributionId = params?.contributionId as string;

  const [lang, setLang] = useState<Language>('en');
  const [viewer, setViewer] = useState<User | null>(null);
  const [contribution, setContribution] = useState<Contribution | null>(null);
  const [contributor, setContributor] = useState<User | null>(null);
  const [community, setCommunity] = useState<Community | null>(null);
  const [isPrivateCard, setIsPrivateCard] = useState(false);
  const [entitlements, setEntitlements] = useState<PlanEntitlements | null>(null);
  const [branding, setBranding] = useState<Community['branding'] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const isRtl = lang === 'ar';

  useEffect(() => {
    if (!contributionId) return;

    const fetchContribution = async () => {
      try {
        const res = await fetch(
          `/api/data?publicContributionId=${encodeURIComponent(contributionId)}`,
          {
            credentials: 'include',
            cache: 'no-store'
          }
        );
        if (res.status === 403) {
          setIsPrivateCard(true);
          return;
        }
        const json = (await res.json()) as any;
        if (json.success && json.data) {
          setViewer(json.data.authUser || null);
          setContribution(json.data.contribution || null);
          setContributor(json.data.contributor || null);
          setCommunity(json.data.community || null);
          setEntitlements(json.data.entitlements || null);
          setBranding(json.data.branding || null);
        }
      } catch (err) {
        console.error('Failed to load portable contribution card:', err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchContribution();
  }, [contributionId]);

  const handleShare = async () => {
    try {
      if (typeof window !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch (err) {
      console.warn('[PublicContributionCard] Clipboard unavailable:', err);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#070b14] text-white flex items-center justify-center">
        <div className="text-xs font-mono text-slate-400 flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-indigo-500 animate-ping" />
          <span>{isRtl ? 'جاري التحقق من بطاقة المساهمة...' : 'Verifying Portable Contribution Card...'}</span>
        </div>
      </div>
    );
  }

  const isAuthorizedViewer = Boolean(
    viewer &&
      contribution &&
      (viewer.id === contribution.memberId ||
        viewer.platformRole === 'platform_admin' ||
        community?.ownerId === viewer.id)
  );

  if (
    !contribution ||
    isPrivateCard ||
    ((contribution.reviewStatus !== 'verified' || contribution.sharingValidity === false) && !isAuthorizedViewer)
  ) {
    const privateState = isPrivateCard || Boolean(contribution);
    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="min-h-screen bg-[#070b14] text-white flex flex-col items-center justify-center p-4"
      >
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center space-y-4">
          <Lock className="mx-auto h-9 w-9 text-amber-400" />
          <h2 className="text-lg font-bold">
            {privateState
              ? isRtl
                ? 'بطاقة مساهمة خاصة أو قيد المراجعة'
                : 'Private or Unverified Contribution Card'
              : isRtl
                ? 'بطاقة المساهمة غير موجودة'
                : 'Contribution Card Not Found'}
          </h2>
          <p className="text-xs text-slate-400">
            {privateState
              ? isRtl
                ? 'المشاركة العامة متاحة فقط للمساهمات الموثقة التي يسمح صاحبها باكتشافها.'
                : 'Public portable cards are only accessible for verified contributions when public sharing is enabled.'
              : isRtl
                ? 'هذه البطاقة غير موجودة أو تم حذفها.'
                : 'This contribution record does not exist or has been removed.'}
          </p>
          <button
            type="button"
            onClick={() => router.push('/')}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            {isRtl ? 'العودة للمنصة' : 'Return to Community OS Hub'}
          </button>
        </div>
      </div>
    );
  }

  const safeEvidenceItems = (contribution.evidence || []).filter((e) => e.url && isValidHttpUrl(e.url));

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#070b14] text-slate-100 font-sans selection:bg-indigo-500 selection:text-white"
    >
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push('/')}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{isRtl ? 'العودة للمنصة' : 'Community OS Hub'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((p) => (p === 'en' ? 'ar' : 'en'))}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <Globe className="h-3.5 w-3.5 text-indigo-400" />
              <span>{lang === 'en' ? 'العربية' : 'English'}</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-all"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-mono">{isRtl ? 'تم النسخ!' : 'Copied Link!'}</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{isRtl ? 'مشاركة البطاقة' : 'Share Card'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 sm:p-8 backdrop-blur-sm space-y-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-mono uppercase bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded">
                <Award className="h-3.5 w-3.5" />
                <span>{isRtl ? 'بطاقة مساهمة محمولة' : 'Portable Contribution Card'}</span>
              </span>
              {community && <span className="text-xs font-mono text-slate-400">{community.name}</span>}
              <span className="text-[11px] font-mono text-slate-500">ID: {contribution.id}</span>
            </div>

            <h1 className="text-2xl font-bold text-white tracking-tight">{contribution.title}</h1>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 font-mono pt-1">
              <span className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                <span>
                  {contribution.submissionDate || contribution.createdAt
                    ? new Date(contribution.submissionDate || contribution.createdAt || '').toLocaleDateString()
                    : '—'}
                </span>
              </span>
              <span className="flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="capitalize">
                  {contribution.reviewStatus === 'verified' ? 'Verified' : contribution.reviewStatus}
                </span>
              </span>
              <span className="text-slate-300">
                2-Party Attestation:{' '}
                {contribution.firstPartyConfirmed && contribution.secondPartyConfirmed
                  ? 'Confirmed'
                  : 'Pending Second Party'}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 space-y-2">
            <span className="text-[11px] font-mono uppercase font-bold text-slate-400">
              {isRtl ? 'ملخص التسليم' : 'Deliverable Summary'}
            </span>
            <p className="text-sm text-slate-200 leading-relaxed">{contribution.description}</p>
          </div>

          {safeEvidenceItems.length > 0 && (
            <div className="p-4 rounded-xl border border-indigo-500/20 bg-indigo-950/20 space-y-2">
              <span className="text-[11px] font-mono uppercase font-bold text-indigo-300">
                {isRtl ? 'أدلة التحقق المرفقة' : 'Attached Verifiable Evidence'}
              </span>
              <div className="space-y-1.5">
                {safeEvidenceItems.map((ev) => (
                  <a
                    key={ev.id}
                    href={ev.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs text-indigo-400 hover:underline break-all"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span>{ev.url}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {contributor && (
            <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <Link
                href={`/p/${contributor.id}`}
                className="flex items-center gap-3 p-3 rounded-xl border border-slate-800 bg-slate-950 hover:border-indigo-500/50 transition-all"
              >
                <div className="h-10 w-10 rounded-lg bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center font-bold text-white text-sm">
                  {contributor.name.charAt(0)}
                </div>
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <UserIcon className="h-3.5 w-3.5 text-indigo-400" />
                    <span>{contributor.name}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {isRtl ? 'عرض جواز العضو الموثق →' : 'View Verified Member Passport →'}
                  </div>
                </div>
              </Link>

              <button
                type="button"
                onClick={() => router.push('/')}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition-all text-center"
              >
                {isRtl ? 'استكشاف Community OS' : 'Explore Community OS'}
              </button>
            </div>
          )}
        </div>
      </main>

      {!(entitlements?.showPoweredByBadge === false && branding?.hidePoweredByBadge) && (
        <footer className="border-t border-slate-800/80 bg-slate-950 py-6 text-center space-y-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-indigo-400 transition-colors font-mono"
          >
            <ShieldCheck className="h-4 w-4 text-indigo-400" />
            <span>
              Powered by <span className="font-bold text-white">Community OS</span>
            </span>
          </Link>
        </footer>
      )}
    </div>
  );
}
