// Short download codes a fan can read off a card or type: no 0/O, 1/I/L, or other look-alikes.
// Made ahead of time and kept on the device, so handing one out never needs signal.
// (Phase 2: the pool comes from the band's ENCORE. account so the codes really unlock music.)

export const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const POOL_SIZE = 300, REFILL_BELOW = 100;
const CODE_RE = new RegExp(`^[${ALPHABET}]{4}-[${ALPHABET}]{4}$`);

export function makeCode() {
  const r = new Uint32Array(8);
  crypto.getRandomValues(r);
  const c = Array.from(r, (x) => ALPHABET[x % ALPHABET.length]).join("");
  return c.slice(0, 4) + "-" + c.slice(4);
}

export const isCode = (c) => CODE_RE.test(c);

/** Tops the pool up, never repeating a code this device has made before. */
export function refill(state) {
  if (state.codes.length >= REFILL_BELOW) return;
  const seen = new Set([...state.codes, ...state.gives.map((g) => g.code)]);
  while (state.codes.length < POOL_SIZE) {
    const c = makeCode();
    if (!seen.has(c)) { seen.add(c); state.codes.push(c); }
  }
}

export function takeCode(state) {
  refill(state);
  return state.codes.shift();
}

/** The band's link with the code on the end (?code= or &code=). */
export function codeLink(link, code) {
  const base = (link || "").trim();
  if (!base) return "";
  const [path, hash] = base.split("#");
  return path + (path.includes("?") ? "&" : "?") + "code=" + encodeURIComponent(code) + (hash ? "#" + hash : "");
}
