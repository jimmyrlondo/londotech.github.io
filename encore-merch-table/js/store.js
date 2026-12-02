// Everything lives on this device in IndexedDB (one record holding the whole state), so the
// table works with no signal. Every change is saved right away.

const DB = "encore-merch-table", STORE = "kv", KEY = "state";
export const SCHEMA = 1;

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

let dbp = null;
const db = () => (dbp ??= open());

export async function load() {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const r = d.transaction(STORE).objectStore(STORE).get(KEY);
      r.onsuccess = () => res(r.result ?? null);
      r.onerror = () => rej(r.error);
    });
  } catch { return null; }
}

let chain = Promise.resolve();
/** Saves in order; a failed save is reported but never loses the in-memory state. */
export function save(state) {
  const copy = JSON.parse(JSON.stringify(state));
  chain = chain.then(async () => {
    const d = await db();
    await new Promise((res, rej) => {
      const t = d.transaction(STORE, "readwrite");
      t.objectStore(STORE).put(copy, KEY);
      t.oncomplete = res;
      t.onerror = () => rej(t.error);
    });
  }).catch((e) => { console.warn("save failed", e); throw e; });
  return chain.catch(() => false);
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function emptyState() {
  return {
    schema: SCHEMA,
    band: { name: "", link: "", note: "Scan for your free download" },
    products: [],
    shows: [],
    activeShowId: null,
    sales: [],
    fans: [],
    gives: [], // every code shown to a fan: { id, showId, at, code, saleId|null }
    codes: [], // unused pre-made codes
    settings: { theme: "auto", lowStock: 3 },
  };
}

/** Fills in anything missing from an older or hand-edited backup. */
export function normalize(s) {
  const e = emptyState();
  const out = { ...e, ...s, band: { ...e.band, ...(s?.band ?? {}) }, settings: { ...e.settings, ...(s?.settings ?? {}) } };
  for (const k of ["products", "shows", "sales", "fans", "gives", "codes"]) if (!Array.isArray(out[k])) out[k] = [];
  out.products.forEach((p) => { if (!Array.isArray(p.variants) || !p.variants.length) p.variants = [{ id: uid(), label: "", stock: 0, start: 0 }]; });
  if (out.activeShowId && !out.shows.some((x) => x.id === out.activeShowId)) out.activeShowId = out.shows[0]?.id ?? null;
  return out;
}
