const callbackUrl = new URL('../google-callback.html', import.meta.url);
const requestKey = 'flexrep-google-request:' + callbackUrl.pathname;
const issuer = 'https://accounts.google.com';
const requestLifetime = 15 * 60 * 1000;

export function startGoogleSignIn(clientId) {
  const state = crypto.randomUUID();
  const nonce = crypto.randomUUID();
  sessionStorage.setItem(requestKey, JSON.stringify({ state, nonce, at: Date.now() }));
  const url = new URL('/o/oauth2/v2/auth', issuer);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl.href,
    scope: 'openid email profile',
    response_type: 'id_token',
    response_mode: 'fragment',
    prompt: 'select_account',
    state,
    nonce,
  }).toString();
  location.assign(url.href);
}

export function readGoogleResponse(fragment, clientId) {
  const retryMessage = 'La richiesta di accesso è scaduta o appartiene a un’altra scheda. Torna a FlexRep e riprova.';
  let pending;
  try {
    const saved = sessionStorage.getItem(requestKey);
    sessionStorage.removeItem(requestKey);
    pending = JSON.parse(saved);
  } catch {
    throw new Error(retryMessage);
  }
  const params = new URLSearchParams(fragment.replace(/^#/, ''));
  const now = Date.now();
  if (!pending || typeof pending.state !== 'string' || typeof pending.nonce !== 'string'
      || !Number.isFinite(pending.at) || pending.at > now || now - pending.at > requestLifetime
      || params.getAll('state').length !== 1 || params.get('state') !== pending.state) {
    throw new Error(retryMessage);
  }
  if (params.get('error') === 'access_denied') throw new Error('Accesso annullato.');
  if (params.has('error')) throw new Error('Google non ha completato l’accesso. Torna a FlexRep e riprova.');
  if (params.getAll('id_token').length !== 1) throw new Error(retryMessage);
  const idToken = params.get('id_token');
  let claims;
  try {
    const segments = idToken.split('.');
    if (segments.length !== 3 || !segments.every(part => /^[\w-]+$/.test(part))) throw new Error();
    claims = JSON.parse(atob(segments[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    throw new Error(retryMessage);
  }
  // Bind the response to this tab before sending it to Firebase for signature verification.
  if (!claims || (claims.iss !== issuer && claims.iss !== 'accounts.google.com')
      || claims.aud !== clientId || claims.nonce !== pending.nonce
      || !Number.isFinite(claims.exp) || claims.exp <= now / 1000) {
    throw new Error(retryMessage);
  }
  return idToken;
}
