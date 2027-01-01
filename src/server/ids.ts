import { z } from 'zod';
import { notFound } from './errors';

/** An id from the address. Anything that is not one is simply not there. */
export function id(value: string | undefined): string {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw notFound('That page');
  return parsed.data;
}
