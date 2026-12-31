import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { STORIES } from '@/lib/stories';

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

  const stories = STORIES.map((s) => ({
    id: s.id,
    category: s.category,
    title: s.title,
    opponent_name: s.opponent_name,
    redline: s.redline,
    invert_hint: s.invert_hint,
    variants: s.variants.map((v) => ({
      id: v.id,
      hidden_agenda: v.hidden_agenda,
      trap_clause: v.trap_clause,
      opening_hint: v.opening_hint,
      opening_line: v.opening_line,
      player_ammo: v.player_ammo,
    })),
  }));

  return NextResponse.json(
    { stories },
    { headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' } }
  );
}
