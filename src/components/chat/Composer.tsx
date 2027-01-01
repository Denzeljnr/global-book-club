'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { MessageDto } from '@/server/services/chat';
import type { Draft, SelectedQuote } from './useMessages';

type Member = { id: string; name: string };

/** An "@" at the start or after a space, and what has been typed after it. */
const TAG_BEFORE_CARET = /(?:^|\s)@([^@\n]{0,40})$/;

type Props = {
  groupId: string;
  replyingTo: MessageDto | null;
  onCancelReply: () => void;
  onSend: (draft: Draft) => void;
  quote?: SelectedQuote | null;
  onCancelQuote?: () => void;
};

export function Composer({ groupId, replyingTo, onCancelReply, onSend, quote, onCancelQuote }: Props) {
  const [text, setText] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [choice, setChoice] = useState(0);
  const chosen = useRef(new Map<string, string>());
  const box = useRef<HTMLTextAreaElement>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (replyingTo || quote) box.current?.focus();
  }, [replyingTo, quote]);

  const matches = typed === null ? [] : (members ?? []).filter((m) => m.name.toLowerCase().startsWith(typed.toLowerCase())).slice(0, 6);
  const listId = `tags-${groupId}`;

  function look(value: string, caret: number) {
    const found = TAG_BEFORE_CARET.exec(value.slice(0, caret));
    setTyped(found ? found[1]! : null);
    setChoice(0);
    if (found && !asked.current) {
      asked.current = true;
      api<{ members: Member[] }>(`/api/groups/${groupId}/members`)
        .then((data) => setMembers(data.members))
        .catch(() => {
          asked.current = false;
        });
    }
  }

  function pick(member: Member) {
    const area = box.current!;
    const caret = area.selectionStart;
    const before = text.slice(0, caret - (typed?.length ?? 0) - 1);
    const inserted = `${before}@${member.name} `;
    setText(inserted + text.slice(caret));
    chosen.current.set(member.id, member.name);
    setTyped(null);
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(inserted.length, inserted.length);
    });
  }

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    const content = text.trim();
    if (!content && !quote) return;
    onSend({
      quote: quote ?? undefined,
      content,
      isSpoiler: spoiler,
      mentions: [...chosen.current].filter(([, name]) => content.includes(`@${name}`)).map(([id]) => id),
      replyTo: replyingTo
        ? { id: replyingTo.id, author: replyingTo.author?.name ?? null, quote: replyingTo.isSpoiler ? 'Spoiler' : replyingTo.content.slice(0, 120) }
        : undefined,
    });
    setText('');
    setSpoiler(false);
    setTyped(null);
    chosen.current.clear();
  }

  function keys(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (matches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setChoice((choice + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(matches[choice]!);
        return;
      }
    }
    if (e.key === 'Escape') {
      // Closes the list or the reply before it closes the chat panel.
      if (typed !== null) {
        e.stopPropagation();
        setTyped(null);
      } else if (replyingTo) {
        e.stopPropagation();
        onCancelReply();
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <form method="post" onSubmit={submit} className="mt-2 flex flex-col gap-1">
      {replyingTo ? (
        <div className="attachment">
          <p className="min-w-0 flex-1">
            <span className="block font-semibold">Replying to {replyingTo.author?.name ?? 'Former member'}</span>
            <span className="block truncate">{replyingTo.isSpoiler ? 'Spoiler' : replyingTo.content}</span>
          </p>
          <button type="button" className="btn btn-quiet" onClick={() => { onCancelReply(); box.current?.focus(); }}>
            Cancel<span className="sr-only"> reply</span>
          </button>
        </div>
      ) : null}
      {quote ? (
        <div className="attachment">
          <figure className="min-w-0 flex-1">
            <blockquote className="line-clamp-3 font-serif italic">{quote.text}</blockquote>
            <figcaption className="font-semibold">{quote.where}</figcaption>
          </figure>
          <button type="button" className="btn btn-quiet" onClick={() => { onCancelQuote?.(); box.current?.focus(); }}>
            Cancel<span className="sr-only"> quote</span>
          </button>
        </div>
      ) : null}
      {matches.length ? (
        <ul id={listId} role="listbox" aria-label="Members to tag" className="menu flex-col">
          {matches.map((member, index) => (
            <li
              key={member.id}
              id={`${listId}-${member.id}`}
              role="option"
              aria-selected={index === choice}
              className={`tag-option ${index === choice ? 'bg-(--color-mine)' : ''}`}
              // Keeps the caret in the message box.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(member)}
            >
              {member.name}
            </li>
          ))}
        </ul>
      ) : null}
      <label htmlFor={`message-${groupId}`} className="sr-only">Message</label>
      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          id={`message-${groupId}`}
          className="input resize-none"
          rows={2}
          maxLength={2000}
          placeholder={quote ? 'Add a comment, or just send' : 'Write a message. Type @ to tag.'}
          aria-autocomplete="list"
          aria-controls={matches.length ? listId : undefined}
          aria-activedescendant={matches.length ? `${listId}-${matches[choice]!.id}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            look(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={keys}
        />
        <button className="btn" disabled={!text.trim() && !quote}>Send</button>
      </div>
      <p role="status" className="sr-only">
        {matches.length ? `${matches.length} members. Use the arrow keys and Enter to tag one.` : ''}
      </p>
      <div className="flex justify-between gap-3">
        <label className="check">
          <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} />
          Contains a spoiler
        </label>
        {text.length > 1800 ? <span className="hint self-center">{2000 - text.length} characters left</span> : null}
      </div>
    </form>
  );
}
