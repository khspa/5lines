'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface FeedbackDialogProps {
  open: boolean;
  storyId?: string;
  onClose: () => void;
}

export default function FeedbackDialog({
  open,
  storyId,
  onClose,
}: FeedbackDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const messageId = useId();
  const contactId = useId();
  const honeypotId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sent' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setStatus('idle');
      setErrorText('');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for browsers without <dialog closedby="any"> (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => {
        dialog.removeEventListener('close', handleClose);
      };
    }

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      setStatus('error');
      setErrorText('請先寫下你的意見或建議。');
      return;
    }

    setSubmitting(true);
    setStatus('idle');
    setErrorText('');

    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          contact: contact.trim(),
          storyId: storyId || '',
          pageUrl: typeof window !== 'undefined' ? window.location.href : '',
          website,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };

      if (!res.ok || !data.ok) {
        setStatus('error');
        setErrorText(data.error || '暫時未能送出，請稍後再試。');
        return;
      }

      setStatus('sent');
      setMessage('');
      setContact('');
      setWebsite('');
    } catch {
      setStatus('error');
      setErrorText('暫時無法連線，請稍後再試。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="p-7 sm:p-9">
        <div className="flex items-start justify-between gap-4 border-b border-rule pb-4">
          <div>
            <h1
              id={titleId}
              className="font-kai text-2xl tracking-wider text-ink"
            >
              意見回饋
            </h1>
            <p className="mt-1 text-sm text-muted">
              若某段對話卡頓、劇本讀起來不自然，或有新情境想看，都歡迎寫下來。
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="關閉意見回饋"
            className="p-1 text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {status === 'sent' ? (
          <div className="py-10 text-start">
            <p className="font-kai text-xl text-ink">已收到你的話。</p>
            <p className="mt-2 text-sm text-muted">
              感謝你願意花時間替這五句話寫下批註。
            </p>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="ink-button mt-8"
            >
              返回
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-6">
            <div>
              <label
                htmlFor={messageId}
                className="block text-sm text-muted"
              >
                想說的話
              </label>
              <textarea
                id={messageId}
                name="message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="例如：第三幕的轉折很有感，或者某句回應不太像該角色的口氣……"
                maxLength={2000}
                required
                autoFocus
                className="underline-composer mt-1"
              />
            </div>

            <div>
              <label
                htmlFor={contactId}
                className="block text-sm text-muted"
              >
                聯絡方式（選填）
              </label>
              <input
                id={contactId}
                name="contact"
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="如需回覆，可留下聯絡方式"
                maxLength={200}
                className="mt-1 w-full border-0 border-b border-rule bg-transparent py-2 text-base text-ink placeholder:text-muted focus:border-ink focus:outline-none"
              />
            </div>

            {/* Honeypot field kept off-screen and out of tab order */}
            <div className="sr-only-label" aria-hidden="true">
              <label htmlFor={honeypotId}>請勿填寫</label>
              <input
                id={honeypotId}
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            {status === 'error' && errorText && (
              <p role="alert" className="text-sm text-ochre">
                {errorText}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="text-sm text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
              >
                暫不填寫
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="ink-button"
              >
                {submitting ? '送出中……' : '送出回饋'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
