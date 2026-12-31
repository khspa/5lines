'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

const FORMSPREE_ENDPOINT = 'https://formspree.io/f/xyejoraj';
const ITCH_DISCUSS_URL = 'https://hk-gg.itch.io/';
const PROJECT_ID = 'sway';

export function FeedbackIconButton({
  onClick,
  className = '',
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="意見回饋"
      title="意見回饋"
      className={`inline-flex shrink-0 items-center justify-center p-1 text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    </button>
  );
}

const PROMPT_SUBJECT = '[可公開題目]';

interface FeedbackDialogProps {
  open: boolean;
  mode?: 'feedback' | 'prompt';
  storyId?: string;
  onClose: () => void;
}

export default function FeedbackDialog({
  open,
  mode = 'feedback',
  onClose,
}: FeedbackDialogProps) {
  const isPromptMode = mode === 'prompt';
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const subjectId = useId();
  const messageId = useId();
  const honeypotId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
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
      if (isPromptMode) {
        setSubject(PROMPT_SUBJECT);
      }
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isPromptMode]);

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
    const trimmedMessage = message.trim();
    if (!trimmedMessage) {
      setStatus('error');
      setErrorText('請先填寫內容。');
      return;
    }

    const finalSubject = isPromptMode ? PROMPT_SUBJECT : subject.trim();

    // Silent honeypot drop for bots.
    if (website.trim()) {
      setStatus('sent');
      setSubject(isPromptMode ? PROMPT_SUBJECT : '');
      setMessage('');
      setWebsite('');
      return;
    }

    setSubmitting(true);
    setStatus('idle');
    setErrorText('');

    try {
      const res = await fetch(FORMSPREE_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          project: PROJECT_ID,
          subject: finalSubject,
          message: trimmedMessage,
          pageUrl: typeof window !== 'undefined' ? window.location.href : '',
        }),
      });

      if (!res.ok) {
        setStatus('error');
        setErrorText('暫時未能送出，請稍後再試。');
        return;
      }

      setStatus('sent');
      setSubject(isPromptMode ? PROMPT_SUBJECT : '');
      setMessage('');
      setWebsite('');
    } catch {
      setStatus('error');
      setErrorText('暫時未能送出，請稍後再試。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="m-auto"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="p-7 sm:p-9">
        <div className="flex items-start justify-between gap-4 border-b border-rule pb-4">
          <h1
            id={titleId}
            className="font-kai text-2xl tracking-wider text-ink"
          >
            {isPromptMode ? '匿名提供題目' : '意見回饋'}
          </h1>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={isPromptMode ? '關閉題目投稿' : '關閉意見回饋'}
            className="p-1 text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {status === 'sent' ? (
          <div className="py-10 text-start">
            <p className="font-kai text-xl text-ink">
              {isPromptMode
                ? '已收到，謝謝你的題目。'
                : '已收到，謝謝你的意見。'}
            </p>
            {ITCH_DISCUSS_URL && !isPromptMode && (
              <p className="mt-4 text-xs text-muted">
                <a
                  href={ITCH_DISCUSS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                >
                  或前往 itch.io →
                </a>
              </p>
            )}
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="ink-button mt-8"
            >
              關閉
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label
                htmlFor={subjectId}
                className="block text-sm text-muted"
              >
                {isPromptMode ? '主旨' : '主旨（選填）'}
              </label>
              <input
                id={subjectId}
                name="subject"
                type="text"
                value={isPromptMode ? PROMPT_SUBJECT : subject}
                readOnly={isPromptMode}
                onChange={(e) => {
                  if (!isPromptMode) setSubject(e.target.value);
                }}
                placeholder="問題回報／想法建議"
                maxLength={200}
                className={`mt-1 w-full border-0 border-b border-rule bg-transparent px-2 py-2 text-base placeholder:text-muted focus:border-ink focus:outline-none ${
                  isPromptMode ? 'text-muted cursor-default' : 'text-ink'
                }`}
              />
            </div>

            <div>
              <label
                htmlFor={messageId}
                className="block text-sm text-muted"
              >
                內容
              </label>
              <textarea
                id={messageId}
                name="message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  isPromptMode
                    ? '寫下你想練習的對象與情境，例如：怎樣跟長輩說今年不回家過年'
                    : '寫下你遇到的問題或遊玩感受'
                }
                maxLength={2000}
                required
                autoFocus
                className="underline-composer mt-1 px-2 py-2"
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
              {ITCH_DISCUSS_URL ? (
                <a
                  href={ITCH_DISCUSS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
                >
                  或前往 itch.io →
                </a>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={submitting}
                className="ink-button"
              >
                {submitting ? '送出中……' : '送出'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
