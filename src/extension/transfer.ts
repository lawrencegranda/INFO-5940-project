import type { Course } from '../library/domain.ts';
import { cleanUrl } from './clean-url.ts';

export interface WebSave {
  place: { kind: 'web'; address: string };
  bytesBase64?: string;
  course?: Course | null;
  failureReason?: string | null;
}

export async function transfer(save: WebSave, send: typeof fetch = fetch): Promise<'Saved' | 'Nothing stored'> {
  const body = JSON.stringify({ ...save, place: { kind: 'web', address: cleanUrl(save.place.address) } });
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await send('http://127.0.0.1:4310/saves', {
        method: 'POST', credentials: 'omit', redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, body,
      });
      if (!response.ok) throw new Error('Library returned HTTP ' + response.status);
      const result = await response.json();
      if (typeof result?.stored !== 'boolean') throw new Error('Invalid save response');
      return result.stored ? 'Saved' : 'Nothing stored';
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}
