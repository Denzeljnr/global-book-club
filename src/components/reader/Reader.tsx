'use client';

import dynamic from 'next/dynamic';
import type { Quote } from '@/lib/passage';

const opening = () => <p className="p-6" role="status">Opening the book…</p>;
// Browser only: they use saved display settings, and PDF.js needs the DOM.
const TextReader = dynamic(() => import('./TextReader'), { ssr: false, loading: opening });
const PdfReader = dynamic(() => import('./PdfReader'), { ssr: false, loading: opening });

export function Reader(props: {
  bookId: string;
  title: string;
  fileType: 'epub' | 'pdf' | 'txt';
  chapters: { order: number; title: string }[];
  initialPosition: string | null;
  group: { id: string; isAdmin: boolean } | null;
  /** A quoted passage to open, from a link in the chat. */
  visit: Quote | null;
}) {
  return props.fileType === 'pdf' ? <PdfReader {...props} /> : <TextReader {...props} />;
}
