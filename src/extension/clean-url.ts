const privateParameter = /^(?:.*token|.*session(?:id|key)?|sid|sessid|phpsessid|jsessionid|auth|authorization|authkey|code|state|verifier|signature|sig|apikey|password|credential|xamz.*|xgoog.*)$/i;

export function cleanUrl(address: string): string {
  const url = new URL(address);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Expected a web address');
  url.username = '';
  url.password = '';
  url.hash = '';
  for (const key of new Set(url.searchParams.keys())) {
    if (privateParameter.test(key.replace(/[-_]/g, ''))) url.searchParams.delete(key);
  }
  return url.href;
}
