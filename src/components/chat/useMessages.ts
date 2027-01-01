'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { MessageDto } from '@/server/services/chat';

export type Draft = {
  content: string;
  isSpoiler: boolean;
  replyTo?: { id: string; author: string | null; quote: string };
  mentions?: string[];
  quote?: SelectedQuote;
};

/** A passage picked in the reader, before the server has checked it. */
export type SelectedQuote = { text: string; chapter?: number; page?: number; start: number; where: string };
export type Pending = Draft & { clientId: string; failed: boolean; error?: string };
export type Connection = 'connecting' | 'live' | 'offline';

/** How often an open, visible chat checks for messages in case a live signal was lost. */
const POLL_MS = 10_000;

type Page = { messages: MessageDto[]; hasMore: boolean; archived: boolean; position: string | null };
type Source = { driver: 'sse' } | { driver: 'supabase'; url: string; key: string; topic: string };

const byTime = (a: MessageDto, b: MessageDto) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** Messages for one group: history, live updates, catching up after drops, and sending. */
export function useMessages(groupId: string) {
  const [messages, setMessages] = useState<Map<string, MessageDto>>(new Map());
  const [pending, setPending] = useState<Pending[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [archived, setArchived] = useState(false);
  const [position, setPosition] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState<Connection>('connecting');
  const since = useRef('');
  const latest = useRef({ messages, hasOlder });
  useEffect(() => {
    latest.current = { messages, hasOlder };
  }, [messages, hasOlder]);
  const base = `/api/groups/${groupId}`;

  const merge = useCallback((incoming: MessageDto[]) => {
    for (const m of incoming) if (m.updatedAt > since.current) since.current = m.updatedAt;
    setMessages((current) => {
      const next = new Map(current);
      for (const m of incoming) next.set(m.id, m);
      return next;
    });
    const arrived = new Set(incoming.filter((m) => m.mine).map((m) => m.clientId));
    setPending((list) => list.filter((p) => !arrived.has(p.clientId)));
  }, []);

  const markRead = useCallback(() => {
    if (document.visibilityState === 'visible') void api(`${base}/read`, { method: 'POST' }).catch(() => {});
  }, [base]);

  const loadLatest = useCallback(async () => {
    try {
      const page = await api<Page>(`${base}/messages`);
      merge(page.messages);
      setHasOlder(page.hasMore);
      setArchived(page.archived);
      setPosition(page.position);
      setError('');
      markRead();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLoading(false);
    }
  }, [base, merge, markRead]);

  const sync = useCallback(async () => {
    if (!since.current) return loadLatest();
    try {
      const page = await api<Page>(`${base}/messages?since=${encodeURIComponent(since.current)}`);
      setArchived(page.archived);
      setPosition(page.position);
      if (page.messages.length) {
        merge(page.messages);
        markRead();
      }
      // Too much was missed to patch up: fetch the newest page again.
      if (page.hasMore) {
        setMessages(new Map());
        await loadLatest();
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 0) setConnection('offline');
    }
  }, [base, loadLatest, merge, markRead]);

  useEffect(() => {
    let stopped = false;
    let close = () => {};
    let retry: ReturnType<typeof setTimeout>;

    async function connect() {
      let source: Source;
      try {
        source = await api<Source>(`${base}/realtime`);
      } catch {
        if (!stopped) {
          setConnection('offline');
          retry = setTimeout(connect, 3000);
        }
        return;
      }
      if (stopped) return;
      const live = () => {
        setConnection('live');
        void sync();
      };
      if (source.driver === 'sse') {
        const events = new EventSource(`${base}/stream`);
        events.onopen = live;
        events.onmessage = () => void sync();
        events.onerror = () => {
          setConnection('offline');
          // The browser retries by itself unless the server refused the connection.
          if (events.readyState === EventSource.CLOSED) {
            events.close();
            retry = setTimeout(connect, 3000);
          }
        };
        close = () => events.close();
      } else {
        const { RealtimeClient } = await import('@supabase/realtime-js');
        const client = new RealtimeClient(`${source.url.replace(/^http/, 'ws')}/realtime/v1`, {
          params: { apikey: source.key },
        });
        // A closed client still reports its status; that must not overwrite the next connection's.
        let open = true;
        client
          .channel(source.topic)
          .on('broadcast', { event: '*' }, () => void sync())
          .subscribe((status) => {
            if (!open) return;
            if (status === 'SUBSCRIBED') live();
            else setConnection('offline');
          });
        close = () => {
          open = false;
          void client.disconnect();
        };
        if (stopped) close();
      }
    }

    const poll = setInterval(() => document.visibilityState === 'visible' && void sync(), POLL_MS);
    const offline = () => setConnection('offline');
    const online = () => {
      close();
      clearTimeout(retry);
      setConnection('connecting');
      void connect();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') void sync().then(() => markRead());
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', visible);
    void loadLatest().then(() => {
      if (!stopped) void connect();
    });

    return () => {
      stopped = true;
      close();
      clearTimeout(retry);
      clearInterval(poll);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [base, loadLatest, sync, markRead]);

  const ordered = useMemo(() => [...messages.values()].sort(byTime), [messages]);

  const loadOlder = useCallback(async () => {
    const first = ordered[0];
    if (!first) return;
    const page = await api<Page>(`${base}/messages?before=${first.id}`);
    // The catch-up point belongs to the newest messages; fetching history must not move it.
    const before = since.current;
    merge(page.messages);
    since.current = before;
    setHasOlder(page.hasMore);
  }, [base, merge, ordered]);

  const deliver = useCallback(
    async (message: Pending) => {
      setPending((list) => [...list.filter((p) => p.clientId !== message.clientId), { ...message, failed: false }]);
      try {
        const { content, isSpoiler, clientId, replyTo, mentions, quote } = message;
        const result = await api<{ message: MessageDto }>(`${base}/messages`, {
          method: 'POST',
          body: { content, isSpoiler, clientId, replyToId: replyTo?.id, mentions, quote },
        });
        // The catch-up point is only advanced by fetches, so nothing sent meanwhile is skipped.
        const before = since.current;
        merge([result.message]);
        since.current = before;
      } catch (failure) {
        setPending((list) =>
          list.map((p) => (p.clientId === message.clientId ? { ...p, failed: true, error: (failure as Error).message } : p)),
        );
        void sync();
      }
    },
    [base, merge, sync],
  );

  const send = (draft: Draft) => deliver({ ...draft, clientId: crypto.randomUUID(), failed: false });

  /** Loads earlier pages until the message is there. False if it cannot be found. */
  const reveal = useCallback(
    async (id: string) => {
      const { messages: held, hasOlder: more } = latest.current;
      if (held.has(id)) return true;
      let first = [...held.values()].sort(byTime)[0];
      let older = more;
      const found: MessageDto[] = [];
      // Bounded, so a vanished message cannot walk the history for ever.
      for (let page = 0; older && first && page < 100; page++) {
        const result = await api<Page>(`${base}/messages?before=${first.id}`);
        found.push(...result.messages);
        older = result.hasMore;
        first = result.messages[0];
        if (result.messages.some((m) => m.id === id)) break;
      }
      const before = since.current;
      merge(found);
      since.current = before;
      setHasOlder(older);
      return found.some((m) => m.id === id);
    },
    [base, merge],
  );
  const discard = (clientId: string) => setPending((list) => list.filter((p) => p.clientId !== clientId));

  return { messages: ordered, pending, hasOlder, archived, loading, error, connection, position, loadOlder, loadLatest, send, deliver, discard, sync, reveal };
}
