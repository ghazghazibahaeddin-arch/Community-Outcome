'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw, Send, X } from 'lucide-react';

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
const CONFIG_FETCH_TIMEOUT_MS = 10_000;
const LOGIN_FETCH_TIMEOUT_MS = 15_000;
const SDK_LOAD_TIMEOUT_MS = 6_000;
const POPUP_HINT_DELAY_MS = 3_500;
const POPUP_HARD_TIMEOUT_MS = 45_000;

declare global {
  interface Window {
    TelegramWebviewProxy?: unknown;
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

function shouldPreferOidcRedirectFlow(): boolean {
  if (typeof window === 'undefined') return false;
  // Telegram in-app WebView & mobile browsers frequently break window.open / window.opener postMessage
  // during app-switching between the browser and Telegram Messenger.
  if (window.TelegramWebviewProxy) return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Telegram/i.test(ua)) {
    return true;
  }
  try {
    if (window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 1024) {
      return true;
    }
  } catch {
    // ignore matchMedia errors
  }
  return false;
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function ensureTelegramOidcSdkLoaded(sdkUrl: string): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.Telegram?.Login?.auth) return Promise.resolve();
  if (sharedSdkLoadPromise) return sharedSdkLoadPromise;

  sharedSdkLoadPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finishResolve = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve();
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      sharedSdkLoadPromise = null;
      reject(err);
    };

    const timeoutId = setTimeout(() => {
      if (window.Telegram?.Login?.auth) {
        finishResolve();
      } else {
        finishReject(new Error('Timed out loading Telegram OpenID Connect SDK (telegram-login.js).'));
      }
    }, SDK_LOAD_TIMEOUT_MS);

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${sdkUrl}"], script[data-telegram-oidc-sdk="true"]`
    );
    if (existing) {
      if (window.Telegram?.Login?.auth) {
        finishResolve();
        return;
      }
      if (existing.dataset.oidcLoadFailed === 'true') {
        finishReject(new Error('Failed to load Telegram OpenID Connect SDK (telegram-login.js).'));
        return;
      }
      existing.addEventListener(
        'load',
        () => {
          existing.dataset.oidcLoaded = 'true';
          finishResolve();
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          existing.dataset.oidcLoadFailed = 'true';
          finishReject(new Error('Failed to load Telegram OpenID Connect SDK (telegram-login.js).'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = sdkUrl;
    script.setAttribute('data-telegram-oidc-sdk', 'true');
    script.onload = () => {
      script.dataset.oidcLoaded = 'true';
      finishResolve();
    };
    script.onerror = () => {
      script.dataset.oidcLoadFailed = 'true';
      finishReject(new Error('Failed to load Telegram OpenID Connect SDK (telegram-login.js).'));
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
  const [configLoadError, setConfigLoadError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [popupWaiting, setPopupWaiting] = useState(false);
  const [showRedirectFallbackHint, setShowRedirectFallbackHint] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const attemptSeqRef = useRef(0);
  const popupAttemptStartedAtRef = useRef(0);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardTimeoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const clearPopupTimers = useCallback(() => {
    if (hintTimerRef.current) {
      clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    if (hardTimeoutTimerRef.current) {
      clearTimeout(hardTimeoutTimerRef.current);
      hardTimeoutTimerRef.current = null;
    }
    if (focusGraceTimerRef.current) {
      clearTimeout(focusGraceTimerRef.current);
      focusGraceTimerRef.current = null;
    }
  }, []);

  const authorizeHref = useMemo(() => {
    const params = new URLSearchParams({
      intent: intent === 'owner' ? 'owner' : 'member'
    });
    if (returnTo) params.set('returnTo', returnTo);
    if (entryTicket) params.set('entryTicket', entryTicket);
    if (inviteCode) params.set('invite', inviteCode);
    return `/api/auth/telegram/authorize?${params.toString()}`;
  }, [intent, returnTo, entryTicket, inviteCode]);

  const navigateTopToAuthorize = useCallback(() => {
    clearPopupTimers();
    try {
      window.Telegram?.Login?.close?.();
    } catch {
      // ignore close errors
    }
    setPopupWaiting(false);
    setShowRedirectFallbackHint(false);
    setInlineError(null);
    setAuthenticating(true);
    setStatusMessage(
      latestContextRef.current.isRtl
        ? 'جاري التحويل إلى صفحة تأكيد تيليغرام OIDC...'
        : 'Redirecting to Telegram OpenID Connect...'
    );
    if (typeof window !== 'undefined') {
      try {
        if (window.top && window.top !== window.self) {
          window.top.location.assign(authorizeHref);
          return;
        }
      } catch {
        // Cross-origin frame access fallback
      }
      window.location.assign(authorizeHref);
    }
  }, [authorizeHref, clearPopupTimers]);

  const requestOidcConfig = useCallback(async (): Promise<TelegramConfigState | null> => {
    try {
      const r = await fetchWithTimeout(
        '/api/auth/telegram/config',
        {
          cache: 'no-store',
          credentials: 'include'
        },
        CONFIG_FETCH_TIMEOUT_MS
      );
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
      setConfigLoadError(null);
      setConfig(nextCfg);
      return nextCfg;
    }
    setConfigLoadError(
      latestContextRef.current.isRtl
        ? 'تعذر الوصول إلى إعدادات تيليغرام من الخادم. اضغط تحديث للمحاولة مجدداً.'
        : 'Could not reach Telegram OIDC config endpoint. Click Retry to try again.'
    );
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
        setConfigLoadError(
          latestContextRef.current.isRtl
            ? 'تعذر تحميل إعدادات تيليغرام OIDC من الخادم.'
            : 'Unable to load Telegram OIDC configuration from server.'
        );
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
      setConfigLoadError(null);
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
      clearPopupTimers();
      try {
        window.Telegram?.Login?.close?.();
      } catch {
        // ignore close errors on unmount
      }
    };
  }, [requestOidcConfig, clearPopupTimers]);

  const cancelPendingAttempt = useCallback(
    (reasonMessage?: string) => {
      attemptSeqRef.current += 1;
      clearPopupTimers();
      try {
        window.Telegram?.Login?.close?.();
      } catch {
        // ignore
      }
      setPopupWaiting(false);
      setShowRedirectFallbackHint(false);
      setAuthenticating(false);
      setStatusMessage(null);
      if (reasonMessage) {
        setInlineError(reasonMessage);
        latestContextRef.current.onError?.(reasonMessage);
      }
      void refreshOidcConfig();
    },
    [clearPopupTimers, refreshOidcConfig]
  );

  // Detect when user returns from Telegram app/popup to browser tab without postMessage completing
  useEffect(() => {
    if (!popupWaiting) return;
    const handleReturnToTab = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const elapsed = Date.now() - popupAttemptStartedAtRef.current;
      if (elapsed < 1_500) return;

      if (focusGraceTimerRef.current) clearTimeout(focusGraceTimerRef.current);
      const currentAttempt = attemptSeqRef.current;
      focusGraceTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || currentAttempt !== attemptSeqRef.current) return;
        setShowRedirectFallbackHint(true);
        setStatusMessage(
          latestContextRef.current.isRtl
            ? 'لم يصل تأكيد النافذة المنبثقة بعد. استخدم المتابعة عبر التحويل المباشر لإكمال الدخول فوراً.'
            : 'Popup confirmation did not return automatically. Use Direct Redirect below to finish signing in.'
        );
      }, 1_400);
    };

    window.addEventListener('focus', handleReturnToTab);
    document.addEventListener('visibilitychange', handleReturnToTab);
    return () => {
      window.removeEventListener('focus', handleReturnToTab);
      document.removeEventListener('visibilitychange', handleReturnToTab);
    };
  }, [popupWaiting]);

  const handleOidcResult = useCallback(
    async (result: TelegramOidcAuthResult, expectedAttemptSeq: number) => {
      if (!mountedRef.current || expectedAttemptSeq !== attemptSeqRef.current) return;
      clearPopupTimers();
      setPopupWaiting(false);
      setShowRedirectFallbackHint(false);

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
        const res = await fetchWithTimeout(
          '/api/auth/telegram/login',
          {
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
          },
          LOGIN_FETCH_TIMEOUT_MS
        );

        const data = (await res.json().catch(() => ({}))) as TelegramLoginSuccessResponse;
        if (!mountedRef.current || expectedAttemptSeq !== attemptSeqRef.current) return;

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
        if (!mountedRef.current || expectedAttemptSeq !== attemptSeqRef.current) return;
        void refreshOidcConfig();
        const isAbort = err?.name === 'AbortError';
        const errMsg = isAbort
          ? ctx.isRtl
            ? 'انتهت مهلة الاتصال بالخادم أثناء التحقق من تيليغرام. حاول مجدداً أو استخدم تحويل OIDC.'
            : 'Timed out verifying Telegram OIDC token with server. Please retry or use OIDC Redirect.'
          : err?.message ||
            (ctx.isRtl ? 'حدث خطأ أثناء الاتصال بالخادم.' : 'Network error verifying Telegram OIDC token.');
        setAuthenticating(false);
        setStatusMessage(null);
        setInlineError(errMsg);
        ctx.onError?.(errMsg);
      }
    },
    [clearPopupTimers, refreshOidcConfig]
  );

  const handleOidcLoginClick = () => {
    setInlineError(null);
    latestContextRef.current.onAttemptStart?.();

    if (!config?.isConfigured || !config.clientId || !config.nonce) {
      if (config?.supportsRedirectCodeFlow) {
        navigateTopToAuthorize();
        return;
      }
      const msg = isRtl
        ? `إعدادات Telegram OIDC غير مكتملة للبوت @${config?.botUsername || 'CommunityOutcomeBot'}.`
        : `Telegram OIDC configuration is incomplete for @${config?.botUsername || 'CommunityOutcomeBot'}.`;
      setInlineError(msg);
      onError?.(msg);
      return;
    }

    // Prefer full-page PKCE Authorization Code redirect on mobile / Telegram WebView / missing SDK
    const tgAuth = window.Telegram?.Login?.auth;
    if (config.supportsRedirectCodeFlow && (shouldPreferOidcRedirectFlow() || !tgAuth)) {
      navigateTopToAuthorize();
      return;
    }

    if (!tgAuth) {
      const msg = isRtl
        ? 'تعذر تهيئة Telegram OpenID Connect SDK. أعد تحميل الصفحة ثم حاول مجدداً.'
        : 'Telegram OpenID Connect SDK is not ready yet. Reload and try again.';
      setInlineError(msg);
      onError?.(msg);
      return;
    }

    clearPopupTimers();
    const attemptSeq = ++attemptSeqRef.current;
    popupAttemptStartedAtRef.current = Date.now();
    setAuthenticating(true);
    setPopupWaiting(true);
    setShowRedirectFallbackHint(false);
    setStatusMessage(
      isRtl ? 'بانتظار تأكيد تسجيل الدخول في نافذة تيليغرام...' : 'Waiting for Telegram OpenID Connect confirmation...'
    );

    hintTimerRef.current = setTimeout(() => {
      if (!mountedRef.current || attemptSeq !== attemptSeqRef.current) return;
      setShowRedirectFallbackHint(true);
    }, POPUP_HINT_DELAY_MS);

    hardTimeoutTimerRef.current = setTimeout(() => {
      if (!mountedRef.current || attemptSeq !== attemptSeqRef.current) return;
      cancelPendingAttempt(
        latestContextRef.current.isRtl
          ? 'انتهت مهلة انتظار نافذة تيليغرام المنبثقة. اضغط «متابعة عبر تحويل OIDC» لإتمام الدخول مباشرة.'
          : 'Telegram popup confirmation timed out. Use "OIDC Redirect" to complete sign-in directly.'
      );
    }, POPUP_HARD_TIMEOUT_MS);

    // Detect synchronous popup blocking (window.open returning null), since telegram-login.js
    // silently ignores blocked popups and never invokes its callback.
    let popupBlocked = false;
    const origWindowOpen = typeof window !== 'undefined' ? window.open : undefined;
    if (origWindowOpen) {
      window.open = function patchedOpen(...args: Parameters<typeof window.open>) {
        const opened = origWindowOpen.apply(window, args);
        if (!opened) {
          popupBlocked = true;
        }
        return opened;
      };
    }

    try {
      tgAuth(
        {
          client_id: config.clientId,
          nonce: config.nonce,
          request_access: ['write'],
          lang: isRtl ? 'ar' : 'en'
        },
        (result) => {
          void handleOidcResult(result, attemptSeq);
        }
      );
    } catch (err: any) {
      clearPopupTimers();
      setPopupWaiting(false);
      setShowRedirectFallbackHint(false);
      setAuthenticating(false);
      setStatusMessage(null);
      const errMsg = err?.message || 'Unable to launch Telegram OpenID Connect popup.';
      setInlineError(errMsg);
      onError?.(errMsg);
      return;
    } finally {
      if (origWindowOpen) {
        window.open = origWindowOpen;
      }
    }

    if (popupBlocked) {
      attemptSeqRef.current += 1;
      clearPopupTimers();
      setPopupWaiting(false);
      setShowRedirectFallbackHint(false);
      if (config.supportsRedirectCodeFlow) {
        navigateTopToAuthorize();
      } else {
        setAuthenticating(false);
        setStatusMessage(null);
        const blockedMsg = isRtl
          ? 'قام المتصفح بحظر النافذة المنبثقة لتيليغرام. اسمح بالنوافذ المنبثقة أو فعّل تحويل OIDC.'
          : 'Your browser blocked the Telegram popup window. Allow popups or use OIDC Redirect.';
        setInlineError(blockedMsg);
        onError?.(blockedMsg);
      }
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

  const visibleError = inlineError || configLoadError || (!config?.supportsRedirectCodeFlow ? sdkLoadError : null);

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
              onClick={() => {
                setInlineError(null);
                latestContextRef.current.onAttemptStart?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#229ED9]/35 bg-[#229ED9]/10 hover:bg-[#229ED9]/20 px-3 py-2 text-xs font-medium text-sky-200 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>{isRtl ? 'متابعة عبر تحويل OIDC' : 'OIDC Redirect'}</span>
            </a>
          )}
        </div>

        {authenticating && statusMessage && (
          <div className="w-full rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200 space-y-2">
            <div className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400 shrink-0" />
              <span>{statusMessage}</span>
            </div>
            {popupWaiting && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {showRedirectFallbackHint && config?.supportsRedirectCodeFlow && (
                  <button
                    type="button"
                    onClick={navigateTopToAuthorize}
                    className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/40 bg-sky-500/20 hover:bg-sky-500/30 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span>{isRtl ? 'المتابعة عبر التحويل المباشر' : 'Switch to Direct Redirect'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => cancelPendingAttempt()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-600/60 bg-slate-900/70 hover:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 transition-colors"
                >
                  <X className="h-3 w-3 shrink-0" />
                  <span>{isRtl ? 'إلغاء' : 'Cancel'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {!authenticating && statusMessage && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {visibleError && (
          <div className="w-full rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span>{visibleError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setInlineError(null);
                setSdkLoadError(null);
                setConfigLoadError(null);
                latestContextRef.current.onAttemptStart?.();
                void refreshOidcConfig().then((cfg) => {
                  if (cfg) {
                    void ensureTelegramOidcSdkLoaded(cfg.sdkUrl || TELEGRAM_LOGIN_SDK_URL)
                      .then(() => {
                        if (mountedRef.current) {
                          setSdkReady(true);
                          setSdkLoadError(null);
                        }
                      })
                      .catch(() => {
                        if (mountedRef.current) {
                          setSdkReady(false);
                        }
                      });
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

        {config && !config.isConfigured && !configLoadError && (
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
