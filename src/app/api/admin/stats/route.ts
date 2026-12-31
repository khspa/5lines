import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { readAllAdminStats } from '@/lib/statsStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return NextResponse.json(
      { error: '尚未登入。' },
      {
        status: 401,
        headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' },
      }
    );
  }

  const data = await readAllAdminStats();
  return NextResponse.json(data, {
    headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' },
  });
}
