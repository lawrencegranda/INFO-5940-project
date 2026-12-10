import { expect, it } from 'vitest';
import fc from 'fast-check';
import { cleanUrl } from '../../src/extension/clean-url.ts';

it.each([
  ['https://canvas.instructure.com/files/8?verifier=x&id=8#view', 'https://canvas.instructure.com/files/8?id=8'],
  ['https://www.gradescope.com/courses/1?session_id=x&file=3', 'https://www.gradescope.com/courses/1?file=3'],
  ['https://edstem.org/us/courses/1?access_token=x#thread', 'https://edstem.org/us/courses/1'],
])('cleans %s', (input, expected) => expect(cleanUrl(input)).toBe(expected));

it('removes repeated credential parameters and preserves file identifiers idempotently', () => {
  fc.assert(fc.property(fc.string(), fc.array(fc.constantFrom('ACCESS_TOKEN', 'refresh_token', 'sid', 'session_id', 'verifier', 'X-Amz-Signature'), { minLength: 1 }), (id, keys) => {
    const url = new URL('https://user:secret@example.org/file#fragment');
    url.searchParams.append('id', id);
    for (const key of keys) url.searchParams.append(key, 'secret');
    const cleaned = cleanUrl(url.href);
    expect([...new URL(cleaned).searchParams]).toEqual([['id', id]]);
    expect(new URL(cleaned).username + new URL(cleaned).password + new URL(cleaned).hash).toBe('');
    expect(cleanUrl(cleaned)).toBe(cleaned);
  }));
});
