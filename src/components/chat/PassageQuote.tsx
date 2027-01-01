'use client';

import { useState } from 'react';
import { isAhead, type Quote } from '@/lib/passage';

const label = (quote: Quote) => (quote.page !== null ? `Page ${quote.page}` : quote.chapterTitle);

/** A quoted passage, set like a piece of the book. The text is always shown as plain text. */
export function PassageQuote({ quote, mine, position, onGo }: { quote: Quote; mine: boolean; position: string | null; onGo?: () => void }) {
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const ahead = !mine && isAhead(quote, position);

  if (ahead && !shown) {
    return (
      <button type="button" className="linkish" onClick={() => setShown(true)}>From further ahead: tap to show</button>
    );
  }
  return (
    <figure className="passage-quote">
      <blockquote>{quote.text}</blockquote>
      <figcaption>
        {label(quote)}
        {!quote.available ? (
          <p className="font-sans not-italic">This passage is no longer available in the book.</p>
        ) : !onGo ? null : asking ? (
          <span className="flex flex-wrap items-center gap-2 font-sans not-italic" role="group" aria-label="Go further ahead?">
            <span>This is further than you have read.</span>
            <button type="button" className="btn" autoFocus onClick={() => { setAsking(false); onGo(); }}>Go there</button>
            <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>Stay</button>
          </span>
        ) : (
          <button type="button" className="linkish block font-sans not-italic" onClick={() => (isAhead(quote, position) ? setAsking(true) : onGo())}>
            Go to passage
          </button>
        )}
      </figcaption>
    </figure>
  );
}
