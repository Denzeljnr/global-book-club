'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { MessageDto } from '@/server/services/chat';
import { PassageQuote } from './PassageQuote';

const time = (iso: string) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const SWIPE_TO_REPLY = 60;

/** Shows "@Name" tags of real members in bold. The message stays plain text. */
function withTags(content: string, mentions: MessageDto['mentions']) {
  if (!mentions.length) return content;
  const names = mentions.map((m) => `@${m.label}`).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
  return content.split(pattern).map((part, index) =>
    names.includes(part) ? <mark key={index} className="mention">{part}</mark> : part,
  );
}

type Props = {
  message: MessageDto;
  isAdmin: boolean;
  archived: boolean;
  found: boolean;
  onReply: (message: MessageDto) => void;
  onJump: (messageId: string) => void;
  onChanged: () => void;
  /** Where the viewer has read to. */
  position: string | null;
  onGoToPassage?: (message: MessageDto) => void;
};

export function Bubble({ message, isAdmin, archived, found, onReply, onJump, onChanged, position, onGoToPassage }: Props) {
  const [shown, setShown] = useState(false);
  const [mode, setMode] = useState<'' | 'menu' | 'delete' | 'report'>('');
  const [status, setStatus] = useState('');
  const [drag, setDrag] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const row = useRef<HTMLLIElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const name = message.author?.name ?? 'Former member';

  useEffect(() => {
    if (mode !== 'menu') return;
    menu.current?.querySelector('button')?.focus();
    menu.current?.scrollIntoView({ block: 'nearest' });
    const outside = (event: PointerEvent) => {
      if (!row.current?.contains(event.target as Node)) setMode('');
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [mode]);

  const close = () => {
    setMode('');
    toggle.current?.focus();
  };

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

  // Swiping a message to the right replies to it, on touch screens.
  const swipe = archived || message.deleted ? {} : {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      const dx = e.clientX - start.current.x;
      setDrag(Math.abs(e.clientY - start.current.y) > Math.abs(dx) ? 0 : Math.max(0, Math.min(dx, 90)));
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (start.current && e.clientX - start.current.x >= SWIPE_TO_REPLY && Math.abs(e.clientY - start.current.y) < 50) onReply(message);
      start.current = null;
      setDrag(0);
    },
    onPointerCancel: () => {
      start.current = null;
      setDrag(0);
    },
  };

  const original = message.replyTo;
  return (
    <li
      ref={row}
      id={`message-${message.id}`}
      tabIndex={-1}
      className={`flex max-w-[95%] flex-col rounded-md ${message.mine ? 'items-end self-end' : 'items-start self-start'} ${found ? 'bubble-found' : ''}`}
    >
      <div className={`flex max-w-full items-start gap-1 ${message.mine ? 'flex-row-reverse' : ''}`}>
        <div
          {...swipe}
          className={`bubble min-w-0 rounded-md border border-rule px-3 py-2 ${message.mine ? 'bg-(--color-mine)' : 'bg-field'}`}
          style={drag ? { transform: `translateX(${drag}px)` } : undefined}
        >
          <p className="text-sm text-muted">
            <strong className="text-ink">{name}</strong> <time dateTime={message.createdAt}>{time(message.createdAt)}</time>
          </p>
          {original ? (
            <button type="button" className="reply-quote" onClick={() => onJump(original.id)}>
              <span className="block font-semibold">{original.author ?? 'Former member'}</span>
              <span className="block">
                <span className="sr-only">Replying to: </span>
                {original.deleted ? <em>Message deleted</em> : original.isSpoiler ? <em>Spoiler</em> : original.quote}
              </span>
            </button>
          ) : null}
          {message.deleted ? (
            <p className="italic text-muted">This message was deleted.</p>
          ) : message.isSpoiler && !shown ? (
            <button type="button" className="linkish" onClick={() => setShown(true)}>Spoiler: tap to show</button>
          ) : (
            <>
              {message.quote ? (
                <PassageQuote quote={message.quote} mine={message.mine} position={position} onGo={onGoToPassage && (() => onGoToPassage(message))} />
              ) : null}
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{withTags(message.content, message.mentions)}</p>
            </>
          )}
        </div>
        {!message.deleted ? (
          <button
            ref={toggle}
            type="button"
            className="menu-toggle"
            aria-label={`Actions for message from ${name}`}
            aria-expanded={mode === 'menu'}
            onClick={() => setMode(mode === 'menu' ? '' : 'menu')}
          >
            <span aria-hidden>⋯</span>
          </button>
        ) : null}
      </div>
      {mode === 'menu' ? (
        <div
          ref={menu}
          className="menu"
          role="group"
          aria-label="Message actions"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            close();
          }}
        >
          {!archived ? (
            <button type="button" className="btn btn-quiet" onClick={() => { setMode(''); onReply(message); }}>Reply</button>
          ) : null}
          {message.mine || isAdmin ? <button type="button" className="btn btn-quiet" onClick={() => setMode('delete')}>Delete</button> : null}
          {!message.mine ? <button type="button" className="btn btn-quiet" onClick={() => setMode('report')}>Report</button> : null}
        </div>
      ) : null}
      {mode === 'delete' ? (
        <div className="notice flex flex-wrap items-center gap-2">
          <span>Delete this message for everyone?</span>
          <button type="button" className="btn btn-danger" onClick={() => run(() => api(`/api/messages/${message.id}`, { method: 'DELETE' }), 'Message deleted.')}>
            Delete message
          </button>
          <button type="button" className="btn btn-quiet" autoFocus onClick={close}>Cancel</button>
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
            <button type="button" className="btn btn-quiet" onClick={close}>Cancel</button>
          </div>
        </form>
      ) : null}
      <p role="status" className="hint">{status}</p>
    </li>
  );
}
