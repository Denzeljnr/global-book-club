'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { MessageDto } from '@/server/services/chat';
import { useMessages } from './useMessages';

const time = (iso: string) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const day = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

function Bubble({ message, isAdmin, onChanged }: { message: MessageDto; isAdmin: boolean; onChanged: () => void }) {
  const [shown, setShown] = useState(false);
  const [mode, setMode] = useState<'' | 'delete' | 'report'>('');
  const [status, setStatus] = useState('');

  async function run(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      setStatus(done);
      setMode('');
      onChanged();
    } catch (error) {
      setStatus((error as Error).message);
    }
  }

  return (
    <li className={`max-w-[92%] ${message.mine ? 'self-end' : 'self-start'}`}>
      <div className={`rounded-md border border-rule px-3 py-2 ${message.mine ? 'bg-[#dfe9e0]' : 'bg-white'}`}>
        <p className="text-sm text-muted">
          <strong className="text-ink">{message.author?.name ?? 'Former member'}</strong>{' '}
          <time dateTime={message.createdAt}>{time(message.createdAt)}</time>
        </p>
        {message.deleted ? (
          <p className="italic text-muted">This message was deleted.</p>
        ) : message.isSpoiler && !shown ? (
          <button type="button" className="linkish" onClick={() => setShown(true)}>Spoiler: tap to show</button>
        ) : (
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
        )}
      </div>
      {!message.deleted ? (
        <div className="flex flex-wrap gap-x-3 text-sm">
          {message.mine || isAdmin ? <button type="button" className="linkish" onClick={() => setMode('delete')}>Delete</button> : null}
          {!message.mine ? <button type="button" className="linkish" onClick={() => setMode('report')}>Report</button> : null}
        </div>
      ) : null}
      {mode === 'delete' ? (
        <div className="notice flex flex-wrap items-center gap-2">
          <span>Delete this message for everyone?</span>
          <button type="button" className="btn btn-danger" onClick={() => run(() => api(`/api/messages/${message.id}`, { method: 'DELETE' }), 'Message deleted.')}>
            Delete message
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setMode('')}>Cancel</button>
        </div>
      ) : null}
      {mode === 'report' ? (
        <form
          method="post"
          className="notice flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const reason = new FormData(event.currentTarget).get('reason');
            void run(() => api(`/api/messages/${message.id}/report`, { method: 'POST', body: { reason } }), 'Report sent to the admin.');
          }}
        >
          <label htmlFor={`reason-${message.id}`} className="label">What is wrong with it?</label>
          <input id={`reason-${message.id}`} name="reason" className="input" required minLength={3} maxLength={500} autoFocus />
          <div className="flex gap-2">
            <button className="btn">Send report</button>
            <button type="button" className="btn btn-quiet" onClick={() => setMode('')}>Cancel</button>
          </div>
        </form>
      ) : null}
      <p role="status" className="hint">{status}</p>
    </li>
  );
}

const STATUS = { connecting: 'Connecting…', live: 'Connected', offline: 'Connection lost. Reconnecting…' };

