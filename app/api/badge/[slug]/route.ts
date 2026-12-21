import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function estimateTextWidth(text: string): number {
  return Math.max(40, Math.round(text.length * 6.7 + 16));
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env || context);
  try {
    const { slug } = await context.params;
    let decoded = slug || '';
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw slug if malformed percent-encoding
    }
    const cleanSlug = decoded.trim().toLowerCase();
    const metric = (new URL(req.url).searchParams.get('metric') || 'outcomes').toLowerCase();

    await ensureDatabaseHydrated(env);
    const db = getDatabase();
    const community = (db.communities || []).find(
      (c) =>
        String(c?.slug || '').toLowerCase() === cleanSlug ||
        String(c?.id || '').toLowerCase() === cleanSlug
    );

    let leftLabel = 'Community OS';
    let rightLabel = 'Not found';
    let accent = '#64748b';

    if (community) {
      if (metric === 'members') {
        const count = (db.memberships || []).filter(
          (m) => m.communityId === community.id && m.moderationStatus !== 'suspended' && (!m.status || m.status === 'verified')
        ).length;
        rightLabel = `${count} verified member${count === 1 ? '' : 's'}`;
        accent = '#4f46e5';
      } else if (metric === 'tasks') {
        const count = (db.tasks || []).filter((t) => t.communityId === community.id && t.status === 'completed').length;
        rightLabel = `${count} completed task${count === 1 ? '' : 's'}`;
        accent = '#0284c7';
      } else {
        const count = (db.contributions || []).filter(
          (c) => c.communityId === community.id && c.reviewStatus === 'verified'
        ).length;
        rightLabel = `${count} verified outcome${count === 1 ? '' : 's'}`;
        accent = '#059669';
      }
      const rawName = String(community.name || community.slug || community.id || 'Community');
      leftLabel = rawName.length > 22 ? `${rawName.slice(0, 21)}…` : rawName;
    }

    const leftWidth = estimateTextWidth(leftLabel);
    const rightWidth = estimateTextWidth(rightLabel);
    const totalWidth = leftWidth + rightWidth;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="22" role="img" aria-label="${escapeXml(leftLabel)}: ${escapeXml(rightLabel)}">
  <linearGradient id="g" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".12"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="22" rx="4" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftWidth}" height="22" fill="#0f172a"/>
    <rect x="${leftWidth}" width="${rightWidth}" height="22" fill="${accent}"/>
    <rect width="${totalWidth}" height="22" fill="url(#g)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${Math.round(leftWidth / 2)}" y="15">${escapeXml(leftLabel)}</text>
    <text x="${Math.round(leftWidth + rightWidth / 2)}" y="15" font-weight="600">${escapeXml(rightLabel)}</text>
  </g>
</svg>`;

    return new NextResponse(svg, {
      status: community ? 200 : 404,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch {
    const fallback = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="22"><rect width="180" height="22" rx="4" fill="#0f172a"/><text x="90" y="15" fill="#fff" text-anchor="middle" font-family="sans-serif" font-size="11">Community OS</text></svg>`;
    return new NextResponse(fallback, {
      status: 500,
      headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' }
    });
  }
}
