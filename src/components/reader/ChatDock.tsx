'use client';

import { useEffect, useRef } from 'react';
import { Chat, type ChatExtras } from '@/components/chat/Chat';

/** Beside the text on wide screens, a bottom sheet on phones. */
export function ChatDock({ groupId, isAdmin, onClose, ...extras }: { groupId: string; isAdmin: boolean; onClose: () => void } & ChatExtras) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <aside
      aria-label="Group discussion"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="fixed inset-x-0 bottom-0 z-40 flex h-[75dvh] flex-col rounded-t-xl border border-rule bg-ash p-3 text-ink shadow-2xl lg:static lg:h-auto lg:w-96 lg:flex-none lg:rounded-none lg:shadow-none"
    >
      <div className="flex items-center justify-between">
        <h2 className="!text-lg">Discussion</h2>
        <button ref={close} type="button" className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      <Chat groupId={groupId} isAdmin={isAdmin} className="flex-1" {...extras} />
    </aside>
  );
}
