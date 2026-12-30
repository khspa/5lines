import { NextRequest, NextResponse } from 'next/server';
import {
  getGeminiApiKey,
  resolveEnding,
  runDualRoleJudge,
  sanitizeSessionData,
  TOTAL_TURNS,
} from '@/lib/judge';
import { isStoryId, STORY_MAP } from '@/lib/stories';
import type { HistoryEntry, TurnResponse } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 35;

function sanitizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: HistoryEntry[] = [];
  for (const item of raw.slice(-16)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const role =
      record.role === 'model'
        ? 'model'
        : record.role === 'user'
          ? 'user'
          : null;
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    if (role && text) {
      entries.push({ role, text: text.slice(0, 600) });
    }
  }
  return entries;
}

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

  const userMessage =
    typeof body.userMessage === 'string' ? body.userMessage.trim() : '';
  if (!userMessage) {
    return NextResponse.json(
      { error: '請先寫下你想說的話。' },
      { status: 400 }
    );
  }
  if (userMessage.length > 400) {
    return NextResponse.json(
      { error: '每一句話請控制在四百字以內。' },
      { status: 400 }
    );
  }

  const rawTurn = Number(body.turn);
  const turn =
    Number.isFinite(rawTurn) && rawTurn >= 1 && rawTurn <= TOTAL_TURNS
      ? Math.floor(rawTurn)
      : 1;

  const rawScore = Number(body.score);
  const score = Number.isFinite(rawScore) ? Math.floor(rawScore) : 0;
  const caughtTrap = Boolean(body.caughtTrap);
  const rawBroken = Number(body.ruleBrokenCount);
  const ruleBrokenCount =
    Number.isFinite(rawBroken) && rawBroken >= 0 ? Math.floor(rawBroken) : 0;
  const previousMood =
    typeof body.previous_mood === 'string'
      ? body.previous_mood.trim().slice(0, 12)
      : '';
  const history = sanitizeHistory(body.history);

  if (ruleBrokenCount >= 2) {
    return NextResponse.json(
      { error: '這場對話已因觸犯禁忌而終止。' },
      { status: 409 }
    );
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return NextResponse.json(
      { error: '尚未設定對話金鑰，暫時無法與對手交談。' },
      { status: 503 }
    );
  }

  const story = STORY_MAP[storyId];
  const session = sanitizeSessionData(body.session, story);

  try {
    const startedAt = Date.now();
    const { output, model, isCantonese } = await runDualRoleJudge({
      apiKey,
      story,
      session,
      turn,
      score,
      caughtTrap,
      ruleBrokenCount,
      previousMood,
      history,
      userMessage,
    });

    const nextScore = score + output.delta;
    const nextCaughtTrap = caughtTrap || output.caught_trap;
    const nextRuleBrokenCount = ruleBrokenCount + (output.rule_broken ? 1 : 0);
    const ending = resolveEnding({
      story,
      session,
      turn,
      score: nextScore,
      caughtTrap: nextCaughtTrap,
      ruleBrokenCount: nextRuleBrokenCount,
      invertTriggered: output.invert_triggered,
    });

    // Ensure Turn 3 twist always aligns with actual mood/score and never echoes the unswayed static line when already swayed.
    const defaultUnswayedTwist =
      session.turn3_twist || story.variants[0].turn3_twist;
    const defaultSwayedTwist =
      session.turn3_twist_swayed || story.variants[0].turn3_twist_swayed;
    const rawTwist = output.turn_twist;
    const echoedUnswayed =
      nextScore >= 2 && rawTwist === defaultUnswayedTwist;
    const turnTwist =
      !ending && turn === 2
        ? !rawTwist || echoedUnswayed
          ? nextScore >= 2
            ? defaultSwayedTwist
            : defaultUnswayedTwist
          : rawTwist
        : '';

    console.info(
      `[/api/turn] story=${storyId} variant=${session.variantId || '-'} turn=${turn} model=${model} yue=${isCantonese} prevMood=${previousMood || '-'} mood=${output.mood} delta=${output.delta} broken=${output.rule_broken} trap=${output.caught_trap} invert=${output.invert_triggered} ending=${ending?.kind || '-'} ms=${Date.now() - startedAt}`
    );

    const payload: TurnResponse = {
      turn,
      action: output.action,
      line: output.line,
      mood: output.mood,
      turn_twist: turnTwist,
      delta: output.delta,
      rule_broken: output.rule_broken,
      caught_trap: output.caught_trap,
      invert_triggered: output.invert_triggered,
      note: output.note,
      margin_note: output.margin_note,
      nextScore,
      nextCaughtTrap,
      nextRuleBrokenCount,
      isFinished: ending !== null,
      ending,
    };

    return NextResponse.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[/api/turn] Failed story=${storyId} turn=${turn}: ${msg}`);
    const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
    return NextResponse.json(
      {
        error: isQuota
          ? '對手此刻暫時分神，請稍候片刻再說一次。'
          : '對話連線暫時中斷，請再說一次。',
      },
      { status: isQuota ? 429 : 502 }
    );
  }
}
