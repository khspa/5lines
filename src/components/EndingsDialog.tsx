'use client';

import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import type { EndingKind, PublicStoryDefinition } from '@/lib/types';

const ENDING_META: ReadonlyArray<{
  kind: EndingKind;
  title: string;
  trigger: string;
}> = [
  {
    kind: 'win',
    title: '動搖成功',
    trigger: '累計動搖達三分，並識破封堵本局文字暗門。',
  },
  {
    kind: 'pyrrhic',
    title: '險勝',
    trigger: '五句內動搖對手，但未能封堵本局文字暗門。',
  },
  {
    kind: 'invert',
    title: '反轉結局',
    trigger: '放棄索求放行，轉而真心提出留下或共同承擔。',
  },
  {
    kind: 'fail',
    title: '未能動搖',
    trigger: '五句用盡仍未動搖，或兩度觸犯禁忌紅線。',
  },
] as const;

interface EndingsDialogProps {
  story: PublicStoryDefinition | null;
  unlocked: EndingKind[];
  bestLines?: number;
  onClose: () => void;
}

export default function EndingsDialog({
  story,
  unlocked,
  bestLines,
  onClose,
}: EndingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (story) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [story]);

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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="m-auto"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {story && (
        <div className="p-7 sm:p-9">
          <div className="flex items-start justify-between gap-4 border-b border-rule pb-4">
            <div className="min-w-0">
              <p className="text-xs tracking-[0.18em] text-muted">結局紀錄</p>
              <h2
                id={titleId}
                className="mt-1 font-kai text-2xl tracking-wide text-ink"
              >
                {story.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="關閉結局紀錄"
              className="p-1 text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          <ul className="divide-y divide-rule">
            {ENDING_META.map((item) => {
              const isUnlocked = unlocked.includes(item.kind);
              return (
                <li key={item.kind} className="py-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={`h-[7px] w-[7px] shrink-0 rounded-full border ${
                          isUnlocked
                            ? 'border-ink bg-ink'
                            : 'border-[#c4c4bd] bg-transparent'
                        }`}
                      />
                      <span
                        className={`font-kai text-lg tracking-wide ${
                          isUnlocked ? 'text-ink' : 'text-muted'
                        }`}
                      >
                        {item.title}
                      </span>
                    </div>
                    <span
                      className={`text-xs tracking-widest ${
                        isUnlocked ? 'text-ink' : 'text-muted'
                      }`}
                    >
                      {isUnlocked ? '已通關' : '未解鎖'}
                    </span>
                  </div>
                  <p className="mt-1.5 pl-[17px] text-xs leading-relaxed text-muted">
                    {item.trigger}
                  </p>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 flex items-center justify-between gap-4 border-t border-rule pt-4">
            <span className="text-xs tracking-widest text-muted">
              {typeof bestLines === 'number'
                ? `最短通關：${bestLines} 句`
                : '尚未通關'}
            </span>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="ink-button"
            >
              關閉
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
