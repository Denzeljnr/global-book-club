'use client';

import Link from 'next/link';
import { ChatDock } from './ChatDock';
import type { ChatExtras } from '@/components/chat/Chat';

export function ReaderFrame({
  title,
  theme,
  tools,
  footer,
  group,
  chat,
  onChat,
  chatExtras,
  banner,
  children,
}: {
  title: string;
  theme: string;
  tools: React.ReactNode;
  footer: React.ReactNode;
  group: { id: string; isAdmin: boolean } | null;
  chat: boolean;
  onChat: (open: boolean) => void;
  chatExtras: ChatExtras;
  /** A notice above the text, such as the way back from a quoted passage. */
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={`reader reader-${theme} flex h-dvh flex-col`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-(--edge) px-3 py-2">
        <Link href="/dashboard" className="btn btn-quiet">Back</Link>
        <h1 className="min-w-0 flex-1 truncate !text-lg">{title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {tools}
          {group ? (
            <button type="button" className="btn" aria-expanded={chat} onClick={() => onChat(!chat)}>Discussion</button>
          ) : null}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          {banner}
          <div className="relative flex min-h-0 flex-1">{children}</div>
          <div className="border-t border-(--edge) px-3 py-2">{footer}</div>
        </main>
        {chat && group ? <ChatDock groupId={group.id} isAdmin={group.isAdmin} onClose={() => onChat(false)} {...chatExtras} /> : null}
      </div>
    </div>
  );
}
