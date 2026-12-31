import { NextResponse } from 'next/server';
import { readAllPublicStats } from '@/lib/statsStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const stats = await readAllPublicStats();
  return NextResponse.json(stats, {
    headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' },
  });
}
