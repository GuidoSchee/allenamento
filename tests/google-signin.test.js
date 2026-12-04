import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readGoogleResponse, startGoogleSignIn } from '../js/google-signin.js';

const clientId = '12345-example.apps.googleusercontent.com';
const session = new Map();
let request;
globalThis.sessionStorage = {
  getItem: key => session.get(key) ?? null,
  setItem: (key, value) => session.set(key, value),
  removeItem: key => session.delete(key),
};
globalThis.location = { assign: url => { request = new URL(url); } };
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

beforeEach(() => {
  session.clear();
  startGoogleSignIn(clientId);
});

function response(changes = {}, state = request.searchParams.get('state')) {
  const claims = {
    aud: clientId, iss: 'https://accounts.google.com', nonce: request.searchParams.get('nonce'),
    exp: Math.floor(Date.now() / 1000) + 60,
    ...changes,
  };
  const token = encode({ alg: 'RS256' }) + '.' + encode(claims) + '.test-signature';
  return '#' + new URLSearchParams({ state, id_token: token });
}

test('avvia Google nella stessa scheda chiedendo il solo token di identità', () => {
  assert.equal(request.origin, 'https://accounts.google.com');
  assert.equal(request.searchParams.get('client_id'), clientId);
  assert.equal(request.searchParams.get('response_type'), 'id_token');
  assert.equal(request.searchParams.get('response_mode'), 'fragment');
  assert.match(request.searchParams.get('redirect_uri'), /\/google-callback\.html$/);
  assert.notEqual(request.searchParams.get('nonce'), request.searchParams.get('state'));
});

test('accetta una sola volta una risposta associata alla richiesta', () => {
  const fragment = response();
  assert.equal(readGoogleResponse(fragment, clientId), new URLSearchParams(fragment.slice(1)).get('id_token'));
  assert.throws(() => readGoogleResponse(fragment, clientId), /riprov/i);
});

test('rifiuta uno stato diverso, un token scaduto, un issuer inatteso e un pubblico diverso', () => {
  for (const fragment of [
    () => response({}, 'stato-diverso'),
    () => response({ nonce: 'nonce-diverso' }),
    () => response({ exp: 1 }),
    () => response({ iss: 'https://example.com' }),
    () => response({ aud: 'altro-client' }),
  ]) {
    startGoogleSignIn(clientId);
    assert.throws(() => readGoogleResponse(fragment(), clientId), /riprov/i);
  }
});

test('distingue un accesso annullato', () => {
  const fragment = '#error=access_denied&state=' + request.searchParams.get('state');
  assert.throws(() => readGoogleResponse(fragment, clientId), /annullato/);
});
