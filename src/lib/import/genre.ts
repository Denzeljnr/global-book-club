// A first guess at which of the site's genres a book belongs to, from its subjects and title.
const CLUES: Record<string, RegExp> = {
  adventure: /adventure|sea stories|seafaring|pirate|voyage|treasure|explorer|western stor|quest\b|survival/i,
  drama: /\bdrama\b|\bplays\b|\btraged|\bcomed|domestic fiction|family life|social (classes|life)|bildungsroman|coming of age/i,
  'essays-and-philosophy': /essay|philosoph|ethics|stoic|meditation|political science|conduct of life|logic\b/i,
  gothic: /gothic|horror|vampire|ghost|supernatural|haunted|monster|occult/i,
  mystery: /myster|detective|crime|murder|thriller|suspense|whodunit/i,
  poetry: /poetry|poems|sonnet|\bverses?\b|ballads|\bodes\b/i,
  romance: /romance|love stor|courtship|man-woman relationship|marriage/i,
  'science-fiction': /science fiction|sci-fi|dystopi|time travel|extraterrestrial|interplanetary|outer space|robot|martian/i,
};

export const FALLBACK_GENRE = 'drama';

export function suggestGenre(title: string, subjects: string[]): { slug: string; sure: boolean } {
  const scores = Object.entries(CLUES)
    .map(([slug, clue]) => ({ slug, score: subjects.filter((s) => clue.test(s)).length + (clue.test(title) ? 2 : 0) }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = [scores[0]!, scores[1]!];
  if (!best.score) return { slug: FALLBACK_GENRE, sure: false };
  return { slug: best.slug, sure: best.score >= 2 && best.score >= next.score * 2 };
}
