import { escapeHtml, type Chapter } from './sanitise';

const HEADING = /^[ \t]*(?:(?:chapter|book|part|act|canto|letter|stave)\s+(?:[ivxlc]+|\d+|one|two|three|four|five)\b.{0,60}|prologue|epilogue)[ \t]*$/i;
const SECTION_CHARS = 9000;

const toHtml = (paragraphs: string[]) =>
  paragraphs.map((p) => `<p>${escapeHtml(p).replaceAll('\n', '<br />')}</p>`).join('\n');

export function parseTxt(text: string): Chapter[] {
  const paragraphs = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/^\n+|\s+$/g, ''))
    .filter((p) => p.trim());

  const chapters: Chapter[] = [];
  let title = '';
  let current: string[] = [];
  let length = 0;
  const push = () => {
    if (!current.length) return;
    chapters.push({ title: title || `Section ${chapters.length + 1}`, html: toHtml(current) });
    title = '';
    current = [];
    length = 0;
  };

  for (const paragraph of paragraphs) {
    const firstLine = paragraph.split('\n', 1)[0]!;
    if (HEADING.test(firstLine)) {
      push();
      title = firstLine.trim();
    } else if (length >= SECTION_CHARS) {
      const previous = title;
      push();
      title = previous ? `${previous} (continued)` : '';
    }
    current.push(paragraph);
    length += paragraph.length;
  }
  push();
  return chapters;
}
