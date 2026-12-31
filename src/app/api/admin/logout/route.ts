import { NextResponse } from 'next/server';
import { ADMIN_COOKIE_NAME, getAdminCookieOptions } from '@/lib/adminAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const res = NextResponse.json(
    { ok: true },
    { headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' } }
  );
  res.cookies.set(ADMIN_COOKIE_NAME, '', getAdminCookieOptions(0));
  return res;
}
