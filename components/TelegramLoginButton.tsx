'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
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

interface TelegramLoginAuthResult {
  id_token?: string;
  user?: Record<string, unknown>;
  error?: string;
}

declare global {
  interface Window {
    Telegram?: {
      Login?: {
        init: (
          options: {
            client_id: string | number;
            scope?: string[] | string;
            request_access?: string[] | string;
            nonce?: string;
            lang?: string;
          },
          callback?: (result: TelegramLoginAuthResult) => void
        ) => void;
        auth: (
          options: {
            client_id: string | number;
            scope?: string[] | string;
            request_access?: string[] | string;
            nonce?: string;
            lang?: string;
          },
          callback: (result: TelegramLoginAuthResult) => void
        ) => void;
        close?: () => void;
      };
    };
  }
}

const TELEGRAM_LOGIN_SDK_URL = 'https://telegram.org/js/telegram-login.js';
let sdkLoadPromise: Promise<void> | null = null;

function loadTelegramLoginSdk(sdkUrl = TELEGRAM_LOGIN_SDK_URL): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Telegram Login SDK requires a browser window.'));
  }
  if (window.Telegram?.Login?.auth) {
    return Promise.resolve();
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-telegram-login-sdk="true"], script[src="${sdkUrl}"]`
    );
    if (existing) {
      if (window.Telegram?.Login?.auth) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          sdkLoadPromise = null;
          reject(new Error('Failed to load Telegram Login SDK script.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = sdkUrl;
    script.async = true;
    script.setAttribute('data-telegram-login-sdk', 'true');
    script.onload = () => resolve();
    script.onerror = () => {
      sdkLoadPromise = null;
      reject(new Error('Unable to load https://telegram.org/js/telegram-login.js.'));
    };
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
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
  const [config, setConfig] = useState<{
    botUsername: string;
    clientId: string;
    nonce: string;
    sdkUrl: string;
    isConfigured: boolean;
  } | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const refreshConfigAndNonce = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/telegram/config', {
        cache: 'no-store',
        credentials: 'include'
      });
      const data = await res.json();
      if (!mountedRef.current) return null;
      if (data?.success) {
        const nextCfg = {
          botUsername: String(data.botUsername || 'CommunityOutcomeBot').replace(/^@/, ''),
          clientId: String(data.clientId || '9018720052'),
          nonce: String(data.nonce || ''),
          sdkUrl: String(data.sdkUrl || TELEGRAM_LOGIN_SDK_URL),
          isConfigured: Boolean(data.isConfigured)
        };
        setConfig(nextCfg);
        return nextCfg;
      }
    } catch {
      // ignore transient config fetch errors; fallback keeps clientId intact
    }
    return null;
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
        if (cancelled) return null;
        if (data?.success) {
          const nextCfg = {
            botUsername: String(data.botUsername || 'CommunityOutcomeBot').replace(/^@/, ''),
            clientId: String(data.clientId || '9018720052'),
            nonce: String(data.nonce || ''),
            sdkUrl: String(data.sdkUrl || TELEGRAM_LOGIN_SDK_URL),
            isConfigured: Boolean(data.isConfigured)
          };
          setConfig(nextCfg);
          return nextCfg;
        }
        return null;
      })
      .catch(() => null)
      .then((cfg) => {
        if (cancelled) return;
        const targetSdk = cfg?.sdkUrl || TELEGRAM_LOGIN_SDK_URL;
        return loadTelegramLoginSdk(targetSdk)
          .then(() => {
            if (!cancelled) {
              setSdkReady(true);
              setSdkError(null);
            }
          })
          .catch((err: any) => {
            if (!cancelled) {
              setSdkError(err?.message || 'Unable to load Telegram Login script.');
            }
          });
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, []);

  const handleTelegramClick = () => {
    setInlineError(null);
    setStatusMessage(null);

    const tgAuth = window.Telegram?.Login?.auth;
    if (!tgAuth) {
      setSdkError(
        isRtl
          ? 'جاري تحميل مكتبة تيليغرام... أعد المحاولة بعد لحظة.'
          : 'Telegram Login script is still loading. Retrying...'
      );
      void loadTelegramLoginSdk(config?.sdkUrl || TELEGRAM_LOGIN_SDK_URL)
        .then(() => {
          if (mountedRef.current) {
            setSdkReady(true);
            setSdkError(null);
          }
        })
        .catch((err: any) => {
          if (mountedRef.current) {
            const msg = err?.message || 'Unable to load Telegram Login script.';
            setSdkError(msg);
            onError?.(msg);
          }
        });
      return;
    }

    if (!config?.clientId || !config?.nonce) {
      const msg = isRtl
        ? 'جاري تهيئة رمز الأمان، يرجى المحاولة بعد ثانية.'
        : 'Preparing Telegram login nonce. Please try again in a moment.';
      setInlineError(msg);
      void refreshConfigAndNonce();
      return;
    }

    setAuthenticating(true);
    setStatusMessage(
      isRtl
        ? 'أكمل الموافقة في نافذة تيليغرام...'
        : 'Confirm sign-in in the Telegram window...'
    );

    try {
      // Must be invoked synchronously inside the click handler so mobile/desktop browsers allow the popup.
      tgAuth(
        {
          client_id: config.clientId,
          scope: ['profile'],
          nonce: config.nonce,
          lang: isRtl ? 'ar' : 'en'
        },
        async (authResult) => {
          if (!mountedRef.current) return;

          if (!authResult || authResult.error || !authResult.id_token) {
            setAuthenticating(false);
            setStatusMessage(null);
            void refreshConfigAndNonce();

            const rawErr = authResult?.error || '';
            if (rawErr === 'popup_closed') {
              setStatusMessage(
                isRtl
                  ? 'تم إغلاق نافذة تيليغرام قبل إتمام الدخول.'
                  : 'Telegram sign-in window was closed.'
              );
              return;
            }

            const errMsg = rawErr
              ? isRtl
                ? `تعذر إتمام دخول تيليغرام: ${rawErr}`
                : `Telegram sign-in failed: ${rawErr}`
              : isRtl
                ? 'لم يرجع تيليغرام رمز التحقق المطلوب.'
                : 'Telegram did not return an authentication token.';
            setInlineError(errMsg);
            onError?.(errMsg);
            return;
          }

          setStatusMessage(
            isRtl
              ? 'جاري التحقق من الجلسة واكتشاف مجتمعاتك...'
              : 'Verifying Telegram identity & discovering communities...'
          );

          try {
            const res = await fetch('/api/auth/telegram/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                id_token: authResult.id_token,
                intent: intent === 'owner' ? 'owner' : 'member',
                returnTo,
                entryTicket,
                inviteCode
              })
            });

            const data = (await res.json().catch(() => ({}))) as TelegramLoginSuccessResponse;
            if (!mountedRef.current) return;

            // Refresh nonce for any future re-link or account switch
            void refreshConfigAndNonce();

            if (!res.ok || !data?.success) {
              const errMsg =
                data?.error ||
                (isRtl
                  ? 'فشل التحقق من هوية تيليغرام على الخادم.'
                  : 'Server could not verify Telegram identity.');
              setAuthenticating(false);
              setStatusMessage(null);
              setInlineError(errMsg);
              onError?.(errMsg);
              return;
            }

            setAuthenticating(false);
            setStatusMessage(
              isRtl ? 'تم التحقق بنجاح! جاري الدخول...' : 'Verified! Entering workspace...'
            );

            // Group entry ticket routes through /api/auth/telegram/entry to check live getChatMember
            if (data.nextUrl && data.nextUrl.startsWith('/api/auth/telegram/entry')) {
              window.location.assign(data.nextUrl);
              return;
            }

            if (onSuccess) {
              onSuccess(data);
              return;
            }

            window.location.assign(data.nextUrl || '/?tab=member');
          } catch (err: any) {
            if (!mountedRef.current) return;
            void refreshConfigAndNonce();
            const errMsg =
              err?.message ||
              (isRtl
                ? 'حدث خطأ أثناء الاتصال بالخادم.'
                : 'Network error verifying Telegram session.');
            setAuthenticating(false);
            setStatusMessage(null);
            setInlineError(errMsg);
            onError?.(errMsg);
          }
        }
      );
    } catch (err: any) {
      setAuthenticating(false);
      setStatusMessage(null);
      const errMsg = err?.message || 'Unable to launch Telegram sign-in.';
      setInlineError(errMsg);
      onError?.(errMsg);
    }
  };

  const sizeClasses =
    size === 'small'
      ? 'px-3 py-1.5 text-xs rounded-lg gap-1.5'
      : size === 'medium'
        ? 'px-4 py-2 text-xs rounded-lg gap-2'
        : 'px-5 py-2.5 text-sm rounded-xl gap-2.5';

  const label =
    mode === 'link'
      ? isRtl
        ? 'ربط حساب تيليغرام'
        : 'Link Telegram Account'
      : isRtl
        ? 'تسجيل الدخول عبر تيليغرام'
        : 'Log in with Telegram';

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="flex flex-col items-start gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={authenticating || !config}
            onClick={handleTelegramClick}
            data-testid="telegram-login-button"
            className={`inline-flex items-center justify-center font-semibold text-white bg-[#229ED9] hover:bg-[#1d8cc2] active:bg-[#1879a8] disabled:opacity-60 shadow-sm shadow-sky-950/40 transition-colors select-none cursor-pointer ${sizeClasses}`}
          >
            {authenticating ? (
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            ) : (
              <Send className="h-4 w-4 shrink-0" />
            )}
            <span>{label}</span>
          </button>

          {authenticating && (
            <button
              type="button"
              onClick={() => {
                window.Telegram?.Login?.close?.();
                setAuthenticating(false);
                setStatusMessage(null);
                void refreshConfigAndNonce();
              }}
              className="text-[11px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
            >
              {isRtl ? 'إلغاء' : 'Cancel'}
            </button>
          )}
        </div>

        {statusMessage && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300">
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {(inlineError || sdkError) && (
          <div className="w-full rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
            <span>{inlineError || sdkError}</span>
          </div>
        )}

        {config && !config.isConfigured && !sdkReady && (
          <div className="w-full rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {isRtl
                ? `إعدادات Telegram Login غير مكتملة للبوت @${config.botUsername}.`
                : `Server Telegram Login configuration is incomplete for @${config.botUsername}.`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
