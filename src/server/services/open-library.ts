// Open Library's free search. Only a title and an author are ever sent to it.
import { z } from 'zod';
import { env } from '../env';
import { similarAuthor, similarTitle } from '@/lib/import/duplicates';

export const lookupSchema = z.object({ title: z.string().trim().min(1).max(200), author: z.string().trim().max(200) });

export type Lookup = { available: boolean; author?: string; year?: number; subjects: string[] };

const answer = z.object({
  docs: z.array(
    z.object({
      title: z.string(),
      author_name: z.array(z.string()).optional(),
      first_publish_year: z.number().int().optional(),
      subject: z.array(z.string()).optional(),
    }),
  ),
});

export async function lookUpBook({ title, author }: z.infer<typeof lookupSchema>): Promise<Lookup> {
  const url = new URL('/search.json', env().OPEN_LIBRARY_URL);
  url.searchParams.set('title', title);
  if (author) url.searchParams.set('author', author);
  url.searchParams.set('fields', 'title,author_name,first_publish_year,subject');
  url.searchParams.set('limit', '5');
  try {
    const response = await fetch(url, {
      // A generic name: no address or personal detail of anyone here.
      headers: { 'user-agent': 'GlobalBookClub/1.0', accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { available: false, subjects: [] };
    const { docs } = answer.parse(await response.json());
    // A result for a different book would put a wrong author on this one.
    const match = docs.find((d) => similarTitle(d.title, title) && (!author || similarAuthor(d.author_name?.[0] ?? '', author)));
    return {
      available: true,
      author: match?.author_name?.[0]?.slice(0, 200),
      year: match?.first_publish_year,
      subjects: match?.subject?.slice(0, 40) ?? [],
    };
  } catch {
    return { available: false, subjects: [] };
  }
}
