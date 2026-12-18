'use client';

import React, { useState } from 'react';
import {
  Appointment,
  Community,
  ExpertProfile,
  Language,
  User
} from '@/lib/types';
import {
  CalendarClock,
  CalendarCheck2,
  UserCheck,
  Sparkles,
  Clock,
  CheckCircle2,
  XCircle,
  Edit3,
  Plus,
  Send
} from 'lucide-react';

interface ExpertsBookingSectionProps {
  expertProfiles: ExpertProfile[];
  appointments: Appointment[];
  community: Community;
  currentUser: User;
  users: User[];
  lang: Language;
  onRefresh: () => void;
}

export const ExpertsBookingSection: React.FC<ExpertsBookingSectionProps> = ({
  expertProfiles,
  appointments,
  community,
  currentUser,
  users,
  lang,
  onRefresh
}) => {
  const isRtl = lang === 'ar';
  const [selectedExpertId, setSelectedExpertId] = useState<string>('');
  const [requestedSlot, setRequestedSlot] = useState<string>('');
  const [topic, setTopic] = useState<string>('');
  const [isEditingProfile, setIsEditingProfile] = useState<boolean>(false);

  const myProfile = expertProfiles.find(
    (e) => e.memberId === currentUser.id && e.communityId === community.id
  );

  const [declaredSkills, setDeclaredSkills] = useState<string>(
    myProfile?.declaredSkills?.join(', ') ||
      currentUser.passport?.skills?.map((s) => s.name).join(', ') ||
      'TypeScript, Community Ops'
  );
  const [experienceBio, setExperienceBio] = useState<string>(
    myProfile?.experienceBio || currentUser.passport?.biography || ''
  );
  const [hoursPerWeek, setHoursPerWeek] = useState<number>(
    myProfile?.availableHoursPerWeek || 4
  );
  const [availableSlotsText, setAvailableSlotsText] = useState<string>(
    myProfile?.availableSlots?.join(', ') || 'Tue 16:00 UTC, Thu 18:00 UTC'
  );
  const [categoriesText, setCategoriesText] = useState<string>(
    myProfile?.assistanceCategories?.join(', ') || 'Architecture, Code Review, Governance'
  );

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  React.useEffect(() => {
    setSelectedExpertId('');
    setRequestedSlot('');
    setTopic('');
    setIsEditingProfile(false);
    setFeedback(null);
    setDeclaredSkills(
      myProfile?.declaredSkills?.join(', ') ||
        currentUser.passport?.skills?.map((s) => s.name).join(', ') ||
        'TypeScript, Community Ops'
    );
    setExperienceBio(myProfile?.experienceBio || currentUser.passport?.biography || '');
    setHoursPerWeek(myProfile?.availableHoursPerWeek || 4);
    setAvailableSlotsText(myProfile?.availableSlots?.join(', ') || 'Tue 16:00 UTC, Thu 18:00 UTC');
    setCategoriesText(myProfile?.assistanceCategories?.join(', ') || 'Architecture, Code Review, Governance');
  }, [community.id, myProfile?.id]);

  const getMemberName = (memberId: string) =>
    users.find((u) => u.id === memberId)?.name || memberId;

  const commExperts = expertProfiles.filter((e) => e.communityId === community.id);
  const commAppointments = appointments.filter((a) => a.communityId === community.id);

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetExpert = commExperts.find((ex) => ex.id === selectedExpertId);
    if (!targetExpert || !topic.trim()) return;

    const chosenSlot =
      requestedSlot.trim() || targetExpert.availableSlots[0] || 'Flexible Async Slot';

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'book_appointment',
          payload: {
            communityId: community.id,
            expertProfileId: targetExpert.id,
            requestedSlot: chosenSlot,
            topic: topic.trim()
          }
        })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.error || (isRtl ? 'تعذر حجز الجلسة.' : 'Failed to book session.')
        });
      } else {
        setSelectedExpertId('');
        setRequestedSlot('');
        setTopic('');
        setFeedback({
          type: 'success',
          text: isRtl
            ? 'تم تأكيد حجز جلسة الاستشارة بنجاح!'
            : 'Office hours session booked and confirmed!'
        });
        onRefresh();
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveExpertProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'upsert_expert_profile',
          payload: {
            communityId: community.id,
            declaredSkills,
            experienceBio,
            availableHoursPerWeek: hoursPerWeek,
            availableSlots: availableSlotsText,
            assistanceCategories: categoriesText
          }
        })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.error || (isRtl ? 'تعذر حفظ ملف الخبير.' : 'Failed to update expert profile.')
        });
      } else {
        setIsEditingProfile(false);
        setFeedback({
          type: 'success',
          text: isRtl
            ? 'تم حفظ ملف الخبير وجدول الساعات المكتبية!'
            : 'Expert profile & office hours availability saved!'
        });
        onRefresh();
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateAppointment = async (
    appointmentId: string,
    status: 'confirmed' | 'completed' | 'cancelled'
  ) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'update_appointment_status',
          payload: { appointmentId, status }
        })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.error || (isRtl ? 'تعذر تحديث الموعد.' : 'Could not update appointment.')
        });
      } else {
        setFeedback({
          type: 'success',
          text: isRtl ? 'تم تحديث حالة الجلسة.' : `Session marked as ${status}.`
        });
        onRefresh();
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedExpert = commExperts.find((ex) => ex.id === selectedExpertId) || null;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-sky-400" />
            <span>
              {isRtl
                ? 'الخبراء وحجز الساعات المكتبية'
                : 'Community Experts & Office Hours Booking'}
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {isRtl
              ? `احجز جلسات إرشاد 1:1 مع المساهمين الموثقين في ${community.name} أو انشر ساعاتك المكتبية.`
              : `Book 1:1 advisory slots with verified specialists in ${community.name} or publish your own mentor hours.`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsEditingProfile(!isEditingProfile)}
          className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors self-start sm:self-auto"
        >
          {myProfile ? <Edit3 className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          <span>
            {myProfile
              ? isRtl
                ? 'تعديل ملف الخبير الخاص بي'
                : 'Edit My Expert Profile'
              : isRtl
              ? 'كن خبيراً متاحاً للإرشاد'
              : 'Offer Office Hours'}
          </span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium flex items-center justify-between ${
            feedback.type === 'success'
              ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-300'
              : 'border-rose-700/60 bg-rose-950/30 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] opacity-75 hover:opacity-100 underline"
          >
            {isRtl ? 'إغلاق' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Upsert Expert Profile Panel */}
      {isEditingProfile && (
        <form
          onSubmit={handleSaveExpertProfile}
          className="rounded-xl border border-sky-500/30 bg-slate-900/70 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-400" />
              <span>
                {isRtl ? 'إعداد ملف الخبير والساعات المتاحة' : 'Configure Your Expert Profile & Slots'}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setIsEditingProfile(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              {isRtl ? 'إلغاء' : 'Cancel'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {isRtl ? 'المهارات المعلنة (مفصولة بفاصلة)' : 'Skills (comma-separated)'}
              </label>
              <input
                type="text"
                value={declaredSkills}
                onChange={(e) => setDeclaredSkills(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {isRtl ? 'الأوقات المتاحة (مفصولة بفاصلة)' : 'Available Time Slots (comma-separated)'}
              </label>
              <input
                type="text"
                value={availableSlotsText}
                onChange={(e) => setAvailableSlotsText(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {isRtl ? 'مجالات المساعدة' : 'Assistance Categories'}
              </label>
              <input
                type="text"
                value={categoriesText}
                onChange={(e) => setCategoriesText(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {isRtl ? 'الساعات المتاحة أسبوعياً' : 'Hours Available / Week'}
              </label>
              <input
                type="number"
                min={1}
                max={40}
                value={hoursPerWeek}
                onChange={(e) => setHoursPerWeek(Number(e.target.value || 4))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              {isRtl ? 'نبذة عن الخبرة وكيف تساعد الآخرين' : 'Advisory Experience & How You Help'}
            </label>
            <textarea
              rows={2}
              value={experienceBio}
              onChange={(e) => setExperienceBio(e.target.value)}
              required
              placeholder={isRtl ? 'اكتب ملخص خبرتك العملية...' : 'Summarize how members can best utilize a 30-min session with you...'}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{isRtl ? 'حفظ ونشر ملف الخبير' : 'Save & Publish Expert Profile'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Booking Form when an expert is chosen */}
      {selectedExpert && (
        <form
          onSubmit={handleBookAppointment}
          className="rounded-xl border border-indigo-500/40 bg-slate-900/80 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-indigo-400" />
              <span>
                {isRtl
                  ? `حجز موعد مع ${getMemberName(selectedExpert.memberId)}`
                  : `Book Office Hours with ${getMemberName(selectedExpert.memberId)}`}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setSelectedExpertId('')}
              className="text-xs text-slate-400 hover:text-white"
            >
              {isRtl ? 'إلغاء' : 'Cancel'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {isRtl ? 'اختر الموعد المتاح' : 'Preferred Slot'}
              </label>
              <select
                value={requestedSlot}
                onChange={(e) => setRequestedSlot(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {(() => {
                  const takenSlots = new Set(
                    commAppointments
                      .filter(
                        (a) =>
                          a.expertProfileId === selectedExpert.id &&
                          (a.status === 'requested' || a.status === 'confirmed')
                      )
                      .map((a) => a.requestedSlot)
                  );
                  const freeSlots = selectedExpert.availableSlots.filter((s) => !takenSlots.has(s));
                  if (freeSlots.length === 0) {
                    return (
                      <option value="" disabled>
                        {isRtl ? 'لا توجد أوقات متاحة حالياً' : 'No unbooked slots remaining'}
                      </option>
                    );
                  }
                  return freeSlots.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ));
                })()}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {isRtl ? 'موضوع الجلسة / العائق المطلوب حله' : 'Session Topic / Blocker'}
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                required
                placeholder={
                  isRtl
                    ? 'مثال: مراجعة تصميم القاعدة قبل الإطلاق'
                    : 'e.g. Review schema architecture before release'
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isRtl ? 'تأكيد الحجز' : 'Confirm Booking'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Experts Directory Grid */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-200">
          {isRtl ? `الخبراء المعتمدون (${commExperts.length})` : `Available Community Experts (${commExperts.length})`}
        </h3>
        {commExperts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
            {isRtl
              ? 'لا يوجد خبراء منشورون في هذا المجتمع بعد. اضغط "كن خبيراً متاحاً للإرشاد" للبدء.'
              : 'No experts listed in this community yet. Click "Offer Office Hours" to publish the first slot.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {commExperts.map((expert) => {
              const name = getMemberName(expert.memberId);
              return (
                <div
                  key={expert.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 flex flex-col justify-between gap-4 hover:border-slate-700 transition-colors"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                          <UserCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                          <span>{name}</span>
                        </h4>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {expert.availableHoursPerWeek}h/{isRtl ? 'أسبوع' : 'wk'} · {expert.totalConsultations}{' '}
                          {isRtl ? 'جلسات منجزة' : 'sessions'}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">
                      {expert.experienceBio}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {expert.verifiedSpecialties.map((s) => (
                        <span
                          key={`v_${s}`}
                          className="rounded bg-emerald-950/60 border border-emerald-700/40 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
                        >
                          ✓ {s}
                        </span>
                      ))}
                      {expert.declaredSkills.slice(0, 4).map((s) => (
                        <span
                          key={`d_${s}`}
                          className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300"
                        >
                          {s}
                        </span>
                      ))}
                    </div>

                    {expert.availableSlots.length > 0 && (
                      <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-1">
                        <Clock className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">{expert.availableSlots.join(' · ')}</span>
                      </div>
                    )}
                  </div>

                  {expert.memberId === currentUser.id ? (
                    <div className="w-full rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-center text-xs font-semibold text-emerald-300">
                      {isRtl ? 'ملفك كخبير' : 'Your Expert Profile'}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const taken = new Set(
                          commAppointments
                            .filter(
                              (a) =>
                                a.expertProfileId === expert.id &&
                                (a.status === 'requested' || a.status === 'confirmed')
                            )
                            .map((a) => a.requestedSlot)
                        );
                        const firstFree = expert.availableSlots.find((s) => !taken.has(s)) || '';
                        setSelectedExpertId(expert.id);
                        setRequestedSlot(firstFree);
                      }}
                      className="w-full rounded-lg bg-indigo-600/20 border border-indigo-500/40 px-3 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-600/30 transition-colors"
                    >
                      {isRtl ? 'احجز جلسة 1:1' : 'Book 1:1 Session'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* My & Community Appointments Ledger */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <CalendarCheck2 className="h-4 w-4 text-emerald-400" />
          <span>
            {isRtl
              ? `مواعيد الساعات المكتبية (${commAppointments.length})`
              : `Scheduled Office Hours Appointments (${commAppointments.length})`}
          </span>
        </h3>

        {commAppointments.length === 0 ? (
          <p className="text-xs text-slate-500">
            {isRtl ? 'لا توجد حجوزات حتى الآن.' : 'No booked sessions yet in this community.'}
          </p>
        ) : (
          <div className="space-y-3">
            {commAppointments.map((apt) => {
              const expert = expertProfiles.find((e) => e.id === apt.expertProfileId);
              const expertName = expert ? getMemberName(expert.memberId) : apt.expertProfileId;
              const bookerName = getMemberName(apt.memberId);
              const canManage =
                apt.memberId === currentUser.id ||
                expert?.memberId === currentUser.id ||
                community.ownerId === currentUser.id;
              return (
                <div
                  key={apt.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-white">{apt.topic}</div>
                    <div className="text-[11px] text-slate-400">
                      {isRtl ? 'الخبير:' : 'Expert:'} <strong className="text-slate-200">{expertName}</strong> ·{' '}
                      {isRtl ? 'العضو:' : 'Member:'} <strong className="text-slate-200">{bookerName}</strong> ·{' '}
                      <span className="font-mono text-sky-300">{apt.requestedSlot}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-mono uppercase ${
                        apt.status === 'completed'
                          ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/50'
                          : apt.status === 'cancelled'
                          ? 'bg-rose-950/60 text-rose-300 border border-rose-700/50'
                          : 'bg-indigo-950/60 text-indigo-300 border border-indigo-700/50'
                      }`}
                    >
                      {apt.status}
                    </span>
                    {canManage && apt.status !== 'completed' && apt.status !== 'cancelled' && (
                      <>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleUpdateAppointment(apt.id, 'completed')}
                          className="rounded border border-emerald-600/40 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/50"
                        >
                          {isRtl ? 'اكتملت' : 'Mark Completed'}
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleUpdateAppointment(apt.id, 'cancelled')}
                          className="rounded border border-rose-600/40 bg-rose-950/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-900/50 flex items-center gap-1"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>{isRtl ? 'إلغاء' : 'Cancel'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
