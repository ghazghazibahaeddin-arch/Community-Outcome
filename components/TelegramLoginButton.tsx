'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw, Send } from 'lucide-react';

export interface TelegramOidcAuthResult {
  id_token?: string;
  user?: Record<string, unknown>;
  error?: string;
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

const TELEGRAM_LOGIN_SDK_URL = 'https://telegram.org/js/telegram-login.js';

declare global {
  interface Window {
    Telegram?: {
      Login?: {
        init?: (
          options: { client_id: string; nonce?: string; request_access?: string[]; lang?: string },
          callback?: (result: TelegramOidcAuthResult) => void
        ) => void;
        open?: (callback?: (result: TelegramOidcAuthResult) => void) => void;
        auth?: (
          options: { client_id: string; nonce?: string; request_access?: string[]; lang?: string },
          callback?: (result: TelegramOidcAuthResult) => void
        ) => void;
        close?: () => void;
      };
    };
  }
}

interface TelegramConfigState {
  botUsername: string;
  clientId: string;
  nonce: string;
  sdkUrl: string;
  domain: string;
  allowedOrigin: string;
  redirectUri: string;
  isConfigured: boolean;
  supportsRedirectCodeFlow: boolean;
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
  onAttemptStart?: () => void;
  className?: string;
}

let sharedSdkLoadPromise: Promise<void> | null = null;

function ensureTelegramOidcSdkLoaded(sdkUrl: string): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.Telegram?.Login?.auth) return Promise.resolve();
  if (sharedSdkLoadPromise) return sharedSdkLoadPromise;

  sharedSdkLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${sdkUrl}"], script[data-telegram-oidc-sdk="true"]`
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
          sharedSdkLoadPromise = null;
          reject(new Error('Failed to load Telegram OpenID Connect SDK (telegram-login.js).'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = sdkUrl;
    script.setAttribute('data-telegram-oidc-sdk', 'true');
    script.onload = () => resolve();
    script.onerror = () => {
      sharedSdkLoadPromise = null;
      reject(new Error('Failed to load Telegram OpenID Connect SDK (telegram-login.js).'));
    };
    (document.head || document.body || document.documentElement).appendChild(script);
  });

  return sharedSdkLoadPromise;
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
  onAttemptStart,
  className = ''
}) => {
  const [config, setConfig] = useState<TelegramConfigState | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkLoadError, setSdkLoadError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const latestContextRef = useRef({
    intent,
    returnTo,
    entryTicket,
    inviteCode,
    isRtl,
    onSuccess,
    onError,
    onAttemptStart
  });

  useEffect(() => {
    latestContextRef.current = {
      intent,
      returnTo,
      entryTicket,
      inviteCode,
      isRtl,
      onSuccess,
      onError,
      onAttemptStart
    };
  }, [intent, returnTo, entryTicket, inviteCode, isRtl, onSuccess, onError, onAttemptStart]);

  const requestOidcConfig = useCallback(async (): Promise<TelegramConfigState | null> => {
    try {
      const r = await fetch('/api/auth/telegram/config', {
        cache: 'no-store',
        credentials: 'include'
      });
      const data = await r.json().catch(() => ({}));
      if (data?.success) {
        return {
          botUsername: String(data.botUsername || 'CommunityOutcomeBot').replace(/^@/, ''),
          clientId: String(data.clientId || ''),
          nonce: String(data.nonce || ''),
          sdkUrl: String(data.sdkUrl || TELEGRAM_LOGIN_SDK_URL),
          domain: String(data.domain || ''),
          allowedOrigin: String(data.allowedOrigin || data.appUrl || ''),
          redirectUri: String(data.redirectUri || ''),
          isConfigured: Boolean(data.isConfigured),
          supportsRedirectCodeFlow: Boolean(data.supportsRedirectCodeFlow)
        };
      }
    } catch {
      // handled by caller fallback
    }
    return null;
  }, []);

  const refreshOidcConfig = useCallback(async (): Promise<TelegramConfigState | null> => {
    const nextCfg = await requestOidcConfig();
    if (!mountedRef.current) return null;
    if (nextCfg) {
      setConfig(nextCfg);
      return nextCfg;
    }
    setConfig((prev) =>
      prev || {
        botUsername: 'CommunityOutcomeBot',
        clientId: '',
        nonce: '',
        sdkUrl: TELEGRAM_LOGIN_SDK_URL,
        domain: typeof window !== 'undefined' ? window.location.host : '',
        allowedOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        redirectUri: '',
        isConfigured: false,
        supportsRedirectCodeFlow: false
      }
    );
    return null;
  }, [requestOidcConfig]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;

    void requestOidcConfig().then((cfg) => {
      if (!active || !mountedRef.current) return;
      if (!cfg) {
        setConfig((prev) =>
          prev || {
            botUsername: 'CommunityOutcomeBot',
            clientId: '',
            nonce: '',
            sdkUrl: TELEGRAM_LOGIN_SDK_URL,
            domain: typeof window !== 'undefined' ? window.location.host : '',
            allowedOrigin: typeof window !== 'undefined' ? window.location.origin : '',
            redirectUri: '',
            isConfigured: false,
            supportsRedirectCodeFlow: false
          }
        );
        return;
      }
      setConfig(cfg);
      void ensureTelegramOidcSdkLoaded(cfg.sdkUrl || TELEGRAM_LOGIN_SDK_URL)
        .then(() => {
          if (active && mountedRef.current) {
            setSdkReady(true);
            setSdkLoadError(null);
          }
        })
        .catch(() => {
          if (active && mountedRef.current) {
            setSdkReady(false);
            setSdkLoadError(
              latestContextRef.current.isRtl
                ? 'تعذر تحميل Telegram OIDC SDK (telegram-login.js).'
                : 'Unable to load Telegram OpenID Connect SDK (telegram-login.js).'
            );
          }
        });
    });

    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [requestOidcConfig]);

  const handleOidcResult = useCallback(
    async (result: TelegramOidcAuthResult) => {
      const ctx = latestContextRef.current;

      if (!result || result.error || !result.id_token) {
        // Refresh single-use nonce for clean retry
        void refreshOidcConfig();
        if (result?.error === 'popup_closed') {
          setAuthenticating(false);
          setStatusMessage(null);
          return;
        }
        const errMsg =
          result?.error ||
          (ctx.isRtl
            ? 'لم يرجع تسجيل دخول تيليغرام رمز OIDC id_token.'
            : 'Telegram OpenID Connect did not return a signed id_token.');
        setAuthenticating(false);
        setStatusMessage(null);
        setInlineError(errMsg);
        ctx.onError?.(errMsg);
        return;
      }

      setInlineError(null);
      setAuthenticating(true);
      setStatusMessage(
        ctx.isRtl
          ? 'جاري التحقق من توقيع Telegram OIDC JWKS واكتشاف مجتمعاتك...'
          : 'Verifying Telegram OIDC JWKS token & discovering communities...'
      );

      try {
        const res = await fetch('/api/auth/telegram/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            id_token: result.id_token,
            intent: ctx.intent === 'owner' ? 'owner' : 'member',
            returnTo: ctx.returnTo,
            entryTicket: ctx.entryTicket,
            inviteCode: ctx.inviteCode
          })
        });

        const data = (await res.json().catch(() => ({}))) as TelegramLoginSuccessResponse;
        if (!mountedRef.current) return;

        if (!res.ok || !data?.success) {
          void refreshOidcConfig();
          const errMsg =
            data?.error ||
            (ctx.isRtl
              ? 'فشل التحقق من رمز Telegram OIDC على الخادم.'
              : 'Server could not verify Telegram OIDC id_token.');
          setAuthenticating(false);
          setStatusMessage(null);
          setInlineError(errMsg);
          ctx.onError?.(errMsg);
          return;
        }

        setAuthenticating(false);
        setStatusMessage(ctx.isRtl ? 'تم التحقق بنجاح! جاري الدخول...' : 'Verified via Telegram OIDC! Entering workspace...');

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
        void refreshOidcConfig();
        const errMsg =
          err?.message ||
          (ctx.isRtl ? 'حدث خطأ أثناء الاتصال بالخادم.' : 'Network error verifying Telegram OIDC token.');
        setAuthenticating(false);
        setStatusMessage(null);
        setInlineError(errMsg);
        ctx.onError?.(errMsg);
      }
    },
    [refreshOidcConfig]
  );

  const authorizeHref = useMemo(() => {
    const params = new URLSearchParams({
      intent: intent === 'owner' ? 'owner' : 'member'
    });
    if (returnTo) params.set('returnTo', returnTo);
    if (entryTicket) params.set('entryTicket', entryTicket);
    if (inviteCode) params.set('invite', inviteCode);
    return `/api/auth/telegram/authorize?${params.toString()}`;
  }, [intent, returnTo, entryTicket, inviteCode]);

  const handleOidcLoginClick = () => {
    setInlineError(null);
    latestContextRef.current.onAttemptStart?.();
    if (!config?.isConfigured || !config.clientId || !config.nonce) {
      const msg = isRtl
        ? `إعدادات Telegram OIDC غير مكتملة للبوت @${config?.botUsername || 'CommunityOutcomeBot'}.`
        : `Telegram OIDC configuration is incomplete for @${config?.botUsername || 'CommunityOutcomeBot'}.`;
      setInlineError(msg);
      onError?.(msg);
      return;
    }

    const tgAuth = window.Telegram?.Login?.auth;
    if (!tgAuth) {
      if (config.supportsRedirectCodeFlow) {
        window.location.assign(authorizeHref);
        return;
      }
      const msg = isRtl
        ? 'تعذر تهيئة Telegram OpenID Connect SDK. أعد تحميل الصفحة ثم حاول مجدداً.'
        : 'Telegram OpenID Connect SDK is not ready yet. Reload and try again.';
      setInlineError(msg);
      onError?.(msg);
      return;
    }

    setAuthenticating(true);
    setStatusMessage(
      isRtl ? 'بانتظار تأكيد تسجيل الدخول في نافذة تيليغرام...' : 'Waiting for Telegram OpenID Connect confirmation...'
    );

    try {
      tgAuth(
        {
          client_id: config.clientId,
          nonce: config.nonce,
          request_access: ['write'],
          lang: isRtl ? 'ar' : 'en'
        },
        (result) => {
          void handleOidcResult(result);
        }
      );
    } catch (err: any) {
      setAuthenticating(false);
      setStatusMessage(null);
      const errMsg = err?.message || 'Unable to launch Telegram OpenID Connect popup.';
      setInlineError(errMsg);
      onError?.(errMsg);
    }
  };

  const buttonLabel =
    mode === 'link'
      ? isRtl
        ? 'ربط حساب تيليغرام (OIDC)'
        : 'Link Telegram Account'
      : isRtl
        ? 'تسجيل الدخول عبر تيليغرام'
        : 'Log in with Telegram';

  const sizeClasses =
    size === 'small'
      ? 'px-3 py-1.5 text-xs rounded-lg'
      : size === 'medium'
        ? 'px-4 py-2 text-xs rounded-xl'
        : 'px-5 py-2.5 text-sm rounded-xl';

  return (
    <div className={`space-y-2.5 ${className}`} data-testid="telegram-login-button">
      <div className="flex flex-col items-start gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={authenticating || !config || !config.isConfigured || (!sdkReady && !config.supportsRedirectCodeFlow)}
            onClick={handleOidcLoginClick}
            className={`inline-flex items-center justify-center gap-2 font-semibold text-white bg-[#119AF5] hover:bg-[#1089da] disabled:opacity-60 disabled:cursor-not-allowed transition-all shadow-lg shadow-sky-950/40 ${sizeClasses}`}
            data-oidc-client-id={config?.clientId || ''}
            data-oidc-bot={config?.botUsername || 'CommunityOutcomeBot'}
          >
            {authenticating ? (
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            ) : (
              <Send className="h-4 w-4 shrink-0" />
            )}
            <span>
              {!config
                ? isRtl
                  ? 'جاري تجهيز تيليغرام OIDC...'
                  : 'Preparing Telegram OIDC...'
                : buttonLabel}
            </span>
          </button>

          {config?.supportsRedirectCodeFlow && (
            <a
              href={authorizeHref}
              target="_top"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#229ED9]/35 bg-[#229ED9]/10 hover:bg-[#229ED9]/20 px-3 py-2 text-xs font-medium text-sky-200 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>{isRtl ? 'متابعة عبر تحويل OIDC' : 'OIDC Redirect'}</span>
            </a>
          )}
        </div>

        {authenticating && statusMessage && (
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

        {(inlineError || sdkLoadError) && (
          <div className="w-full rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span>{inlineError || sdkLoadError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setInlineError(null);
                setSdkLoadError(null);
                latestContextRef.current.onAttemptStart?.();
                void refreshOidcConfig().then((cfg) => {
                  if (cfg) {
                    void ensureTelegramOidcSdkLoaded(cfg.sdkUrl || TELEGRAM_LOGIN_SDK_URL).then(() =>
                      setSdkReady(true)
                    );
                  }
                });
              }}
              className="text-sky-300 hover:text-white inline-flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="h-3 w-3" />
              <span>{isRtl ? 'تحديث' : 'Retry'}</span>
            </button>
          </div>
        )}

        {config && !config.isConfigured && (
          <div className="w-full rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {isRtl
                ? `إعدادات Telegram OIDC غير مكتملة للبوت @${config.botUsername}. أضف TELEGRAM_OIDC_CLIENT_ID أو TELEGRAM_BOT_TOKEN على الخادم.`
                : `Server Telegram OIDC configuration is incomplete for @${config.botUsername}. Set TELEGRAM_OIDC_CLIENT_ID or TELEGRAM_BOT_TOKEN.`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
