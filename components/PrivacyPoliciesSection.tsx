'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Language, SupportTicket, SupportTicketCategory, User } from '@/lib/types';
import {
  COMPANY_SUPPORT_EMAIL,
  CURRENT_PRIVACY_POLICY_VERSION,
  CURRENT_TERMS_VERSION,
  POLICY_LAST_UPDATED_LABEL_AR,
  POLICY_LAST_UPDATED_LABEL_EN,
  buildSupportMailto
} from '@/lib/constants/legal';
import {
  Shield,
  Lock,
  Scale,
  CreditCard,
  Bot,
  Send,
  Download,
  CheckCircle2,
  AlertCircle,
  Eye,
  FileText,
  Mail,
  Bug,
  Copy,
  Check,
  Trash2,
  AlertTriangle,
  MessageSquare,
  ExternalLink
} from 'lucide-react';

export type LegalTab = 'privacy' | 'terms' | 'support';

interface PrivacyPoliciesSectionProps {
  currentUser?: User | null;
  lang: Language;
  onRefresh?: () => void;
  defaultTab?: LegalTab;
  onSignOut?: () => void;
}

export const PrivacyPoliciesSection: React.FC<PrivacyPoliciesSectionProps> = ({
  currentUser,
  lang,
  onRefresh,
  defaultTab = 'privacy',
  onSignOut
}) => {
  const isRtl = lang === 'ar';
  const [activeTab, setActiveTab] = useState<LegalTab>(defaultTab);

  // Full 10 granular privacy toggles matching PrivacySettings
  const [privacyState, setPrivacyState] = useState({
    showBio: currentUser?.privacy?.showBio ?? true,
    showSkills: currentUser?.privacy?.showSkills ?? true,
    showVerifiedOnly: currentUser?.privacy?.showVerifiedOnly ?? false,
    allowDiscovery: currentUser?.privacy?.allowDiscovery ?? true,
    allowCrossCommunitySharing: currentUser?.privacy?.allowCrossCommunitySharing ?? false,
    showPortfolio: currentUser?.privacy?.showPortfolio ?? true,
    showCommunities: currentUser?.privacy?.showCommunities ?? true,
    showActivity: currentUser?.privacy?.showActivity ?? true,
    showContact: currentUser?.privacy?.showContact ?? true,
    showRecap: currentUser?.privacy?.showRecap ?? true
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isAcceptingPolicy, setIsAcceptingPolicy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Inline permanent account deletion confirmation (real DELETE API)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  // Real persisted Support / Bug Report / Repair Request form
  const [ticketName, setTicketName] = useState(currentUser?.name || '');
  const [ticketEmail, setTicketEmail] = useState(
    currentUser?.email && !currentUser.email.endsWith('.local') ? currentUser.email : ''
  );
  const [ticketCategory, setTicketCategory] = useState<SupportTicketCategory>('bug');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [ticketFeedback, setTicketFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    refCode?: string;
    mailtoFallback?: string;
  } | null>(null);
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      setActiveTab(defaultTab);
    }, 0);
    return () => clearTimeout(t);
  }, [defaultTab]);

  const privacyFingerprint = currentUser?.privacy ? JSON.stringify(currentUser.privacy) : '';
  useEffect(() => {
    if (!currentUser?.privacy) return;
    const p = currentUser.privacy;
    const t = setTimeout(() => {
      setPrivacyState({
        showBio: p.showBio ?? true,
        showSkills: p.showSkills ?? true,
        showVerifiedOnly: p.showVerifiedOnly ?? false,
        allowDiscovery: p.allowDiscovery ?? true,
        allowCrossCommunitySharing: p.allowCrossCommunitySharing ?? false,
        showPortfolio: p.showPortfolio ?? true,
        showCommunities: p.showCommunities ?? true,
        showActivity: p.showActivity ?? true,
        showContact: p.showContact ?? true,
        showRecap: p.showRecap ?? true
      });
      if (currentUser.name) setTicketName((prev) => prev || currentUser.name);
      if (currentUser.email && !currentUser.email.endsWith('.local')) {
        setTicketEmail((prev) => prev || currentUser.email);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [currentUser, privacyFingerprint]);

  const loadMyTickets = useCallback(async () => {
    if (!currentUser) {
      setMyTickets([]);
      return;
    }
    try {
      const res = await fetch('/api/support', { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.tickets)) {
        setMyTickets(data.tickets);
      }
    } catch {
      // ignore transient network failure
    }
  }, [currentUser]);

  useEffect(() => {
    if (activeTab !== 'support' || !currentUser) return;
    let active = true;
    fetch('/api/support', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.success && Array.isArray(data.tickets)) {
          setMyTickets(data.tickets);
        }
      })
      .catch(() => {
        // ignore transient network failure
      });
    return () => {
      active = false;
    };
  }, [activeTab, currentUser]);

  const hasAcceptedCurrent =
    currentUser?.policyConsent?.privacyVersion === CURRENT_PRIVACY_POLICY_VERSION &&
    currentUser?.policyConsent?.termsVersion === CURRENT_TERMS_VERSION;

  const handleSavePrivacy = async () => {
    if (!currentUser) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'update_privacy',
          payload: {
            userId: currentUser.id,
            privacy: privacyState
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || 'Failed to save privacy preferences.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: isRtl
          ? 'تم حفظ إعدادات الخصوصية التفصيلية بنجاح.'
          : 'All granular privacy preferences saved cleanly.'
      });
      onRefresh?.();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error saving preferences.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAcceptPolicies = async () => {
    if (!currentUser) return;
    setIsAcceptingPolicy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'accept_policies',
          payload: { source: 'privacy_page' }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || 'Failed to record consent.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: isRtl
          ? `تم توثيق موافقتك على سياسة الخصوصية والشروط (الإصدار ${CURRENT_PRIVACY_POLICY_VERSION}).`
          : `Policy consent recorded (v${CURRENT_PRIVACY_POLICY_VERSION}).`
      });
      onRefresh?.();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error recording consent.' });
    } finally {
      setIsAcceptingPolicy(false);
    }
  };

  const handleDownloadMyData = async () => {
    if (!currentUser || typeof window === 'undefined') return;
    setIsExporting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'export_my_data', payload: {} })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.result) {
        setFeedback({
          type: 'error',
          text: data.error || (isRtl ? 'فشل تصدير البيانات من الخادم.' : 'Failed to export personal data.')
        });
        return;
      }
      const blob = new Blob([JSON.stringify(data.result, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `community-os-data-${currentUser.id}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'success',
        text: isRtl ? 'تم تنزيل سجل بياناتك الكامل بنجاح (شاملاً سجل الموافقة والتذاكر).' : 'Full personal data archive exported cleanly.'
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isRtl ? 'تعذر تصدير البيانات.' : 'Network error exporting data.')
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim() !== 'DELETE') {
      setFeedback({
        type: 'error',
        text: isRtl ? 'اكتب DELETE بالحروف الكبيرة لتأكيد حذف الحساب.' : 'Type DELETE in uppercase to confirm account deletion.'
      });
      return;
    }
    setIsDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'delete_account',
          payload: { confirmationText: deleteConfirmText.trim() }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || 'Failed to delete account.' });
        return;
      }
      if (onSignOut) {
        onSignOut();
      } else if (typeof window !== 'undefined') {
        window.location.href = '/';
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error deleting account.' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard?.writeText(COMPANY_SUPPORT_EMAIL);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // ignore clipboard refusal
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketFeedback(null);
    setIsSubmittingTicket(true);
    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: ticketName.trim() || undefined,
          email: ticketEmail.trim(),
          category: ticketCategory,
          subject: ticketSubject.trim(),
          message: ticketMessage.trim(),
          pageUrl: typeof window !== 'undefined' ? window.location.href : undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTicketFeedback({
          type: 'error',
          text: data.error || (isRtl ? 'تعذر إرسال الطلب.' : 'Could not submit request.')
        });
        return;
      }
      const refCode: string = data.ticket?.referenceCode || '';
      const emailSent = Boolean(data.ticket?.emailDelivered);
      setTicketFeedback({
        type: 'success',
        refCode,
        mailtoFallback: data.mailtoFallback,
        text: isRtl
          ? emailSent
            ? `تم حفظ طلبك برقم مرجعي ${refCode} وإرساله مباشرة إلى ${COMPANY_SUPPORT_EMAIL}.`
            : `تم حفظ طلبك برقم مرجعي ${refCode} في سجل الدعم. يمكنك أيضاً إرسال نسخة فورية عبر بريدك إلى ${COMPANY_SUPPORT_EMAIL}.`
          : emailSent
            ? `Request saved (${refCode}) and emailed to ${COMPANY_SUPPORT_EMAIL}.`
            : `Request saved (${refCode}). You can also send a direct email copy to ${COMPANY_SUPPORT_EMAIL}.`
      });
      setTicketSubject('');
      setTicketMessage('');
      if (currentUser) loadMyTickets();
    } catch (err: any) {
      setTicketFeedback({
        type: 'error',
        text: err?.message || (isRtl ? 'خطأ بالاتصال بالخادم.' : 'Network error submitting request.')
      });
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  const toggleItems: {
    key: keyof typeof privacyState;
    titleEn: string;
    titleAr: string;
    descEn: string;
    descAr: string;
  }[] = [
    {
      key: 'showBio',
      titleEn: 'Show Collaboration Bio on Public Passport',
      titleAr: 'إظهار النبذة المهنية في جواز المهارات العام',
      descEn: 'Controls whether visitors viewing /p/[your-id] can see your biography.',
      descAr: 'يتحكم في إمكانية رؤية الزوار لنبذتك عند فتح رابط ملفك العام.'
    },
    {
      key: 'showSkills',
      titleEn: 'Display Skills List Publicly',
      titleAr: 'عرض قائمة المهارات للعامة',
      descEn: 'Allows communities to discover your verified and self-declared skills.',
      descAr: 'يسمح للمجتمعات والزملاء بمشاهدة مهاراتك.'
    },
    {
      key: 'showVerifiedOnly',
      titleEn: 'Verified Skills Only Mode',
      titleAr: 'إظهار المهارات الموثقة فقط',
      descEn: 'Hides self-declared skills from public view and shows peer-reviewed skills only.',
      descAr: 'يخفي المهارات غير الموثقة ويعرض فقط المهارات المعتمدة بمراجعة الأقران.'
    },
    {
      key: 'allowDiscovery',
      titleEn: 'Allow Member Directory Discovery',
      titleAr: 'السماح بالظهور في دليل الأعضاء',
      descEn: 'Lets community owners match your skills to open NeedSignal requests.',
      descAr: 'يتيح لأصحاب المجتمعات مطابقة مهاراتك مع طلبات المساعدة المفتوحة.'
    },
    {
      key: 'allowCrossCommunitySharing',
      titleEn: 'Portable Outcomes Across Communities',
      titleAr: 'مشاركة السجل المحمول عبر المجتمعات',
      descEn: 'Explicit opt-in required before verified achievements appear in other groups.',
      descAr: 'موافقة صريحة مطلوبة قبل مشاركة إنجازاتك الموثقة مع مجتمعات أخرى.'
    },
    {
      key: 'showPortfolio',
      titleEn: 'Show Outcome Portfolio Items',
      titleAr: 'إظهار أعمال وسجل الإنجازات',
      descEn: 'Controls visibility of your portfolio section on public Passport & Achievement Card.',
      descAr: 'يتحكم بظهور معرض أعمالك في الجواز العام وبطاقة الإنجازات.'
    },
    {
      key: 'showCommunities',
      titleEn: 'Show Joined Communities Count & List',
      titleAr: 'إظهار قائمة المجتمعات المنضم إليها',
      descEn: 'Hides your public community affiliations when disabled.',
      descAr: 'يخفي انتماءاتك للمجتمعات عن الزوار عند الإيقاف.'
    },
    {
      key: 'showActivity',
      titleEn: 'Show Public Activity & Streaks',
      titleAr: 'إظهار النشاط والسلاسل اليومية',
      descEn: 'Controls display of activity summaries and contribution momentum.',
      descAr: 'يتحكم بظهور ملخصات النشاط والمساهمات العامة.'
    },
    {
      key: 'showContact',
      titleEn: 'Show Public Handles & Contact Links',
      titleAr: 'إظهار المعرفات وروابط التواصل',
      descEn: 'Controls visibility of linked handles and portfolio links on your public profile.',
      descAr: 'يتحكم بظهور روابط التواصل والمعرفات في ملفك العام.'
    },
    {
      key: 'showRecap',
      titleEn: 'Allow Public Weekly Recap (/recap/[id])',
      titleAr: 'السماح بصفحة الملخص الأسبوعي العامة (/recap/[id])',
      descEn: 'When off, your public weekly recap link returns private/hidden status.',
      descAr: 'عند الإيقاف يُغلق رابط ملخصك الأسبوعي أمام الزوار.'
    }
  ];

  const categoryLabels: Record<SupportTicketCategory, { en: string; ar: string }> = {
    bug: { en: 'Bug / Software Error', ar: 'خطأ برمجي / خلل تقني' },
    repair: { en: 'Account / Bot Repair', ar: 'إصلاح حساب أو ربط بوت' },
    question: { en: 'General Question', ar: 'سؤال عام' },
    privacy: { en: 'Privacy & Data Request', ar: 'طلب خصوصية / بيانات' },
    billing: { en: 'Billing & Whop Subscription', ar: 'الفوترة والاشتراك (Whop)' },
    abuse: { en: 'Security / Abuse Report', ar: 'بلاغ أمني / إساءة استخدام' }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      {/* Header */}
      <div className="border-b border-slate-800 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{isRtl ? 'الثقة والحوكمة القانونية' : 'Trust, Compliance & Platform Governance'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">v{CURRENT_PRIVACY_POLICY_VERSION}</span>
            <span aria-hidden="true">·</span>
            <span>{isRtl ? POLICY_LAST_UPDATED_LABEL_AR : POLICY_LAST_UPDATED_LABEL_EN}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {isRtl ? 'سياسة الخصوصية والشروط والدعم الرسمي' : 'Privacy Policy, Terms & Official Support'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 max-w-3xl leading-relaxed">
            {isRtl
              ? 'إدارة فعلية لخصوصيتك وموافقتك القانونية وتصدير بياناتك وحذف حسابك، مع قناة دعم رسمية مباشرة للبلاغات والأخطاء البرمجية.'
              : 'Live consent tracking, full data rights (export & deletion), clear billing/bot policies, and direct bug-report routing.'}
          </p>
        </div>

        {/* Official Company Contact Email Strip */}
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3.5 flex items-center gap-3 shrink-0">
          <Mail className="h-5 w-5 text-indigo-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">
              {isRtl ? 'بريد الشركة والإصلاح والأخطاء البرمجية' : 'Company, Repairs & Bug Reports'}
            </div>
            <a
              href={buildSupportMailto('Community OS Inquiry')}
              className="text-xs font-mono font-semibold text-white hover:text-indigo-300 transition-colors break-all"
            >
              {COMPANY_SUPPORT_EMAIL}
            </a>
          </div>
          <button
            type="button"
            onClick={handleCopyEmail}
            title={isRtl ? 'نسخ البريد' : 'Copy email'}
            className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white transition-colors shrink-0"
          >
            {copiedEmail ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        {(
          [
            { id: 'privacy', icon: Shield, en: 'Privacy & Data Rights', ar: 'الخصوصية وحقوق البيانات' },
            { id: 'terms', icon: Scale, en: 'Terms & Billing Policies', ar: 'الشروط وسياسة الدفع' },
            { id: 'support', icon: Bug, en: 'Support & Bug Reports', ar: 'الدعم وبلاغات الأخطاء' }
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white hover:border-slate-700'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{isRtl ? tab.ar : tab.en}</span>
            </button>
          );
        })}
        <div className="flex-1" />
        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
          <Link href="/privacy" className="hover:text-emerald-300">/privacy</Link>
          <Link href="/terms" className="hover:text-emerald-300">/terms</Link>
          <Link href="/support" className="hover:text-emerald-300">/support</Link>
        </div>
      </div>

      {/* TAB 1: PRIVACY & DATA RIGHTS */}
      {activeTab === 'privacy' && (
        <div className="space-y-8">
          {/* Live Consent & Rights Controls */}
          {currentUser && (
            <section className="rounded-2xl border border-indigo-500/30 bg-slate-900/40 p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <Eye className="h-4 w-4 text-indigo-400" />
                    <span>{isRtl ? 'التحكم المباشر بخصوصيتك وسجل الموافقة' : 'Your Live Privacy & Consent Controls'}</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {hasAcceptedCurrent ? (
                      <span className="text-emerald-300">
                        {isRtl
                          ? `موافقة موثقة على الإصدار ${CURRENT_PRIVACY_POLICY_VERSION} بتاريخ ${new Date(currentUser.policyConsent!.acceptedAt).toLocaleDateString('ar')}`
                          : `Accepted v${CURRENT_PRIVACY_POLICY_VERSION} on ${new Date(currentUser.policyConsent!.acceptedAt).toLocaleDateString('en-US')}`}
                      </span>
                    ) : (
                      <span>
                        {isRtl
                          ? `لم يتم توثيق موافقتك على الإصدار الحالي (${CURRENT_PRIVACY_POLICY_VERSION}) بعد.`
                          : `Consent not yet recorded for the current version (v${CURRENT_PRIVACY_POLICY_VERSION}).`}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!hasAcceptedCurrent && (
                    <button
                      type="button"
                      disabled={isAcceptingPolicy}
                      onClick={handleAcceptPolicies}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500 transition-colors disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{isAcceptingPolicy ? (isRtl ? 'جاري التوثيق...' : 'Recording...') : (isRtl ? 'أوافق على السياسة والشروط' : 'Accept Current Policies')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={handleDownloadMyData}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs font-semibold text-slate-200 hover:text-white transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{isExporting ? (isRtl ? 'جاري التصدير...' : 'Exporting...') : (isRtl ? 'تنزيل بياناتي (JSON)' : 'Export My Data (JSON)')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSavePrivacy}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>{isSaving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ التفضيلات' : 'Save Privacy Settings')}</span>
                  </button>
                </div>
              </div>

              {feedback && (
                <div
                  className={`rounded-lg border p-3 text-xs flex items-center gap-2 ${
                    feedback.type === 'success'
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                      : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              <div className="divide-y divide-slate-800/80 grid grid-cols-1 md:grid-cols-2 md:gap-x-8 md:divide-y-0">
                {toggleItems.map((item) => {
                  const checked = privacyState[item.key];
                  return (
                    <label
                      key={item.key}
                      className="py-3.5 border-b border-slate-800/70 flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {isRtl ? item.titleAr : item.titleEn}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {isRtl ? item.descAr : item.descEn}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setPrivacyState((prev) => ({ ...prev, [item.key]: e.target.checked }))
                        }
                        className="h-5 w-5 rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500 shrink-0"
                      />
                    </label>
                  );
                })}
              </div>

              {/* Real Account Deletion Flow */}
              <div className="pt-4 border-t border-slate-800 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-400">
                    {isRtl
                      ? 'حق الحذف الكامل: يمكنك حذف حسابك وجميع جلساتك وفصل حسابات ديسكورد وتيلغرام فوراً.'
                      : 'Right to erasure: permanently delete your account, revoke sessions, and unlink social accounts immediately.'}
                  </div>
                  {!showDeleteConfirm && (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/20 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'حذف حسابي نهائياً' : 'Delete My Account'}</span>
                    </button>
                  )}
                </div>

                {showDeleteConfirm && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-950/25 p-4 space-y-3 text-xs">
                    <div className="flex items-start gap-2 text-rose-200">
                      <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>
                        {isRtl
                          ? 'إجراء نهائي لا يمكن التراجع عنه. اكتب كلمة DELETE للتأكيد.'
                          : 'This action is permanent and cannot be undone. Type DELETE to confirm.'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        placeholder="DELETE"
                        className="rounded-md border border-rose-700/50 bg-slate-950 px-2.5 py-1.5 text-xs text-white font-mono w-32"
                      />
                      <button
                        type="button"
                        disabled={isDeleting || deleteConfirmText.trim() !== 'DELETE'}
                        onClick={handleDeleteAccount}
                        className="rounded-md bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {isDeleting ? (isRtl ? 'جاري الحذف...' : 'Deleting...') : (isRtl ? 'تأكيد الحذف النهائي' : 'Confirm Permanent Deletion')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteConfirm(false);
                          setDeleteConfirmText('');
                        }}
                        className="rounded-md px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
                      >
                        {isRtl ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <article className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Shield className="h-5 w-5 text-emerald-400 shrink-0" />
                <h2 className="text-base font-bold text-white">
                  {isRtl ? '1. جمع البيانات وصلاحيات البوتات' : '1. Data Collection & Bot Permissions'}
                </h2>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <Bot className="h-4 w-4 text-[#9aa8ff] shrink-0 mt-0.5" />
                  <span>
                    <strong>Discord:</strong>{' '}
                    {isRtl
                      ? 'تسجيل الدخول يطلب فقط (identify, email). بوت الخادم يتفاعل فقط مع أوامر Slash والأزرار الرسمية — لا نقرأ رسائل المحادثات العامة أو الخاصة.'
                      : 'OAuth uses identify and email scopes only. The bot responds strictly to invoked slash commands and button interactions — casual chat or private DMs are never harvested.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Send className="h-4 w-4 text-[#5dc5f7] shrink-0 mt-0.5" />
                  <span>
                    <strong>Telegram:</strong>{' '}
                    {isRtl
                      ? 'تسجيل الدخول عبر Telegram OpenID Connect (OIDC/JWKS) يشارك المعرف العام والاسم فقط دون أرقام هواتف أو كلمات مرور. في وضع الخصوصية الأساسية لا يُقرأ إلا الأوامر المباشرة.'
                      : 'Telegram OIDC shares only public ID, name, and username — never phone numbers or passwords. Casual group chatter is never stored.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>{isRtl ? 'العزل وفك الربط:' : 'Strict Tenant Isolation:'}</strong>{' '}
                    {isRtl
                      ? 'بيانات كل مجموعة تيلغرام وكل خادم ديسكورد معزولة تماماً، ولا نبيع بياناتك لأي طرف ثالث. يمكنك فك الربط أو تصدير بياناتك أو حذف حسابك في أي وقت.'
                      : 'Every Telegram group and Discord server is isolated. Personal data is never sold. You can unlink, export, or delete your account anytime.'}
                  </span>
                </li>
              </ul>
            </article>

            <article className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <FileText className="h-5 w-5 text-sky-400 shrink-0" />
                <h2 className="text-base font-bold text-white">
                  {isRtl ? '2. الأمان، الجلسات، وجهات الاتصال الرسمية' : '2. Security, Sessions & Data Controller Contact'}
                </h2>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  <strong>{isRtl ? 'الجلسات الآمنة:' : 'HttpOnly Cookie Sessions:'}</strong>{' '}
                  {isRtl
                    ? 'تُحفظ رموز الجلسة في ملف تعريف ارتباط HttpOnly آمن (SameSite=Lax) ومشفرة التجزئة في قاعدة البيانات.'
                    : 'Sessions are stored strictly in HttpOnly SameSite=Lax cookies and hashed server-side.'}
                </li>
                <li>
                  <strong>{isRtl ? 'التحقق التشفيري:' : 'Webhook Cryptography:'}</strong>{' '}
                  {isRtl
                    ? 'ديسكورد محمي بتوقيع Ed25519، وتيلغرام برمز X-Telegram-Bot-Api-Secret-Token، ومدفوعات Whop بتوقيع HMAC.'
                    : 'Discord verifies Ed25519 signatures, Telegram enforces secret token headers, and Whop billing verifies HMAC signatures.'}
                </li>
                <li>
                  <strong>{isRtl ? 'مسؤول الخصوصية وطلبات البيانات:' : 'Privacy & Data Rights Contact:'}</strong>{' '}
                  <a href={buildSupportMailto('Privacy & Data Request')} className="font-mono text-indigo-300 hover:underline">
                    {COMPANY_SUPPORT_EMAIL}
                  </a>
                </li>
              </ul>
            </article>
          </div>
        </div>
      )}

      {/* TAB 2: TERMS OF SERVICE & BILLING POLICIES */}
      {activeTab === 'terms' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <article className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Scale className="h-5 w-5 text-amber-400 shrink-0" />
              <h2 className="text-base font-bold text-white">
                {isRtl ? '1. شروط الاستخدام والحوكمة' : '1. Terms of Service & Governance'}
              </h2>
            </div>
            <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
              <li>
                <strong>{isRtl ? 'قاعدة الصمت ≠ موافقة:' : 'Silence != Consent:'}</strong>{' '}
                {isRtl
                  ? 'لا يُعتمد أي إنجاز أو مهارة تلقائياً بمرور الوقت؛ يجب اعتماد مراجع مخوّل أو تأكيد متبادل بدليل قابل للفحص.'
                  : 'Outcomes and skills never auto-approve on silence. Explicit attestation or reviewer approval with inspectable evidence is required.'}
              </li>
              <li>
                <strong>{isRtl ? 'الاستخدام المقبول:' : 'Acceptable Use:'}</strong>{' '}
                {isRtl
                  ? 'يُحظر الإزعاج عبر أوامر البوتات (Spam)، انتحال الهويات أو الصلاحيات الإدارية، أو رفع روابط ضارة في أدلة المساهمات.'
                  : 'Command spamming, identity/role spoofing, and malicious URLs in evidence submissions are strictly prohibited.'}
              </li>
              <li>
                <strong>{isRtl ? 'الإشراف وسجل التدقيق:' : 'Auditability & Disputes:'}</strong>{' '}
                {isRtl
                  ? 'تُسجل جميع قرارات المراجعة والإشراف مع سبب واضح، ويحق للأعضاء تقديم اعتراض/نزاع رسمي داخل المجتمع.'
                  : 'All moderation and review decisions are logged with explicit reasons, and members retain formal dispute appeal rights.'}
              </li>
              <li>
                <strong>{isRtl ? 'إصدار الشروط:' : 'Terms Version:'}</strong>{' '}
                <span className="font-mono text-slate-400">v{CURRENT_TERMS_VERSION}</span>
              </li>
            </ul>
          </article>

          <article className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-5 w-5 text-indigo-400 shrink-0" />
              <h2 className="text-base font-bold text-white">
                {isRtl ? '2. سياسة الاشتراكات المستقلة والإلغاء (Whop)' : '2. Workspace-Scoped Billing & Cancellation (Whop)'}
              </h2>
            </div>
            <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
              <li>
                <strong>{isRtl ? 'الأعضاء مجاناً دائماً:' : 'Members Always Free ($0):'}</strong>{' '}
                {isRtl
                  ? 'لا يدفع العضو أي رسوم للمشاركة أو تقديم الطلبات أو بناء جواز مهاراته وملف إنجازاته.'
                  : 'Members are never charged to join communities, claim tasks, or maintain their portable Passport.'}
              </li>
              <li>
                <strong>{isRtl ? 'مساحة عمل مستقلة لكل مجموعة/خادم:' : 'Independent Workspace Subscription Rule:'}</strong>{' '}
                {isRtl
                  ? 'كل مجموعة Telegram تمثل مساحة عمل مستقلة باشتراكها الخاص، وكل خادم Discord يمثل مساحة عمل مستقلة باشتراكه الخاص. لا يوجد اشتراك شامل يجمع كل المجموعات والخوادم، والتبديل بين المساحات لا ينقل المزايا ولا ينشئ عملية شراء.'
                  : 'Each Telegram group is an independent workspace with its own subscription, and each Discord server is an independent workspace with its own subscription. Switching workspaces never shares Pro entitlements or triggers checkout.'}
              </li>
              <li>
                <strong>{isRtl ? 'الإلغاء وعدم فقدان البيانات:' : 'Cancellation & Zero Data Loss:'}</strong>{' '}
                {isRtl
                  ? 'يمكنك إلغاء اشتراك أي مساحة من Whop في أي وقت؛ تستمر المزايا حتى نهاية الفترة المدفوعة ثم تعود المساحة للخطة المجانية دون حذف بيانات الأعضاء أو الإنجازات.'
                  : 'Cancel anytime in Whop. Entitlements remain active until period end, then revert to Free with zero deletion of members or verified records.'}
              </li>
              <li>
                <strong>{isRtl ? 'استفسارات الفوترة:' : 'Billing Support:'}</strong>{' '}
                <a href={buildSupportMailto('Billing & Subscription Question')} className="font-mono text-indigo-300 hover:underline">
                  {COMPANY_SUPPORT_EMAIL}
                </a>
              </li>
            </ul>
          </article>

          <article className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <FileText className="h-5 w-5 text-emerald-400 shrink-0" />
              <h2 className="text-base font-bold text-white">
                {isRtl ? '3. سياسة الاسترداد والنزاعات (Refund Policy)' : '3. Refund & Dispute Policy'}
              </h2>
            </div>
            <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
              <li>
                <strong>{isRtl ? 'الجهة المعالجة للدفع:' : 'Payment Processor:'}</strong>{' '}
                {isRtl
                  ? 'تتم معالجة جميع المدفوعات والفواتير عبر مزوّد الدفع Whop. تخضع عمليات الإلغاء وإدارة التجديد التلقائي وشروط الاسترداد النهائية لإعدادات المتجر المعتمدة من مالك المنصة داخل Whop والقوانين المعمول بها.'
                  : 'All paid checkouts and renewals are processed by Whop. Cancellation timing, auto-renewal settings, and final refund eligibility follow the platform owner policy configured in Whop and applicable law.'}
              </li>
              <li>
                <strong>{isRtl ? 'طلب مراجعة فاتورة أو استرداد:' : 'Requesting a Billing Review or Refund:'}</strong>{' '}
                {isRtl
                  ? 'لطلب مراجعة دفعة مكررة أو خطأ في الفوترة أو طلب استرداد، تواصل معنا مع رقم العملية واسم مساحة العمل عبر البريد الرسمي:'
                  : 'To request review of a duplicate charge, billing error, or refund request, contact us with your payment reference and workspace name at:'}{' '}
                <a href={buildSupportMailto('Refund / Billing Review Request')} className="font-mono text-indigo-300 hover:underline">
                  {COMPANY_SUPPORT_EMAIL}
                </a>
              </li>
              <li>
                <strong>{isRtl ? 'أثر الاسترداد أو النزاع:' : 'Effect of Refund or Dispute:'}</strong>{' '}
                {isRtl
                  ? 'عند تأكيد استرداد أو نزاع على فترة فوترة معينة من مزوّد الدفع، تُحدّث صلاحيات تلك الفترة فقط في مساحة العمل المرتبطة بها دون المساس باشتراكات أو مدفوعات المساحات الأخرى أو حذف بيانات الأعضاء.'
                  : 'When a refund or dispute is confirmed by the payment provider for a specific billing period, entitlements are reconciled for that affected workspace period only without affecting other workspaces or deleting member data.'}
              </li>
              <li>
                <strong>{isRtl ? 'ملاحظة لمالك المنصة:' : 'Operator Notice:'}</strong>{' '}
                {isRtl
                  ? 'تُضبط تفاصيل الكيان القانوني والعنوان التجاري ومدة الاسترداد الاختيارية (إن وجدت) بواسطة مشغّل المنصة قبل الإطلاق التجاري الكامل.'
                  : 'Legal entity details, business address, and any optional discretionary refund window are configured by the platform operator prior to commercial launch.'}
              </li>
            </ul>
          </article>
        </div>
      )}

      {/* TAB 3: REAL SUPPORT, REPAIRS & BUG REPORTS */}
      {activeTab === 'support' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <form
            onSubmit={handleSubmitTicket}
            className="lg:col-span-3 rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4"
          >
            <div className="border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-indigo-400" />
                <span>{isRtl ? 'إرسال بلاغ خطأ برمجي أو طلب إصلاح أو سؤال' : 'Submit Bug Report, Repair Request or Question'}</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {isRtl
                  ? `يُحفظ الطلب مباشرة في النظام برقم مرجعي ويُوجَّه إلى البريد الرسمي: ${COMPANY_SUPPORT_EMAIL}`
                  : `Saved persistently with a reference code and routed to ${COMPANY_SUPPORT_EMAIL}.`}
              </p>
            </div>

            {ticketFeedback && (
              <div
                className={`rounded-lg border p-3 text-xs space-y-2 ${
                  ticketFeedback.type === 'success'
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
                }`}
              >
                <div className="flex items-start gap-2">
                  {ticketFeedback.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                  )}
                  <span>{ticketFeedback.text}</span>
                </div>
                {ticketFeedback.mailtoFallback && (
                  <a
                    href={ticketFeedback.mailtoFallback}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-300 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{isRtl ? 'فتح رسالة جاهزة في تطبيق البريد' : 'Open pre-filled email draft'}</span>
                  </a>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">
                  {isRtl ? 'الاسم (اختياري)' : 'Your Name (optional)'}
                </label>
                <input
                  type="text"
                  value={ticketName}
                  onChange={(e) => setTicketName(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">
                  {isRtl ? 'بريدك الإلكتروني للرد *' : 'Reply Email *'}
                </label>
                <input
                  type="email"
                  required
                  value={ticketEmail}
                  onChange={(e) => setTicketEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">
                  {isRtl ? 'نوع الطلب' : 'Category'}
                </label>
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value as SupportTicketCategory)}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                >
                  {(Object.keys(categoryLabels) as SupportTicketCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {isRtl ? categoryLabels[key].ar : categoryLabels[key].en}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300">
                  {isRtl ? 'عنوان مختصر *' : 'Subject *'}
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder={isRtl ? 'مثال: خطأ عند ربط بوت تيلغرام' : 'e.g. Issue linking Telegram group'}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-300">
                {isRtl ? 'التفاصيل وخطوات إعادة المشكلة *' : 'Details / Steps to Reproduce *'}
              </label>
              <textarea
                required
                minLength={10}
                rows={4}
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                placeholder={
                  isRtl
                    ? 'اكتب وصف المشكلة أو السؤال أو طلب الإصلاح بدقة...'
                    : 'Describe the bug, question, or repair request clearly...'
                }
                className="w-full rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingTicket}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-xs font-bold text-white transition-colors disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isSubmittingTicket ? (isRtl ? 'جاري الإرسال...' : 'Submitting...') : (isRtl ? 'إرسال الطلب' : 'Submit Support Request')}</span>
            </button>
          </form>

          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Mail className="h-4 w-4 text-emerald-400" />
                <span>{isRtl ? 'التواصل المباشر عبر البريد' : 'Direct Email Contact'}</span>
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isRtl
                  ? 'للاستفسارات التجارية، إصلاح الأخطاء البرمجية، طلبات الخصوصية، أو الدعم العاجل:'
                  : 'For company inquiries, bug fixes, repairs, privacy requests, or urgent support:'}
              </p>
              <a
                href={buildSupportMailto('Community OS Support & Bug Report')}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/40 bg-indigo-950/30 px-3.5 py-2 text-xs font-mono font-semibold text-indigo-200 hover:bg-indigo-950/60 break-all"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span>{COMPANY_SUPPORT_EMAIL}</span>
              </a>
            </div>

            {currentUser && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">
                  {isRtl ? 'تذاكر الدعم السابقة' : 'Your Submitted Requests'}
                </h3>
                {myTickets.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isRtl ? 'لا توجد طلبات دعم مسجلة بعد.' : 'No support requests submitted yet.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {myTickets.map((t) => (
                      <div key={t.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-indigo-300">{t.referenceCode}</span>
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">{t.status}</span>
                        </div>
                        <div className="font-semibold text-white truncate">{t.subject}</div>
                        <div className="text-[11px] text-slate-500">
                          {isRtl ? categoryLabels[t.category]?.ar : categoryLabels[t.category]?.en} ·{' '}
                          {new Date(t.createdAt).toLocaleDateString(isRtl ? 'ar' : 'en-US')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