export function Chat({ groupId, isAdmin, className = '' }: { groupId: string; isAdmin: boolean; className?: string }) {
  const chat = useMessages(groupId);
  const [text, setText] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [unseen, setUnseen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const restore = useRef<number | null>(null);
  const newest = `${chat.messages.at(-1)?.id}:${chat.pending.length}`;
  const seenNewest = useRef(newest);

  const toBottom = () => {
    const box = list.current;
    if (box) box.scrollTop = box.scrollHeight;
    atBottom.current = true;
    setUnseen(false);
  };

  // Follow new messages only when the reader is already near the bottom.
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    if (restore.current !== null) {
      box.scrollTop = box.scrollHeight - restore.current;
      restore.current = null;
    } else if (atBottom.current) box.scrollTop = box.scrollHeight;
    else if (seenNewest.current !== newest) setUnseen(true);
    seenNewest.current = newest;
  }, [chat.messages, chat.pending, newest]);

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    const content = text.trim();
    if (!content) return;
    atBottom.current = true;
    void chat.send(content, spoiler);
    setText('');
    setSpoiler(false);
  }

  return (
    <section aria-label="Discussion" className={`flex min-h-0 flex-col ${className}`}>
      <p role="status" data-testid="connection" className="hint flex items-center gap-2 px-1 text-ink/80">
        <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${chat.connection === 'live' ? 'bg-forest' : 'bg-walnut'}`} />
        {STATUS[chat.connection]}
      </p>
      <div
        ref={list}
        className="min-h-0 flex-1 overflow-y-auto rounded-md border border-rule bg-leaf p-3 text-ink"
        tabIndex={0}
        aria-label="Messages"
        role="log"
        onScroll={(e) => {
          const box = e.currentTarget;
          atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
          if (atBottom.current) setUnseen(false);
        }}
      >
        {chat.hasOlder ? (
          <button
            type="button"
            className="btn btn-quiet mb-3 w-full"
            onClick={() => {
              const box = list.current!;
              restore.current = box.scrollHeight - box.scrollTop;
              void chat.loadOlder();
            }}
          >
            Load earlier messages
          </button>
        ) : null}
        {chat.loading ? <p className="hint">Loading messages…</p> : null}
        {chat.error ? (
          <p className="notice notice-error">
            {chat.error} <button type="button" className="linkish" onClick={chat.loadLatest}>Try again</button>
          </p>
        ) : null}
        {!chat.loading && !chat.error && !chat.messages.length && !chat.pending.length ? (
          <p className="hint">{chat.archived ? 'Nobody wrote in this discussion.' : 'No messages yet. What did you make of the first pages?'}</p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {chat.messages.map((message, index) => {
            const date = day(message.createdAt);
            const previous = chat.messages[index - 1];
            const separator = !previous || day(previous.createdAt) !== date;
            return [
              separator ? (
                <li key={`day-${message.id}`} className="my-1 self-center text-sm font-semibold text-muted">{date}</li>
              ) : null,
              <Bubble key={message.id} message={message} isAdmin={isAdmin} onChanged={() => void chat.sync()} />,
            ];
          })}
          {chat.pending.map((p) => (
            <li key={p.clientId} className="max-w-[92%] self-end rounded-md border border-dashed border-rule bg-white px-3 py-2">
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{p.content}</p>
              {p.failed ? (
                <div role="alert" className="text-sm text-rust">
                  Not sent. {p.error}
                  <div className="flex gap-3">
                    <button type="button" className="linkish" onClick={() => void chat.deliver(p)}>Retry</button>
                    <button type="button" className="linkish" onClick={() => chat.discard(p.clientId)}>Discard</button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted">Sending…</p>
              )}
            </li>
          ))}
        </ul>
      </div>
      {unseen ? (
        <button type="button" className="btn -mt-14 mb-3 self-center shadow-lg" onClick={toBottom}>New messages</button>
      ) : null}
      {chat.archived ? (
        <p className="notice mt-2 text-ink">This discussion is archived. You can read it, but no new messages can be sent.</p>
      ) : (
        <form method="post" onSubmit={submit} className="mt-2 flex flex-col gap-1">
          <label htmlFor={`message-${groupId}`} className="sr-only">Message</label>
          <div className="flex items-end gap-2">
            <textarea
              id={`message-${groupId}`}
              className="input resize-none"
              rows={2}
              maxLength={2000}
              placeholder="Write a message"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <button className="btn" disabled={!text.trim()}>Send</button>
          </div>
          <div className="flex justify-between gap-3">
            <label className="check">
              <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} />
              Contains a spoiler
            </label>
            {text.length > 1800 ? <span className="hint self-center">{2000 - text.length} characters left</span> : null}
          </div>
        </form>
      )}
    </section>
  );
}
