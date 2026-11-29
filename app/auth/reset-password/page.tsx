'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ShieldCheck, Key, AlertCircle, CheckCircle2, Globe, Eye, EyeOff } from 'lucide-react';
import { Language } from '@/lib/types';

function ResetPasswordForm({ lang }: { lang: Language }) {
  const isRtl = lang === 'ar';
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError(
        isRtl
          ? 'رمز إعادة التعيين مفقود. يرجى طلب رابط استعادة جديد.'
          : 'Missing reset token. Please request a new password reset link.'
      );
      return;
    }

    if (password.length < 8) {
      setError(
        isRtl
          ? 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.'
          : 'Password must be at least 8 characters long.'
      );
      return;
    }

    if (password !== confirmPassword) {
      setError(isRtl ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password })
      });
      const data = (await res.json()) as any;

      if (!res.ok || !data.success) {
        setError(data.error || (isRtl ? 'فشل تحديث كلمة المرور' : 'Password reset failed'));
        return;
      }

      setIsSuccess(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : isRtl ? 'خطأ في الاتصال' : 'Network error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="bg-slate-900/80 border border-slate-800 py-8 px-4 shadow-xl sm:rounded-2xl sm:px-10">
      {error && (
        <div role="alert" className="mb-4 rounded-lg bg-rose-950/40 border border-rose-800/50 p-3 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {isSuccess ? (
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-950/60 border border-emerald-500/40 text-emerald-400">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-white">
            {isRtl ? 'تم تحديث كلمة المرور بنجاح' : 'Password Reset Complete'}
          </h3>
          <p className="text-xs text-slate-300">
            {isRtl
              ? 'تم حفظ كلمة المرور الجديدة بأمان. يمكنك الآن تسجيل الدخول.'
              : 'Your password has been securely updated. You can now sign in with your new credentials.'}
          </p>
          <div className="pt-2">
            <Link
              href="/auth/login"
              className="w-full flex justify-center items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 transition-colors"
            >
              <span>{isRtl ? 'تسجيل الدخول بكلمة المرور الجديدة' : 'Sign in with new password'}</span>
            </Link>
          </div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {!token && (
            <div className="rounded-lg bg-amber-950/40 border border-amber-800/50 p-3 text-xs text-amber-300">
              {isRtl
                ? 'لم يتم العثور على رمز التعيين في الرابط. افتح الرابط المرسل إليك أو اطلب رابطاً جديداً.'
                : 'No reset token detected in URL. Please open the link sent to your email or request a new reset link.'}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300">
              {isRtl ? 'كلمة المرور الجديدة (8 أحرف على الأقل)' : 'New Password (min. 8 characters)'}
            </label>
            <div className="relative mt-1">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}
                className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 ${isRtl ? 'left-3' : 'right-3'}`}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              {isRtl ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
            </label>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading || !token}
            className="w-full flex justify-center items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus:outline-none disabled:opacity-50 transition-colors"
          >
            <Key className="h-4 w-4" />
            <span>
              {isLoading
                ? isRtl
                  ? 'جاري التحديث...'
                  : 'Updating password...'
                : isRtl
                ? 'حفظ كلمة المرور الجديدة'
                : 'Set New Password'}
            </span>
          </button>

          <div className="pt-2 text-center">
            <Link
              href="/auth/forgot-password"
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              {isRtl ? 'طلب رابط استعادة جديد' : 'Request a new reset link'}
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  const [lang, setLang] = useState<Language>('en');

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem('cos_lang');
        if (saved === 'ar' || saved === 'en') setLang(saved);
      } catch {
        // ignore
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const isRtl = lang === 'ar';

  const toggleLang = () => {
    const next: Language = lang === 'en' ? 'ar' : 'en';
    setLang(next);
    try {
      localStorage.setItem('cos_lang', next);
    } catch {
      // ignore
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center space-y-2">
        <div className="flex justify-center items-center gap-3 mb-2">
          <Link href="/" className="inline-flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <span className="text-xl font-bold tracking-tight text-white">Community OS</span>
          </Link>
          <button
            type="button"
            onClick={toggleLang}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-mono text-slate-300 hover:text-white"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{lang === 'en' ? 'AR' : 'EN'}</span>
          </button>
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-white">
          {isRtl ? 'تعيين كلمة مرور جديدة' : 'Set a new password'}
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          {isRtl
            ? 'اختر كلمة مرور قوية لحسابك في Community OS.'
            : 'Choose a secure password for your Community OS account.'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <Suspense fallback={<div className="p-8 text-center text-xs text-slate-400">Loading...</div>}>
          <ResetPasswordForm lang={lang} />
        </Suspense>
      </div>
    </div>
  );
}
