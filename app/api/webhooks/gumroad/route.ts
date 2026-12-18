import { NextResponse } from 'next/server';

const RETIRED_PAYLOAD = {
  success: false,
  error: 'Gumroad billing integration has been retired. Use Whop (/api/webhooks/whop).'
};

export async function POST() {
  return NextResponse.json(RETIRED_PAYLOAD, { status: 410 });
}

export async function GET() {
  return NextResponse.json(RETIRED_PAYLOAD, { status: 410 });
}
