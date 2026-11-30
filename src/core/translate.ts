import { ROUTE_SERVER } from './driving';

export async function translateText(text: string, from: string, to: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${ROUTE_SERVER}/translate`, {
    method: 'POST',
    body: JSON.stringify({ text, from, to }),
    signal,
  });
  if (!res.ok) throw new Error(`Translation failed: ${res.status}`);
  const { text: translated } = (await res.json()) as { text?: string };
  if (!translated) throw new Error('Empty translation');
  return translated;
}
