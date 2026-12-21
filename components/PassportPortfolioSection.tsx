'use client';

import React, { useState } from 'react';
import { translations } from '@/lib/i18n';
import { User, OutcomePortfolioItem, Contribution, OutcomeRecord, Language } from '@/lib/types';
import Image from 'next/image';
import {
  Shield,
  CheckCircle,
  ExternalLink,
  Share2,
  Award,
  Pencil,
  Trash2,
  Bot,
  Send,
  Key,
  Copy,
  Check,
  Unlink
} from 'lucide-react';
import { TelegramLoginButton } from './TelegramLoginButton';
import { formatPlatformIdentityStatus, getDisplayEmail } from '@/lib/utils/identityDisplay';

interface PassportPortfolioSectionProps {
  currentUser: User;
  portfolioItems: OutcomePortfolioItem[];
  contributions: Contribution[];
  outcomes: OutcomeRecord[];
  lang: Language;
  onRefresh: () => void;
}

export const PassportPortfolioSection: React.FC<PassportPortfolioSectionProps> = ({
  currentUser,
  portfolioItems,
  contributions,
  lang,
  onRefresh
}) => {
  const _t = translations[lang];
  const isRtl = lang === 'ar';

  const [activeSubTab, setActiveSubTab] = useState<'passport' | 'portfolio' | 'cards' | 'privacy'>('passport');
  const [selectedContributionId, setSelectedContributionId] = useState<string>(contributions[0]?.id || '');
  const [copiedNotification, setCopiedNotification] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit Passport Drawer State
  const [isEditingPassport, setIsEditingPassport] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState(currentUser.passport.displayName || currentUser.name);
  const [editBio, setEditBio] = useState(currentUser.passport.biography || '');
  const [editCollabPrefs, setEditCollabPrefs] = useState(currentUser.passport.collaborationPreferences || '');
  const [editSkills, setEditSkills] = useState(currentUser.passport.skills || []);
  const [newSkillName, setNewSkillName] = useState('');
  const [editPortfolioLinks, setEditPortfolioLinks] = useState<string[]>(currentUser.passport.portfolioLinks || []);
  const [newPortfolioUrl, setNewPortfolioUrl] = useState('');
  const [editIsPublic, setEditIsPublic] = useState(currentUser.passport.isPublic);

  // Real Identity Challenge / Unlink state (replaces synthetic ID fabrication)
  const [generatingPlatform, setGeneratingPlatform] = useState<'discord' | 'telegram' | null>(null);
  const [discordChallengeCode, setDiscordChallengeCode] = useState<string | null>(null);
  const [telegramChallengeCode, setTelegramChallengeCode] = useState<string | null>(null);
  const [copiedPlatformCode, setCopiedPlatformCode] = useState<'discord' | 'telegram' | null>(null);
  const [unlinkingPlatform, setUnlinkingPlatform] = useState<'discord' | 'telegram' | null>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setEditDisplayName(currentUser.passport.displayName || currentUser.name);
      setEditBio(currentUser.passport.biography || '');
      setEditCollabPrefs(currentUser.passport.collaborationPreferences || '');
      setEditSkills(currentUser.passport.skills || []);
      setEditPortfolioLinks(currentUser.passport.portfolioLinks || []);
      setEditIsPublic(currentUser.passport.isPublic);
    }, 0);
    return () => clearTimeout(timer);
  }, [currentUser]);

  const userPortfolio = portfolioItems.filter((p) => p.userId === currentUser.id);
  const effectiveContribId =
    selectedContributionId && contributions.some((c) => c.id === selectedContributionId)
      ? selectedContributionId
      : contributions[0]?.id || '';
  const selectedContribution = contributions.find((c) => c.id === effectiveContribId);

  const handleSavePassport = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'update_passport',
          payload: {
            userId: currentUser.id,
            passport: {
              displayName: editDisplayName.trim() || currentUser.name,
              biography: editBio.trim(),
              collaborationPreferences: editCollabPrefs.trim(),
              skills: editSkills,
              portfolioLinks: editPortfolioLinks,
              isPublic: editIsPublic
            }
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorBanner(data.error || (isRtl ? 'تعذر حفظ جواز السفر.' : 'Failed to update passport.'));
        return;
      }
      setIsEditingPassport(false);
      setCopiedNotification(isRtl ? 'تم حفظ تحديثات جواز السفر بنجاح.' : 'Passport details saved cleanly!');
      setTimeout(() => setCopiedNotification(null), 3000);
      onRefresh();
    } catch (err: any) {
      setErrorBanner(err?.message || 'Connection error saving passport.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdatePrivacy = async (field: keyof User['privacy'], val: boolean) => {
    setErrorBanner(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'update_privacy',
          payload: {
            userId: currentUser.id,
            privacy: { [field]: val }
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorBanner(data.error || (isRtl ? 'فشل تحديث إعدادات الخصوصية.' : 'Failed to update privacy settings.'));
        return;
      }
      onRefresh();
    } catch (err: any) {
      setErrorBanner(err?.message || 'Connection error updating privacy settings.');
    }
  };

  const handleGeneratePlatformChallenge = async (platform: 'discord' | 'telegram') => {
    setGeneratingPlatform(platform);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'create_identity_challenge',
          payload: { userId: currentUser.id, platform }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorBanner(data.error || (isRtl ? 'تعذر توليد كود الربط.' : 'Failed to generate identity challenge code.'));
        return;
      }
      if (platform === 'discord') {
        setDiscordChallengeCode(data.result.code);
      } else {
        setTelegramChallengeCode(data.result.code);
      }
      onRefresh();
    } catch (err: any) {
      setErrorBanner(err?.message || 'Network error generating challenge.');
    } finally {
      setGeneratingPlatform(null);
    }
  };

  const handleCopyCode = async (platform: 'discord' | 'telegram', text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedPlatformCode(platform);
        setTimeout(() => setCopiedPlatformCode(null), 2500);
      }
    } catch {
      // Clipboard blocked
    }
  };

  const handleUnlinkPlatform = async (platform: 'discord' | 'telegram') => {
    setUnlinkingPlatform(platform);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'unlink_platform',
          payload: { userId: currentUser.id, platform }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorBanner(data.error || (isRtl ? 'تعذر فك ربط المنصة.' : `Failed to unlink ${platform}.`));
        return;
      }
      setCopiedNotification(isRtl ? 'تم فك ربط الحساب بنجاح.' : `${platform} account unlinked cleanly.`);
      setTimeout(() => setCopiedNotification(null), 3000);
      onRefresh();
    } catch (err: any) {
      setErrorBanner(err?.message || `Connection error unlinking ${platform}.`);
    } finally {
      setUnlinkingPlatform(null);
    }
  };

  const handleCopyCardUrl = async () => {
    if (!effectiveContribId) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${origin}/c/${effectiveContribId}`);
        setCopiedNotification(isRtl ? 'تم نسخ رابط البطاقة المحمولة!' : 'Portable card URL copied to clipboard!');
        setTimeout(() => setCopiedNotification(null), 3000);
      }
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
      {/* Subnav */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveSubTab('passport')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'passport' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? 'جواز العضو المهني' : 'Member Passport'}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('portfolio')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'portfolio' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? `معرض المخرجات (${userPortfolio.length})` : `Outcome Portfolio (${userPortfolio.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('cards')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'cards' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? 'بطاقة المساهمة المحمولة (ALT-5)' : 'Portable Contribution Card (ALT-5)'}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('privacy')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'privacy' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isRtl ? 'الخصوصية وربط الهويات' : 'Privacy & Identity Linking'}
          </button>
        </div>

        {copiedNotification && (
          <span className="text-xs text-emerald-400 font-mono">{copiedNotification}</span>
        )}
      </div>

      {errorBanner && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-300 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} className="text-slate-400 hover:text-white px-1">
            ✕
          </button>
        </div>
      )}

      {/* SubTab 1: Member Passport */}
      {activeSubTab === 'passport' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditingPassport((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Pencil className="h-3.5 w-3.5 text-indigo-400" />
              <span>{isEditingPassport ? (isRtl ? 'إلغاء التعديل' : 'Cancel Edit') : (isRtl ? 'تعديل جواز السفر' : 'Edit Passport')}</span>
            </button>
            <a
              href={`/p/${currentUser.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/10 hover:bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-400 font-mono"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{isRtl ? 'عرض الجواز العام' : 'Public Passport'}</span>
            </a>
          </div>

          {isEditingPassport ? (
            <form onSubmit={handleSavePassport} className="rounded-xl border border-indigo-500/40 bg-slate-900/70 p-5 space-y-4">
              <h3 className="text-sm font-bold text-white">
                {isRtl ? 'تحديث بيانات جواز المساهم' : 'Edit Contributor Passport'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {isRtl ? 'الاسم المعروض' : 'Display Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {isRtl ? 'تفضيلات التعاون' : 'Collaboration Preferences'}
                  </label>
                  <input
                    type="text"
                    value={editCollabPrefs}
                    onChange={(e) => setEditCollabPrefs(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'النبذة التعريفية' : 'Biography'}
                </label>
                <textarea
                  rows={2}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-xs text-white"
                />
              </div>

              {/* Skills editor */}
              <div className="space-y-2">
                <label className="text-[11px] text-slate-300 block">
                  {isRtl ? 'المهارات المعلنة' : 'Declared Skills'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {editSkills.map((sk, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200">
                      <span>{sk.name}</span>
                      {!sk.verified && (
                        <button
                          type="button"
                          onClick={() => setEditSkills((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex gap-2 max-w-md">
                  <input
                    type="text"
                    value={newSkillName}
                    onChange={(e) => setNewSkillName(e.target.value)}
                    placeholder={isRtl ? 'أضف مهارة جديدة...' : 'Add skill (e.g., Rust, Smart Contracts)...'}
                    className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newSkillName.trim()) return;
                      setEditSkills((prev) => [...prev, { name: newSkillName.trim(), verified: false }]);
                      setNewSkillName('');
                    }}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700"
                  >
                    {isRtl ? '+ إضافة' : '+ Add Skill'}
                  </button>
                </div>
              </div>

              {/* Portfolio links editor */}
              <div className="space-y-2">
                <label className="text-[11px] text-slate-300 block">
                  {isRtl ? 'روابط الأعمال' : 'Portfolio References'}
                </label>
                <div className="space-y-1">
                  {editPortfolioLinks.map((url, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 text-xs bg-slate-950 px-3 py-1.5 rounded border border-slate-800">
                      <span className="truncate text-indigo-300">{url}</span>
                      <button
                        type="button"
                        onClick={() => setEditPortfolioLinks((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 max-w-md">
                  <input
                    type="url"
                    value={newPortfolioUrl}
                    onChange={(e) => setNewPortfolioUrl(e.target.value)}
                    placeholder="https://github.com/..."
                    className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newPortfolioUrl.trim()) return;
                      setEditPortfolioLinks((prev) => [...prev, newPortfolioUrl.trim()]);
                      setNewPortfolioUrl('');
                    }}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700"
                  >
                    {isRtl ? '+ رابط' : '+ Add Link'}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsPublic}
                  onChange={(e) => setEditIsPublic(e.target.checked)}
                />
                <span>{isRtl ? 'إتاحة صفحة جواز السفر العامة' : 'Make Public Passport Page Accessible'}</span>
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingPassport(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isSubmitting ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ جواز السفر' : 'Save Passport')}
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4 text-center">
                <div className="relative mx-auto h-20 w-20 overflow-hidden rounded-full border-2 border-indigo-500/50 bg-slate-800">
                  <Image
                    src={currentUser.avatar}
                    alt={currentUser.name}
                    fill
                    sizes="80px"
                    className="object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">{currentUser.passport.displayName}</h3>
                  {getDisplayEmail(currentUser.email) && (
                    <p className="text-xs text-indigo-400 font-mono mt-0.5">{getDisplayEmail(currentUser.email)}</p>
                  )}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{currentUser.passport.biography}</p>

                <div className="text-start pt-3 border-t border-slate-800 space-y-2 text-xs">
                  <span className="font-semibold text-slate-400 text-[11px] uppercase tracking-wider block">
                    {isRtl ? 'معرّفات المنصات الموثقة' : 'Verified Platform Identifiers'}
                  </span>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Discord:</span>
                    <span className={`font-mono ${currentUser.identities?.discordId ? 'text-indigo-400' : 'text-slate-500'}`}>
                      {formatPlatformIdentityStatus(currentUser.identities?.discordId, currentUser.identities?.discordUsername, lang).label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Telegram:</span>
                    <span className={`font-mono ${currentUser.identities?.telegramId ? 'text-sky-400' : 'text-slate-500'}`}>
                      {formatPlatformIdentityStatus(currentUser.identities?.telegramId, currentUser.identities?.telegramUsername, lang).label}
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-6">
                <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
                  <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    {isRtl ? 'تصنيف المهارات (الموثقة مقابل المعلنة ذاتياً)' : 'Skills Taxonomy (Verified vs Self-Declared)'}
                  </h4>
                  <p className="text-xs text-slate-400">
                    {isRtl
                      ? 'يفصل Community OS بوضوح بين المهارات المعلنة ذاتياً والأدلة الموثقة المستقلة من الأعمال الفعلية.'
                      : 'Community OS explicitly isolates self-declared abilities from independently verified outcome evidence.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {currentUser.passport.skills.map((skill, idx) => (
                      <div
                        key={idx}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                          skill.verified
                            ? 'border-emerald-600/40 bg-emerald-950/20 text-emerald-300'
                            : 'border-slate-700 bg-slate-800/60 text-slate-300'
                        }`}
                      >
                        {skill.verified ? (
                          <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                        )}
                        <span>{skill.name}</span>
                        {skill.verified && (
                          <span className="text-[10px] font-mono text-emerald-400">
                            ({skill.verifiedByCommunityId || (isRtl ? 'موثقة' : 'Verified')})
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-2">
                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                      {isRtl ? 'تفضيلات التعاون' : 'Collaboration Preferences'}
                    </span>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {currentUser.passport.collaborationPreferences}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-2">
                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                      {isRtl ? 'مراجع المعرض الخارجي' : 'Portfolio References'}
                    </span>
                    <div className="space-y-1.5">
                      {currentUser.passport.portfolioLinks.length === 0 ? (
                        <span className="text-xs text-slate-500">
                          {isRtl ? 'لم تُضف روابط بعد.' : 'No portfolio links added yet.'}
                        </span>
                      ) : (
                        currentUser.passport.portfolioLinks.map((link, idx) => (
                          <a
                            key={idx}
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 underline underline-offset-2"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>{link}</span>
                          </a>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SubTab 2: Outcome Portfolio */}
      {activeSubTab === 'portfolio' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-400">
            {isRtl
              ? 'يعرض معرض المخرجات المشاريع والتسليمات الموثقة عبر المجتمعات التي اختار العضو مشاركتها.'
              : 'Outcome Portfolio displays cross-community verified deliverables and projects that the member has selected to showcase.'}
          </p>

          {userPortfolio.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد عناصر منشورة في معرض المخرجات بعد.' : 'No verified outcome items published in your portfolio yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {userPortfolio.map((item) => (
                <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-indigo-400">{item.communityName}</span>
                    <span className="text-[11px] text-emerald-400 font-mono flex items-center gap-1">
                      <Shield className="h-3 w-3" />
                      <span>{isRtl ? 'موثق' : 'Verified'}</span>
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-white">{item.title}</h4>
                  <p className="text-xs text-slate-300">{item.roleDescription}</p>
                  <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {isRtl ? 'السجل:' : 'Record:'} {item.outcomeRecordId}
                    </span>
                    <span className="text-indigo-400">
                      {isRtl ? 'قابل للمشاركة العامة' : 'Publicly Shareable'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: Portable Contribution Card (ALT-5) */}
      {activeSubTab === 'cards' && (
        <div className="space-y-6">
          <p className="text-xs text-slate-400">
            {isRtl
              ? 'تسمح بطاقة المساهمة المحمولة بمشاركة إنجاز موثق محدد مع مجتمعات أخرى دون تسريب نقاشات الخادم الخاصة.'
              : 'A Portable Contribution Card enables sharing a single specific verified achievement with other communities without leaking private server discussions.'}
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            <select
              value={effectiveContribId}
              onChange={(e) => setSelectedContributionId(e.target.value)}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
            >
              {contributions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.id})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!effectiveContribId}
              onClick={handleCopyCardUrl}
              className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{isRtl ? 'نسخ رابط البطاقة المحمولة' : 'Share Portable Card URL'}</span>
            </button>
          </div>

          {selectedContribution ? (
            <div className="max-w-xl mx-auto rounded-xl border border-indigo-500/40 bg-gradient-to-br from-slate-900 via-indigo-950/20 to-slate-900 p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-indigo-800/40 pb-3">
                <div className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-indigo-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-white">
                    {isRtl ? 'بطاقة مساهمة موثقة' : 'Verified Contribution Card'}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded">
                  {selectedContribution.reviewStatus}
                </span>
              </div>

              <div>
                <h3 className="text-base font-bold text-white">{selectedContribution.title}</h3>
                <p className="mt-2 text-xs text-slate-300 leading-relaxed">{selectedContribution.description}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-900/60 p-3 rounded-lg border border-slate-800">
                <div>
                  <span className="text-[11px] text-slate-400 block">{isRtl ? 'المجتمع:' : 'Community:'}</span>
                  <span className="font-semibold text-white">{selectedContribution.communityId}</span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">{isRtl ? 'المراجع المعتمد:' : 'Verified By Reviewer:'}</span>
                  <span className="font-semibold text-indigo-300">{selectedContribution.reviewerId || (isRtl ? 'قيد الانتظار' : 'Pending')}</span>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
                <span>
                  {isRtl ? 'معرف السجل:' : 'Record ID:'} {selectedContribution.id}
                </span>
                <span>
                  {isRtl ? 'التاريخ:' : 'Date:'} {new Date(selectedContribution.submissionDate).toLocaleDateString()}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400 text-center py-8">
              {isRtl ? 'لم يتم اختيار أي مساهمة.' : 'No contribution selected.'}
            </div>
          )}
        </div>
      )}

      {/* SubTab 4: Privacy & Real Platform Identity Linking */}
      {activeSubTab === 'privacy' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              {isRtl ? 'ضوابط الخصوصية والموافقة الصريحة (User-4)' : 'Privacy and Consent Controls (User-4)'}
            </h4>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-900/60">
                <div>
                  <span className="text-xs font-semibold text-white block">
                    {isRtl ? 'عرض النبذة العامة' : 'Display Public Bio'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {isRtl ? 'إظهار السيرة الذاتية في جواز السفر العام' : 'Show biography on public member passport'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdatePrivacy('showBio', !currentUser.privacy.showBio)}
                  className={`px-3 py-1 text-xs rounded-md font-mono ${
                    currentUser.privacy.showBio ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {currentUser.privacy.showBio ? (isRtl ? 'مرئي' : 'Visible') : (isRtl ? 'مخفي' : 'Hidden')}
                </button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-900/60">
                <div>
                  <span className="text-xs font-semibold text-white block">
                    {isRtl ? 'وضع النتائج الموثقة فقط' : 'Verified Only Mode'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {isRtl ? 'إخفاء المهارات غير الموثقة من جواز السفر' : 'Hide unverified self-declared skills from passport'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdatePrivacy('showVerifiedOnly', !currentUser.privacy.showVerifiedOnly)}
                  className={`px-3 py-1 text-xs rounded-md font-mono ${
                    currentUser.privacy.showVerifiedOnly ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {currentUser.privacy.showVerifiedOnly ? (isRtl ? 'مفعل' : 'Enabled') : (isRtl ? 'معطل' : 'Disabled')}
                </button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-900/60">
                <div>
                  <span className="text-xs font-semibold text-white block">
                    {isRtl ? 'الاكتشاف عبر المجتمعات' : 'Cross-Community Discovery'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {isRtl ? 'السماح للمجتمعات الشريكة باكتشاف ملفك كخبير' : 'Allow partner communities to discover your expert profile'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleUpdatePrivacy('allowDiscovery', !currentUser.privacy.allowDiscovery)}
                  className={`px-3 py-1 text-xs rounded-md font-mono ${
                    currentUser.privacy.allowDiscovery ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {currentUser.privacy.allowDiscovery ? (isRtl ? 'مفعل' : 'Enabled') : (isRtl ? 'معطل' : 'Disabled')}
                </button>
              </div>
            </div>
          </div>

          {/* Verified Platform Identity Connections (Discord OAuth / Telegram OIDC + Bot Challenge Code) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              {isRtl ? 'ربط هويات المنصات الموثق (OAuth و Telegram OIDC ورمز البوت)' : 'Verified Platform Identity Connections'}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Discord */}
              <div className="p-4 rounded-lg border border-[#5865F2]/30 bg-slate-900/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Bot className="h-4 w-4 text-[#8ea1ff]" />
                    <span>{isRtl ? 'هوية ديسكورد (Discord)' : 'Discord Identity'}</span>
                  </span>
                  {currentUser.identities?.discordId && (
                    <span className="text-[11px] font-mono text-emerald-400">
                      {formatPlatformIdentityStatus(currentUser.identities.discordId, currentUser.identities.discordUsername, lang).label}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/discord/connect?mode=user&redirect=true&returnTo=${encodeURIComponent('/?tab=passport')}`}
                    target="_top"
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#5865F2] hover:bg-[#4956e0] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>
                      {currentUser.identities?.discordId
                        ? isRtl ? 'تبديل حساب Discord' : 'Re-link Discord OAuth'
                        : isRtl ? 'ربط عبر Discord OAuth' : 'Connect Discord OAuth'}
                    </span>
                  </a>
                  <button
                    type="button"
                    disabled={generatingPlatform === 'discord'}
                    onClick={() => handleGeneratePlatformChallenge('discord')}
                    className="inline-flex items-center gap-1 rounded-md border border-[#5865F2]/40 bg-[#5865F2]/10 px-3 py-1.5 text-xs font-semibold text-[#9aa8ff] hover:bg-[#5865F2]/20"
                  >
                    <Key className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'توليد كود البوت' : 'Bot /connect Code'}</span>
                  </button>
                  {currentUser.identities?.discordId && (
                    <button
                      type="button"
                      disabled={unlinkingPlatform === 'discord'}
                      onClick={() => handleUnlinkPlatform('discord')}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-800/40 bg-rose-950/30 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-950/60"
                    >
                      <Unlink className="h-3 w-3" />
                      <span>{isRtl ? 'فك الربط' : 'Unlink'}</span>
                    </button>
                  )}
                </div>
                {discordChallengeCode && (
                  <div className="rounded-lg border border-[#5865F2]/40 bg-slate-950 p-2.5 flex items-center justify-between gap-2 text-xs font-mono">
                    <code className="text-white">/connect code:{discordChallengeCode}</code>
                    <button
                      type="button"
                      onClick={() => handleCopyCode('discord', `/connect ${discordChallengeCode}`)}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200"
                    >
                      {copiedPlatformCode === 'discord' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedPlatformCode === 'discord' ? (isRtl ? 'نُسخ' : 'Copied') : (isRtl ? 'نسخ' : 'Copy')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Telegram */}
              <div className="p-4 rounded-lg border border-[#229ED9]/30 bg-slate-900/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Send className="h-4 w-4 text-[#54bbf0]" />
                    <span>{isRtl ? 'هوية تيلغرام (Telegram)' : 'Telegram Identity'}</span>
                  </span>
                  {currentUser.identities?.telegramId && (
                    <span className="text-[11px] font-mono text-sky-400">
                      {formatPlatformIdentityStatus(currentUser.identities.telegramId, currentUser.identities.telegramUsername, lang).label}
                    </span>
                  )}
                </div>
                <div className="space-y-2.5">
                  <TelegramLoginButton
                    mode="link"
                    size="small"
                    isRtl={isRtl}
                    returnTo="/?tab=passport"
                    onSuccess={() => onRefresh()}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingPlatform === 'telegram'}
                      onClick={() => handleGeneratePlatformChallenge('telegram')}
                      className="inline-flex items-center gap-1 rounded-md border border-[#229ED9]/40 bg-[#229ED9]/10 px-3 py-1.5 text-xs font-semibold text-[#5dc5f7] hover:bg-[#229ED9]/20"
                    >
                      <Key className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'توليد كود البوت' : 'Bot /connect Code'}</span>
                    </button>
                    {currentUser.identities?.telegramId && (
                      <button
                        type="button"
                        disabled={unlinkingPlatform === 'telegram'}
                        onClick={() => handleUnlinkPlatform('telegram')}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-800/40 bg-rose-950/30 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-950/60"
                      >
                        <Unlink className="h-3 w-3" />
                        <span>{isRtl ? 'فك الربط' : 'Unlink'}</span>
                      </button>
                    )}
                  </div>
                </div>
                {telegramChallengeCode && (
                  <div className="rounded-lg border border-[#229ED9]/40 bg-slate-950 p-2.5 flex items-center justify-between gap-2 text-xs font-mono">
                    <code className="text-white">/connect {telegramChallengeCode}</code>
                    <button
                      type="button"
                      onClick={() => handleCopyCode('telegram', `/connect ${telegramChallengeCode}`)}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200"
                    >
                      {copiedPlatformCode === 'telegram' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedPlatformCode === 'telegram' ? (isRtl ? 'نُسخ' : 'Copied') : (isRtl ? 'نسخ' : 'Copy')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
