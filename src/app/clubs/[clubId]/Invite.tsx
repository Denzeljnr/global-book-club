'use client';

import { useState } from 'react';

export function Invite({ link, name }: { link: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const share = `https://wa.me/?text=${encodeURIComponent(`Join my book club "${name}" on Global Book Club: ${link}`)}`;
  return (
    <div className="flex flex-col gap-2">
      <div className="field">
        <label htmlFor="invite">Invite link</label>
        <input id="invite" className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(link).catch(() => {});
            setCopied(true);
          }}
        >
          Copy link
        </button>
        <a className="btn btn-quiet" href={share} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
        <span role="status" className="hint">{copied ? 'Copied.' : ''}</span>
      </div>
    </div>
  );
}
