import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';
import { SupportTicketCategory } from '@/lib/types';
import {
  COMPANY_NAME,
  COMPANY_SUPPORT_EMAIL,
  buildSupportMailto
} from '@/lib/constants/legal';

const VALID_CATEGORIES = new Set<SupportTicketCategory>([
  'bug',
  'question',
  'privacy',
  'billing',
  'abuse',
  'repair'
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const isAdmin = authUser.platformRole === 'platform_admin';
    const tickets = dbOperations.getSupportTicketsForUser(authUser.id, isAdmin);
    return NextResponse.json({
      success: true,
      supportEmail: COMPANY_SUPPORT_EMAIL,
      tickets
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const clientIp = getClientIp(req);
    const rl = await checkRateLimitAsync(
      { key: `support_submit:${clientIp}`, limit: 10, windowMs: 10 * 60_000 },
      env
    );
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too many support requests submitted recently. Please wait or email us directly.'
        },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);

    const parsedBody = await safeParseJsonBody<{
      name?: string;
      email?: string;
      category?: string;
      subject?: string;
      message?: string;
      pageUrl?: string;
    }>(req);

    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }

    const rawCategory = sanitizeText(parsedBody.data.category, 30).toLowerCase() as SupportTicketCategory;
    const category: SupportTicketCategory = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'question';

    const email = sanitizeText(parsedBody.data.email || authUser?.email, 180).toLowerCase();
    const name = sanitizeText(parsedBody.data.name || authUser?.name, 120);
    const subject = sanitizeText(parsedBody.data.subject, 160);
    const message = sanitizeText(parsedBody.data.message, 4000);
    const pageUrl = sanitizeText(parsedBody.data.pageUrl, 300);

    if (!email || !EMAIL_RE.test(email)) {
      return NextResponse.json(
        { success: false, error: 'A valid reply email address is required.' },
        { status: 400 }
      );
    }
    if (subject.length < 3) {
      return NextResponse.json(
        { success: false, error: 'Please provide a brief subject (at least 3 characters).' },
        { status: 400 }
      );
    }
    if (message.length < 10) {
      return NextResponse.json(
        { success: false, error: 'Please describe your issue or question (at least 10 characters).' },
        { status: 400 }
      );
    }

    let emailDelivered = false;
    let emailError: string | undefined;
    const resendApiKey = env.RESEND_API_KEY?.trim();
    const emailFrom =
      env.EMAIL_FROM?.trim() || `${COMPANY_NAME} <noreply@community-outcome.ghazghazibahaeddin.workers.dev>`;

    if (resendApiKey) {
      try {
        const html =
          `<p><strong>${COMPANY_NAME} Support Request (${escapeHtml(category.toUpperCase())})</strong></p>` +
          `<p><strong>From:</strong> ${escapeHtml(name || 'Guest')} (${escapeHtml(email)})</p>` +
          (authUser ? `<p><strong>User ID:</strong> ${escapeHtml(authUser.id)}</p>` : '') +
          (pageUrl ? `<p><strong>Page:</strong> ${escapeHtml(pageUrl)}</p>` : '') +
          `<p><strong>Subject:</strong> ${escapeHtml(subject)}</p>` +
          `<hr/>` +
          `<pre style="white-space:pre-wrap;font-family:sans-serif">${escapeHtml(message)}</pre>`;
        const text =
          `${COMPANY_NAME} Support Request (${category.toUpperCase()})\n` +
          `From: ${name || 'Guest'} (${email})\n` +
          (authUser ? `User ID: ${authUser.id}\n` : '') +
          (pageUrl ? `Page: ${pageUrl}\n` : '') +
          `Subject: ${subject}\n\n${message}`;

        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [COMPANY_SUPPORT_EMAIL],
            reply_to: email,
            subject: `[${COMPANY_NAME} · ${category}] ${subject}`,
            html,
            text
          })
        });
        if (resendRes.ok) {
          emailDelivered = true;
        } else {
          const errBody = await resendRes.text().catch(() => '');
          emailError = `HTTP ${resendRes.status}: ${errBody.slice(0, 120)}`;
        }
      } catch (err: unknown) {
        emailError = err instanceof Error ? err.message : 'Resend delivery failed';
      }
    }

    const ticket = dbOperations.createSupportTicket({
      userId: authUser?.id,
      name: name || undefined,
      email,
      category,
      subject,
      message,
      pageUrl: pageUrl || undefined,
      emailDelivered,
      emailError
    });

    if (authUser) {
      const dbRef = getDatabase();
      dbRef.auditLogs.unshift({
        id: `aud_${Date.now()}_${ticket.referenceCode}`,
        communityId: 'platform',
        actorId: authUser.id,
        action: `support_ticket_${category}`,
        details: `${ticket.referenceCode}: ${subject}`,
        timestamp: new Date().toISOString()
      });
      saveDatabase(dbRef);
    }

    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to save support request.' },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        supportEmail: COMPANY_SUPPORT_EMAIL,
        mailtoFallback: buildSupportMailto(`[${ticket.referenceCode}] ${subject}`),
        ticket
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
