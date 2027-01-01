'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MessageDto } from '@/server/services/chat';
import { Bubble } from './Bubble';
import { Composer } from './Composer';
import { useMessages, type SelectedQuote } from './useMessages';

const day = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

const STATUS = { connecting: 'Connecting…', live: 'Connected', offline: 'Connection lost. Reconnecting…' };

export type ChatExtras = {
  /** A passage waiting to be sent. */
  quote?: SelectedQuote | null;
  onQuoteDone?: () => void;
  /** The reader's own current place, fresher than the saved one. */
  position?: string | null;
  /** Absent where there is no reader to go to (the admin panel). */
  onGoToPassage?: (message: MessageDto) => void;
};

export function Chat({ groupId, isAdmin, className = '', quote, onQuoteDone, position, onGoToPassage }: { groupId: string; isAdmin: boolean; className?: string } & ChatExtras) {
  const chat = useMessages(groupId);
  const [replyingTo, setReplyingTo] = useState<MessageDto | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [found, setFound] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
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

  async function jump(messageId: string) {
    setNotice('');
    setFound(null);
    atBottom.current = false;
    if (await chat.reveal(messageId).catch(() => false)) setTarget(messageId);
    else setNotice('That message could not be loaded.');
  }

  // Scroll to the original once it is on screen, and mark it for a moment.
  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`message-${target}`);
      if (!element) return;
      element.scrollIntoView({ block: 'center' });
      element.focus({ preventScroll: true });
      setFound(target);
      setTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, chat.messages]);

  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(() => setFound(null), 2500);
    return () => clearTimeout(timer);
  }, [found]);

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
              <Bubble
                key={message.id}
                message={message}
                isAdmin={isAdmin}
                archived={chat.archived}
                found={found === message.id}
                onReply={setReplyingTo}
                onJump={(id) => void jump(id)}
                onChanged={() => void chat.sync()}
                position={position ?? chat.position}
                onGoToPassage={onGoToPassage}
              />,
            ];
          })}
          {chat.pending.map((p) => (
            <li key={p.clientId} className="max-w-[92%] self-end rounded-md border border-dashed border-rule bg-white px-3 py-2">
              {p.replyTo ? <p className="reply-quote">{p.replyTo.author ?? 'Former member'}: {p.replyTo.quote}</p> : null}
              {p.quote ? <blockquote className="passage-quote">{p.quote.text}</blockquote> : null}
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
      <p role="status" className="hint">{notice}</p>
      {unseen ? (
        <button type="button" className="btn -mt-14 mb-3 self-center shadow-lg" onClick={toBottom}>New messages</button>
      ) : null}
      {chat.archived ? (
        <p className="notice mt-2 text-ink">This discussion is archived. You can read it, but no new messages can be sent.</p>
      ) : (
        <Composer
          groupId={groupId}
          replyingTo={replyingTo}
          onCancelReply={() => setReplyingTo(null)}
          quote={quote}
          onCancelQuote={onQuoteDone}
          onSend={(draft) => {
            atBottom.current = true;
            setReplyingTo(null);
            if (draft.quote) onQuoteDone?.();
            void chat.send(draft);
          }}
        />
      )}
    </section>
  );
}
