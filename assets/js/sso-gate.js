// Drop-in login gate for a static Londo Tech internal tool. Self-running on
// import -- add one line to the page and a CSS rule to hide the body until
// shown (see usage below), nothing else needed.
//
// Usage, near the top of <head>:
//   <style>body { visibility: hidden; }</style>
//   <script type="module" src="/assets/js/sso-gate.js"></script>
//
// How it works: verifies a Firebase ID token for a londo.tech address,
// obtained either from a hand-off (?ssoToken=... from admin.londo.tech) or a
// session the browser already has from this exact origin. Neither is present
// on a cold, bookmarked visit, so it sends the visitor to admin.londo.tech to
// sign in and bounces them straight back here (?next=...) once they have.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithCustomToken } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';

const firebaseConfig = {
  projectId: 'londo-billing',
  appId: '1:606718880494:web:5487b2c0c2c398eb08e1ff',
  storageBucket: 'londo-billing.firebasestorage.app',
  apiKey: 'AIzaSyDYncsU38-CNwDqqxRwgwyLAVpiACALK5Q',
  authDomain: 'londo-billing.firebaseapp.com',
  messagingSenderId: '606718880494'
};

const ADMIN_URL = 'https://admin.londo.tech/';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

function isAllowedEmail(email) {
  return typeof email === 'string' && email.toLowerCase().endsWith('@londo.tech');
}

async function consumeSsoTokenIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('ssoToken');
  if (!token) return;
  params.delete('ssoToken');
  const qs = params.toString();
  window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''));
  try {
    await signInWithCustomToken(auth, token);
  } catch (e) {
    console.error('SSO sign-in failed', e);
  }
}

function bounceToAdmin() {
  window.location.href = `${ADMIN_URL}?next=${encodeURIComponent(window.location.href)}`;
}

// Pages that need the signed-in user (e.g. to call an API with their ID token)
// await window.londoSsoReady. It resolves only for a verified londo.tech user.
let resolveReady;
window.londoSsoReady = new Promise((resolve) => { resolveReady = resolve; });

await consumeSsoTokenIfPresent();

onAuthStateChanged(auth, (user) => {
  if (!user || !user.emailVerified || !isAllowedEmail(user.email)) {
    bounceToAdmin();
    return;
  }
  resolveReady(user);
  document.body.style.visibility = 'visible';
});
