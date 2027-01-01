'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Cover } from '@/components/Cover';
import { Chat } from './Chat';

type Book = { title: string; author: string; description: string; coverImage: string | null };

/** Book beside the chat on wide screens; Book and Chat tabs on narrow ones. */
export function GroupView({ groupId, isAdmin, book, children }: { groupId: string; isAdmin: boolean; book: Book; children?: React.ReactNode }) {
  const [tab, setTab] = useState<'book' | 'chat'>('chat');
  const router = useRouter();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row md:gap-6">
      <div className="flex gap-2 md:hidden" role="group" aria-label="Show">
        {(['book', 'chat'] as const).map((name) => (
          <button key={name} type="button" aria-pressed={tab === name} className={`btn flex-1 ${tab === name ? '' : 'btn-quiet'}`} onClick={() => setTab(name)}>
            {name === 'book' ? 'Book' : 'Chat'}
          </button>
        ))}
      </div>
      <aside className={`${tab === 'book' ? 'block' : 'hidden'} min-h-0 overflow-y-auto md:block md:w-64 md:flex-none`}>
        <div className="shelf mx-auto w-40 md:mx-0"><Cover book={book} /></div>
        <h2 className="mt-4">{book.title}</h2>
        <p className="mb-2">{book.author}</p>
        <p>{book.description}</p>
        {children}
      </aside>
      <Chat
        groupId={groupId}
        isAdmin={isAdmin}
        className={`${tab === 'chat' ? '' : 'max-md:hidden'} flex-1`}
        onGoToPassage={(message) => router.push(`/read/${message.quote!.bookId}?passage=${message.id}`)}
      />
    </div>
  );
}
