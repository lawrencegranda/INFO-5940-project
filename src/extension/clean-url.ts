const privateParameter = /^(?:.*token|.*jwt|.*session(?:id|key)?|sid|sessid|phpsessid|jsessionid|auth|authorization|authkey|code|state|verifier|signature|sig|apikey|password|credential|xamz.*|xgoog.*)$/i;

function parameterName(piece: string): string {
  const raw = piece.split('=', 1)[0].replace(/\+/g, ' ');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// Removes credentials, the fragment and login details. Every kept query
// parameter is copied exactly as it arrived (no re-encoding), because the
// library compares addresses as exact strings.
export function cleanUrl(address: string): string {
  const url = new URL(address);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Expected a web address');
  // Read the query from the original text: URL.search would percent-encode
  // characters such as ' and so change a kept value.
  const beforeFragment = address.trim().split('#', 1)[0];
  const queryStart = beforeFragment.indexOf('?');
  const query = queryStart === -1 ? '' : beforeFragment.slice(queryStart + 1);
  const kept = query.split('&')
    .filter((piece) => piece !== '' && !privateParameter.test(parameterName(piece).replace(/[-_ ]/g, '')));
  return `${url.protocol}//${url.host}${url.pathname}${kept.length ? '?' + kept.join('&') : ''}`;
}
