// Loads a signed-in-only page body from the Londo Billing API. The public page
// carries only its styles; the content (prices, formulas) is served by
// /api/private-pages/<name> to a verified @londo.tech account.
// Usage: <script type="module" src="/assets/js/private-page.js" data-page="ooma"></script>
// together with /assets/js/sso-gate.js in <head>.
const name = document.querySelector('script[data-page]').dataset.page;
const API = `https://londo-billing.web.app/api/private-pages/${encodeURIComponent(name)}`;

async function signedInUser() {
  for (let i = 0; i < 300 && !window.londoSsoReady; i++) await new Promise((r) => setTimeout(r, 50));
  if (!window.londoSsoReady) throw new Error('Sign-in did not start');
  return window.londoSsoReady;
}

try {
  const user = await signedInUser();
  const res = await fetch(API, { headers: { authorization: `Bearer ${await user.getIdToken()}` } });
  if (!res.ok) throw new Error(`This page could not be loaded (HTTP ${res.status})`);
  document.body.innerHTML = await res.text();
  // innerHTML doesn't run scripts: re-create them so they execute in order.
  for (const old of document.body.querySelectorAll('script')) {
    const s = document.createElement('script');
    for (const a of old.attributes) s.setAttribute(a.name, a.value);
    s.textContent = old.textContent;
    old.replaceWith(s);
  }
} catch (e) {
  console.error(e);
  const p = document.getElementById('private-loading') || document.body.appendChild(document.createElement('p'));
  p.textContent = `${e.message}. Try reloading, or sign in again at admin.londo.tech.`;
}
