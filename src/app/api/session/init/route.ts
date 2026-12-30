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

  const story = STORY_MAP[storyId];
  const apiKey = getGeminiApiKey();
  const startedAt = Date.now();

  const { session, fallback, model } = await runDynamicSessionInit({
    story,
    apiKey,
  });

  console.info(
    `[/api/session/init] story=${storyId} fallback=${fallback} model=${model} ms=${Date.now() - startedAt}`
  );

  const payload: SessionInitResponse = {
    storyId,
    fallback,
    player_ammo: session.player_ammo,
    hidden_agenda: session.hidden_agenda,
    trap_clause: session.trap_clause,
    opening_line: session.opening_line,
    seed_angle: session.seed_angle,
  };

  return NextResponse.json(payload);
}
