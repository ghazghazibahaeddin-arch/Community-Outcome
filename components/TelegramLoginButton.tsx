'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
  className = ''
}) => {
  const [config, setConfig] = useState<{
    botUsername: string;
    clientId: string;
    isConfigured: boolean;
  } | null>(null);
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/telegram/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success) {
          setConfig({
            botUsername: String(data.botUsername || 'CommunityOutcomeBot').replace(/^@/, ''),
            clientId: String(data.clientId || '9018720052'),
            isConfigured: Boolean(data.isConfigured)
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConfig({
            botUsername: 'CommunityOutcomeBot',
            clientId: '9018720052',
            isConfigured: true
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const authorizeHref = useMemo(() => {
    const params = new URLSearchParams();
    params.set('intent', intent === 'owner' ? 'owner' : 'member');
    if (returnTo) params.set('returnTo', returnTo);
    if (entryTicket) params.set('entryTicket', entryTicket);
    if (inviteCode) params.set('invite', inviteCode);
    return `/api/auth/telegram/authorize?${params.toString()}`;
  }, [intent, returnTo, entryTicket, inviteCode]);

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
        <a
          href={authorizeHref}
          target="_top"
          onClick={() => setNavigating(true)}
          data-testid="telegram-oidc-login-link"
          className={`inline-flex items-center justify-center font-semibold text-white bg-[#229ED9] hover:bg-[#1d8cc2] active:bg-[#1879a8] shadow-sm shadow-sky-950/40 transition-colors select-none ${sizeClasses}`}
        >
          {navigating ? (
            <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          ) : (
            <Send className="h-4 w-4 shrink-0" />
          )}
          <span>{label}</span>
        </a>

        {navigating && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300">
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
            <span>
              {isRtl
                ? 'جاري التحويل إلى تفويض تيليغرام الرسمي...'
                : 'Redirecting to official Telegram authorization...'}
            </span>
          </div>
        )}

        {config && !config.isConfigured && (
          <div className="w-full rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {isRtl
                ? 'إعدادات Telegram Web Login غير مكتملة على الخادم.'
                : `Server Telegram OIDC configuration is incomplete for @${config.botUsername}.`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
