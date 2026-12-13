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

it('strips jwt and leaves kept parameters encoded exactly as they arrived', () => {
  expect(cleanUrl('https://example.org/f?file=a%20b&jwt=eyJ.x.y')).toBe('https://example.org/f?file=a%20b');
  expect(cleanUrl('https://example.org/f?file=a+b&id_jwt=x&JWT=y')).toBe('https://example.org/f?file=a+b');
  expect(cleanUrl('https://example.org/f?file=a%2Bb&access%5Ftoken=x')).toBe('https://example.org/f?file=a%2Bb');
});

it('adding a credential to an address does not change the cleaned address', () => {
  // Kept values use both spellings of a space ('+' and '%20'); neither may be rewritten.
  const kept = fc.tuple(fc.constantFrom('file', 'id', 'page', 'name'), fc.string(), fc.boolean())
    .map(([key, value, plus]) => key + '=' + encodeURIComponent(value).replace(/%20/g, plus ? '+' : '%20'));
  const credential = fc.tuple(fc.constantFrom('jwt', 'token', 'access_token', 'session_id', 'sid', 'X-Amz-Signature', 'verifier'), fc.string())
    .map(([key, value]) => key + '=' + encodeURIComponent(value));
  fc.assert(fc.property(fc.array(kept, { maxLength: 4 }), fc.array(credential, { minLength: 1, maxLength: 3 }), fc.nat(), (params, creds, seed) => {
    const plain = 'https://lms.example.org/courses/1/files' + (params.length ? '?' + params.join('&') : '');
    const mixed = [...params];
    creds.forEach((c, i) => mixed.splice((seed + i) % (mixed.length + 1), 0, c));
    const withCredential = 'https://lms.example.org/courses/1/files?' + mixed.join('&') + '#page=2';
    expect(cleanUrl(withCredential)).toBe(cleanUrl(plain));
    expect(cleanUrl(plain)).toBe(plain);
  }));
});

it("drops Canvas's document viewer session (blob) and keeps other parameters", () => {
  expect(cleanUrl('https://canvas.example.edu/api/v1/canvadoc_session?blob=eyJhbGciOiJIUzI1NiJ9.eyJ1IjoxfQ.sig'))
    .toBe('https://canvas.example.edu/api/v1/canvadoc_session');
  expect(cleanUrl('https://canvas.example.edu/files/1/download?download_frd=1&blob=x')).toBe('https://canvas.example.edu/files/1/download?download_frd=1');
  expect(cleanUrl('https://canvas.example.edu/courses/1?csrf_token=a&xsrf=b&nonce=c&module_item_id=7'))
    .toBe('https://canvas.example.edu/courses/1?module_item_id=7');
});

it('matches sid, sessid, sig, and blob only as exact names so distinct URLs stay distinct', () => {
  expect(
    cleanUrl('https://canvas.example.edu/courses/1?subsidy=1&signal=2&assignment=3&consider=4&blobId=5&author=ada&author_id=9&authority=cornell&sid=drop&sessid=drop&sig=drop&blob=drop&auth=drop&auth_token=drop&oauth=drop'),
  ).toBe('https://canvas.example.edu/courses/1?subsidy=1&signal=2&assignment=3&consider=4&blobId=5&author=ada&author_id=9&authority=cornell');
});

it('strips legacy authorization/phpsessid/jsessionid/authkey names while keeping distinct ordinary keys like tokenizer', () => {
  expect(
    cleanUrl('https://lms.example.edu/model?tokenizer=bpe&id=1&authorization=secret&phpsessid=abc&jsessionid=xyz&authkey=k'),
  ).toBe('https://lms.example.edu/model?tokenizer=bpe&id=1');
  expect(cleanUrl('https://lms.example.edu/model?tokenizer=bpe')).not.toBe(
    cleanUrl('https://lms.example.edu/model?tokenizer=wordpiece'),
  );
});
