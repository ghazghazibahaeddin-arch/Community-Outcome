'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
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
  authMethod?: string;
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

const TELEGRAM_WIDGET_SCRIPT_URL = 'https://telegram.org/js/telegram-widget.js?22';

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
  const reactId = useId();
  const callbackName = `__cosTelegramWidgetAuth_${reactId.replace(/[^a-zA-Z0-9]/g, '')}`;

  const [config, setConfig] = useState<{
    botUsername: string;
    domain: string;
    widgetUrl: string;
    isConfigured: boolean;
  } | null>(null);
  const [widgetLoaded, setWidgetLoaded] = useState(false);
  const [widgetLoadError, setWidgetLoadError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const widgetContainerRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const latestContextRef = useRef({
    intent,
    returnTo,
    entryTicket,
    inviteCode,
    isRtl,
    onSuccess,
    onError
  });

  useEffect(() => {
    latestContextRef.current = {
      intent,
      returnTo,
      entryTicket,
      inviteCode,
      isRtl,
      onSuccess,
      onError
    };
  }, [intent, returnTo, entryTicket, inviteCode, isRtl, onSuccess, onError]);

  const handleWidgetPayload = useCallback(async (tgUser: TelegramWidgetUserPayload) => {
    const ctx = latestContextRef.current;
    if (!tgUser || tgUser.id === undefined || !tgUser.hash || tgUser.auth_date === undefined) {
      const msg = ctx.isRtl
        ? 'لم يرجع Telegram Login Widget بيانات التحقق المطلوبة.'
        : 'Telegram Login Widget did not return signed authentication fields.';
      setInlineError(msg);
      ctx.onError?.(msg);
      return;
    }

    setInlineError(null);
    setAuthenticating(true);
    setStatusMessage(
      ctx.isRtl
        ? 'جاري التحقق من توقيع HMAC-SHA256 واكتشاف مجتمعاتك...'
        : 'Verifying Telegram HMAC-SHA256 signature & discovering communities...'
    );

    try {
      const res = await fetch('/api/auth/telegram/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          id: tgUser.id,
          first_name: tgUser.first_name,
          last_name: tgUser.last_name,
          username: tgUser.username,
          photo_url: tgUser.photo_url,
          auth_date: tgUser.auth_date,
          hash: tgUser.hash,
          intent: ctx.intent === 'owner' ? 'owner' : 'member',
          returnTo: ctx.returnTo,
          entryTicket: ctx.entryTicket,
          inviteCode: ctx.inviteCode
        })
      });

      const data = (await res.json().catch(() => ({}))) as TelegramLoginSuccessResponse;
      if (!mountedRef.current) return;

      if (!res.ok || !data?.success) {
        const errMsg =
          data?.error ||
          (ctx.isRtl
            ? 'فشل التحقق من هوية تيليغرام على الخادم.'
            : 'Server could not verify Telegram Login Widget signature.');
        setAuthenticating(false);
        setStatusMessage(null);
        setInlineError(errMsg);
        ctx.onError?.(errMsg);
        return;
      }

      setAuthenticating(false);
      setStatusMessage(ctx.isRtl ? 'تم التحقق بنجاح! جاري الدخول...' : 'Verified! Entering workspace...');

      if (data.nextUrl && data.nextUrl.startsWith('/api/auth/telegram/entry')) {
        window.location.assign(data.nextUrl);
        return;
      }

      if (ctx.onSuccess) {
        ctx.onSuccess(data);
        return;
      }

      window.location.assign(data.nextUrl || '/?tab=member');
    } catch (err: any) {
      if (!mountedRef.current) return;
      const errMsg =
        err?.message ||
        (ctx.isRtl ? 'حدث خطأ أثناء الاتصال بالخادم.' : 'Network error verifying Telegram widget login.');
      setAuthenticating(false);
      setStatusMessage(null);
      setInlineError(errMsg);
      ctx.onError?.(errMsg);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    fetch('/api/auth/telegram/config', {
      cache: 'no-store',
      credentials: 'include'
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success) {
          setConfig({
            botUsername: String(data.botUsername || 'CommunityOutcomeBot').replace(/^@/, ''),
            domain: String(data.domain || ''),
            widgetUrl: String(data.widgetUrl || TELEGRAM_WIDGET_SCRIPT_URL),
            isConfigured: Boolean(data.isConfigured)
          });
        } else {
          setConfig({
            botUsername: 'CommunityOutcomeBot',
            domain: typeof window !== 'undefined' ? window.location.host : '',
            widgetUrl: TELEGRAM_WIDGET_SCRIPT_URL,
            isConfigured: false
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConfig({
            botUsername: 'CommunityOutcomeBot',
            domain: typeof window !== 'undefined' ? window.location.host : '',
            widgetUrl: TELEGRAM_WIDGET_SCRIPT_URL,
            isConfigured: false
          });
        }
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!config?.botUsername || !widgetContainerRef.current) return;

    const win = window as unknown as Record<string, unknown>;
    win[callbackName] = (user: TelegramWidgetUserPayload) => {
      void handleWidgetPayload(user);
    };

    const container = widgetContainerRef.current;
    container.innerHTML = '';

    const script = document.createElement('script');
    script.async = true;
    script.src = config.widgetUrl || TELEGRAM_WIDGET_SCRIPT_URL;
    script.setAttribute('data-telegram-login', config.botUsername);
    script.setAttribute('data-size', size === 'small' ? 'small' : size === 'medium' ? 'medium' : 'large');
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-userpic', 'true');
    script.setAttribute('data-radius', '10');
    script.setAttribute('data-onauth', `${callbackName}(user)`);

    script.onload = () => {
      if (mountedRef.current) {
        setWidgetLoaded(true);
        setWidgetLoadError(null);
      }
    };
    script.onerror = () => {
      if (mountedRef.current) {
        setWidgetLoaded(false);
        setWidgetLoadError(
          latestContextRef.current.isRtl
            ? 'تعذر تحميل Telegram Login Widget من telegram.org. تأكد من إعداد /setdomain في @BotFather.'
            : 'Unable to load Telegram Login Widget from telegram.org. Ensure @BotFather /setdomain matches this site domain.'
        );
      }
    };

    container.appendChild(script);

    return () => {
      delete win[callbackName];
      container.innerHTML = '';
    };
  }, [callbackName, config, handleWidgetPayload, size]);

  const fallbackLabel =
    mode === 'link'
      ? isRtl
        ? 'ربط حساب تيليغرام (Login Widget)'
        : 'Link Telegram Account (Widget)'
      : isRtl
        ? 'تسجيل الدخول عبر تيليغرام (Login Widget)'
        : 'Log in with Telegram';

  return (
    <div className={`space-y-2.5 ${className}`} data-testid="telegram-login-button">
      <div className="flex flex-col items-start gap-2">
        <div
          ref={widgetContainerRef}
          className="min-h-[42px] flex items-center"
          data-widget-bot={config?.botUsername || 'CommunityOutcomeBot'}
        />

        {!widgetLoaded && !widgetLoadError && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-[#229ED9]/15 px-3.5 py-2 text-xs font-medium text-sky-200">
            <Send className="h-3.5 w-3.5 text-[#229ED9] shrink-0" />
            <span>{config ? fallbackLabel : isRtl ? 'جاري تحميل زر تيليغرام...' : 'Loading Telegram Login Widget...'}</span>
          </div>
        )}

        {authenticating && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {!authenticating && statusMessage && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {(inlineError || widgetLoadError) && (
          <div className="w-full rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
            <span>{inlineError || widgetLoadError}</span>
          </div>
        )}

        {config && !config.isConfigured && (
          <div className="w-full rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {isRtl
                ? `إعدادات Telegram Bot غير مكتملة للبوت @${config.botUsername}.`
                : `Server Telegram Bot configuration is incomplete for @${config.botUsername}.`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
