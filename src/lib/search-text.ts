import { cookies } from 'next/headers';
import { param, type Params } from './list';

/**
 * What is being searched for. Anything that could be an email address travels in a short-lived
 * cookie instead of the page address, which ends up in history and server logs.
 */
export async function searchText(params: Params, prefix = ''): Promise<string> {
  if (param(params, `${prefix}e`) !== '1') return param(params, `${prefix}q`);
  const raw = (await cookies()).get(`gbc_find${prefix}`)?.value ?? '';
  return raw.trim().slice(0, 100);
}
