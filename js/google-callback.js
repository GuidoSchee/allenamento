import * as config from '../firebase-config.js';
import { GoogleAuthProvider, signInWithCredential } from '../vendor/firebase-auth.js';
import { initializeFlexRepAuth } from './firebase-session.js';
import { readGoogleResponse } from './google-signin.js';

export async function finishGoogleSignIn(fragment) {
  const status = document.getElementById('oauth-status');
  let token;
  try {
    token = readGoogleResponse(fragment, config.googleOAuthClientId);
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  try {
    const { auth } = initializeFlexRepAuth(config.firebaseConfig);
    await signInWithCredential(auth, GoogleAuthProvider.credential(token));
    location.replace('./');
  } catch (error) {
    status.textContent = error.code === 'auth/network-request-failed'
      ? 'Controlla la connessione, poi torna a FlexRep e riprova.'
      : 'Firebase non ha completato l’accesso Google. Torna a FlexRep e riprova.';
  }
}
