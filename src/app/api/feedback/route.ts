import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: '回饋內容格式有誤。' },
      { status: 400 }
    );
  }

  // Honeypot field: silently accept automated submissions without forwarding.
  const honeypot =
    typeof body.website === 'string' ? body.website.trim() : '';
  if (honeypot) {
    return NextResponse.json({ ok: true });
  }

  const message =
    typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return NextResponse.json(
      { ok: false, error: '請先寫下你的意見或建議。' },
      { status: 400 }
    );
  }
  if (message.length > 2000) {
    return NextResponse.json(
      { ok: false, error: '內容請控制在兩千字以內。' },
      { status: 400 }
    );
  }

  const contact =
    typeof body.contact === 'string' ? body.contact.trim().slice(0, 200) : '';
  const storyId =
    typeof body.storyId === 'string' ? body.storyId.trim().slice(0, 32) : '';
  const pageUrl =
    typeof body.pageUrl === 'string' ? body.pageUrl.trim().slice(0, 500) : '';

  const webhookUrl = process.env.FEEDBACK_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    console.warn(
      '[/api/feedback] FEEDBACK_WEBHOOK_URL is not configured; feedback was not forwarded.'
    );
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: '回饋信箱尚未完成連線設定，暫時無法送出。',
      },
      { status: 503 }
    );
  }

  const payload = {
    app: '5lines',
    secret: process.env.FEEDBACK_SECRET?.trim() || '',
    message,
    contact,
    storyId,
    pageUrl,
    createdAt: new Date().toISOString(),
    userAgent: req.headers.get('user-agent') || '',
  };

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      console.error(`[/api/feedback] Webhook returned HTTP ${res.status}`);
      return NextResponse.json(
        { ok: false, error: '送出時遇到問題，請稍後再試。' },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[/api/feedback] Webhook fetch failed:', err);
    return NextResponse.json(
      { ok: false, error: '暫時無法連線至回饋信箱，請稍後再試。' },
      { status: 502 }
    );
  }
}
