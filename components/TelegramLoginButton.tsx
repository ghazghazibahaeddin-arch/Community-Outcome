'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Send } from 'lucide-react';

export interface TelegramWidgetUserPayload {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

export interface TelegramLoginSuccessResponse {
  success: boolean;
  user?: any;
  sessionToken?: string;
  nextUrl?: string;
  linkedExisting?: boolean;
  discovery?: {
    routingHint: 'single_community' | 'select_community' | 'no_community';
    activeCommunityId: string | null;
    verifiedCommunitiesCount: number;
  };
  error?: string;
}

interface TelegramLoginButtonProps {
  intent?: 'owner' | 'member';
  returnTo?: string;
  entryTicket?: string;
  inviteCode?: string;
  mode?: 'login' | 'link';
  size?: 'large' | 'medium' | 'small';
  isRtl?: boolean;
  onSuccess?: (res: TelegramLoginSuccessResponse) => void;
  onError?: (error: string) => void;
  className?: string;
}

export const TelegramLoginButton: React.FC<TelegramLoginButtonProps> = ({
  intent = 'member',
  returnTo,
  entryTicket,
  inviteCode,
  mode = 'login',
  size = 'large',
  isRtl = false,
  onSuccess,
  onError,
  className = ''
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [config, setConfig] = useState<{
    botUsername: string;
    isConfigured: boolean;
    domain: string;
  } | null>(null);
  const [widgetLoaded, setWidgetLoaded] = useState(false);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/telegram/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success && data.botUsername) {
          setConfig({
            botUsername: String(data.botUsername).replace(/^@/, ''),
            isConfigured: Boolean(data.isConfigured),
            domain: String(data.domain || (typeof window !== 'undefined' ? window.location.host : ''))
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConfig({
            botUsername: 'CommunityOutcomeBot',
            isConfigured: false,
            domain: typeof window !== 'undefined' ? window.location.host : ''
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!config || !containerRef.current || typeof window === 'undefined') return;

    const callbackName = `__cosTelegramWidgetAuth_${reactId}`;
    const win = window as any;

    win[callbackName] = async (authData: TelegramWidgetUserPayload) => {
      setLocalError(null);
      setLocalSuccess(null);
      setSubmitting(true);
      try {
        const res = await fetch('/api/auth/telegram/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            authData,
            intent,
            returnTo,
            entryTicket,
            inviteCode
          })
        });
        const data = (await res.json()) as TelegramLoginSuccessResponse;
        if (!res.ok || !data.success) {
          const msg = data.error || (isRtl ? 'تعذر التحقق من تسجيل الدخول عبر تيليغرام' : 'Telegram authentication failed.');
          setLocalError(msg);
          onError?.(msg);
          setSubmitting(false);
          return;
        }

        setLocalSuccess(
          mode === 'link'
            ? isRtl
              ? 'تم ربط حساب تيليغرام بنجاح!'
              : 'Telegram account linked cleanly!'
            : isRtl
              ? 'تم تسجيل الدخول عبر تيليغرام بنجاح!'
              : 'Signed in via Telegram!'
        );
        if (onSuccess) {
          onSuccess(data);
        } else {
          window.location.assign(data.nextUrl || '/?tab=member');
        }
      } catch (err: any) {
        const msg = err?.message || (isRtl ? 'حدث خطأ في الاتصال بالخادم' : 'Network error verifying Telegram login.');
        setLocalError(msg);
        onError?.(msg);
      } finally {
        setSubmitting(false);
      }
    };

    const container = containerRef.current;
    container.innerHTML = '';
    setWidgetLoaded(false);
    setWidgetFailed(false);

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.setAttribute('data-telegram-login', config.botUsername);
    script.setAttribute('data-size', size);
    script.setAttribute('data-radius', '10');
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-onauth', `${callbackName}(user)`);
    script.onload = () => {
      setWidgetLoaded(true);
    };
    script.onerror = () => {
      setWidgetFailed(true);
    };
    container.appendChild(script);

    return () => {
      try {
        delete win[callbackName];
      } catch {
        win[callbackName] = undefined;
      }
      container.innerHTML = '';
    };
  }, [config, reactId, intent, returnTo, entryTicket, inviteCode, mode, size, isRtl, onSuccess, onError]);

  const currentHost = typeof window !== 'undefined' ? window.location.host : config?.domain || '';

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="flex flex-col items-start gap-2">
        <div
          ref={containerRef}
          data-testid="telegram-login-widget-container"
          className="min-h-[40px] flex items-center"
        />

        {submitting && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              {isRtl ? 'جاري التحقق من توقيع تيليغرام وإنشاء الجلسة...' : 'Verifying Telegram signature & session...'}
            </span>
          </div>
        )}

        {config && !config.isConfigured && (
          <div className="w-full rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {isRtl
                ? `متغير TELEGRAM_BOT_TOKEN غير مهيأ على الخادم. تأكد من تسجيل النطاق ${currentHost} في @BotFather عبر /setdomain.`
                : `Server TELEGRAM_BOT_TOKEN is missing; signature verification requires it. Also ensure domain "${currentHost}" is set on @${config.botUsername} via @BotFather /setdomain.`}
            </span>
          </div>
        )}

        {widgetFailed && (
          <div className="w-full rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2.5 text-[11px] text-slate-300 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-sky-300">
              <Send className="h-3.5 w-3.5" />
              <span>
                {isRtl ? 'تعذر تحميل زر Telegram Widget الرسمي' : 'Official Telegram Login Widget unavailable here'}
              </span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              {isRtl
                ? `تأكد من السماح بالاتصال بـ telegram.org وأن النطاق (${currentHost}) مسجل لدى @BotFather عبر /setdomain. أو استخدم أمر /connect OS-XXXX مع البوت.`
                : `Verify access to telegram.org and confirm "${currentHost}" is authorized in @BotFather (/setdomain). You can also link your profile via /connect OS-XXXX inside Telegram.`}
            </p>
          </div>
        )}

        {!widgetLoaded && !widgetFailed && config && (
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{isRtl ? 'جاري تحميل زر تيليغرام...' : `Loading @${config.botUsername} widget...`}</span>
          </div>
        )}
      </div>

      {localError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}

      {localSuccess && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{localSuccess}</span>
        </div>
      )}
    </div>
  );
};
