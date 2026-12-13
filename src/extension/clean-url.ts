const SENSITIVE_NAME =
  /(?:token|jwt|session|secret|csrf|xsrf|nonce|password|passwd|credential|apikey|verifier|signature|xamz|xgoog)/i;
const SENSITIVE_AUTH =
  /^(?:auth(?:token|code|key|secret|sig|session|bearer|header|param|creds?)?|oauth\d*|reauth|bearer)$/i;
const AUTH_SEGMENT = /(?:^|[-_])(?:auth|oauth)(?:$|[-_])/i;
const EXACT_SENSITIVE_PARAM = /^(?:code|state|sid|sessid|sig|blob)$/i;

export function isSensitiveParameter(rawName: string): boolean {
  const normalized = rawName.replace(/[-_\s]/g, '');
  return (
    SENSITIVE_NAME.test(normalized) ||
    SENSITIVE_AUTH.test(normalized) ||
    AUTH_SEGMENT.test(rawName.trim()) ||
    EXACT_SENSITIVE_PARAM.test(normalized)
  );
}

function parameterName(piece: string): string {
  const raw = piece.split('=', 1)[0].replace(/\+/g, ' ');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// Keeps the query pieces that are not credentials, exactly as they arrived.
// `blob` is Canvas's document viewer session (a JWT with the user id; follow-up
// plan Step 6).
export function keptQuery(query: string): string[] {
  return query.split('&')
    .filter((piece) => piece !== '' && !isSensitiveParameter(parameterName(piece)));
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
  const kept = keptQuery(query);
  return `${url.protocol}//${url.host}${url.pathname}${kept.length ? '?' + kept.join('&') : ''}`;
}
