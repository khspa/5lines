import { NextRequest, NextResponse } from 'next/server';
import { recordStoryOutcome } from '@/lib/statsStore';
import { isStoryId } from '@/lib/stories';
import type { EndingKind } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_OUTCOMES = new Set<EndingKind>([
  'win',
  'pyrrhic',
  'invert',
  'fail',
]);

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: '請求格式有誤。' }, { status: 400 });
  }

  const storyId = body.storyId;
  if (!isStoryId(storyId)) {
    return NextResponse.json({ error: '找不到指定的題目。' }, { status: 400 });
  }

  const outcome = body.outcome;
  if (typeof outcome !== 'string' || !VALID_OUTCOMES.has(outcome as EndingKind)) {
    return NextResponse.json({ error: '無效的結局代碼。' }, { status: 400 });
  }

  const linesUsed = body.linesUsed;
  if (
    typeof linesUsed !== 'number' ||
    !Number.isInteger(linesUsed) ||
    linesUsed < 1 ||
    linesUsed > 5
  ) {
    return NextResponse.json({ error: '句數必須為 1 至 5 的整數。' }, { status: 400 });
  }

  const result = await recordStoryOutcome({
    storyId,
    outcome: outcome as EndingKind,
    linesUsed,
  });

  return NextResponse.json(result, {
    headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' },
  });
}
