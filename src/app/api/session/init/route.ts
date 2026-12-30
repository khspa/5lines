import { NextRequest, NextResponse } from 'next/server';
import { getGeminiApiKey, runDynamicSessionInit } from '@/lib/judge';
import { isStoryId, STORY_MAP } from '@/lib/stories';
import type { SessionInitResponse } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 10;

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: '請求格式有誤，請再試一次。' },
      { status: 400 }
    );
  }

  const storyId = body.storyId;
  if (!isStoryId(storyId)) {
    return NextResponse.json(
      { error: '找不到指定的劇本。' },
      { status: 400 }
    );
  }

  const previousVariantId =
    typeof body.previousVariantId === 'string'
      ? body.previousVariantId.trim().slice(0, 40)
      : undefined;

  const story = STORY_MAP[storyId];
  const apiKey = getGeminiApiKey();
  const startedAt = Date.now();

  const { session, fallback, model } = await runDynamicSessionInit({
    story,
    apiKey,
    previousVariantId,
  });

  console.info(
    `[/api/session/init] story=${storyId} variant=${session.variantId} prev=${previousVariantId || '-'} fallback=${fallback} model=${model} ms=${Date.now() - startedAt}`
  );

  const payload: SessionInitResponse = {
    storyId,
    variantId: session.variantId || story.variants[0].id,
    fallback,
    player_ammo: session.player_ammo,
    hidden_agenda: session.hidden_agenda,
    trap_clause: session.trap_clause,
    opening_line: session.opening_line,
    seed_angle: session.seed_angle,
    turn3_twist: session.turn3_twist,
    turn3_twist_swayed: session.turn3_twist_swayed,
  };

  return NextResponse.json(payload);
}
