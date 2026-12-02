// ENCORE. Merch Table, phase 1: sell at the table, hand every fan a free download code,
// sign fans up, and see the night's numbers. Everything is on this device; no signal needed.
import { load, save, uid, emptyState, normalize } from "./store.js";
import { takeCode, refill, codeLink } from "./codes.js";
import { qrSvg } from "./qr.js";
import { demoState } from "./demo.js";

let S = emptyState();
const ui = { view: "sell", sub: { report: "summary", setup: "band" }, reportShow: null, fan: null, payLock: false };
const $ = (s, r = document) => r.querySelector(s);
const view = $("#view");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (c) => "$" + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
const toCents = (t) => { const n = Number(String(t).replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const PAY = { cash: "Cash", card: "Card", venmo: "Venmo", other: "Other" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const chan = "BroadcastChannel" in self ? new BroadcastChannel("encore-merch-table") : null;

// ---------- state helpers
const activeShow = () => S.shows.find((x) => x.id === S.activeShowId) ?? null;
const showLabel = (sh) => sh ? [fmtDate(sh.date), sh.venue, sh.city].filter(Boolean).join(" · ") : "";
function fmtDate(d) {
  if (!d) return "";
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const findV = (pid, vid) => { const p = S.products.find((x) => x.id === pid); return { p, v: p?.variants.find((x) => x.id === vid) }; };
const itemName = (p, v) => p.name + (v?.label ? " " + v.label : "");
const inCart = (vid) => (S.cart ?? []).filter((l) => l.variantId === vid).reduce((a, l) => a + l.qty, 0);
const cartTotal = () => (S.cart ?? []).reduce((a, l) => { const { p } = findV(l.productId, l.variantId); return a + (p ? p.price * l.qty : 0); }, 0);

async function commit({ quiet = false } = {}) {
  await save(S);
  chan?.postMessage("changed");
  if (!quiet) render();
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2200);
}

// a button that needs a second tap within 4 seconds (no pop-up dialogs at a busy table)
function armed(btn, label) {
  if (btn.dataset.armed === "1") { btn.dataset.armed = ""; return true; }
  btn.dataset.armed = "1";
  btn.dataset.label = btn.textContent;
  btn.textContent = label;
  btn.classList.add("armed");
  setTimeout(() => { if (btn.isConnected && btn.dataset.armed === "1") { btn.dataset.armed = ""; btn.textContent = btn.dataset.label; btn.classList.remove("armed"); } }, 4000);
  return false;
}

// ---------- render
function render() {
  document.documentElement.toggleAttribute("data-theme", S.settings.theme !== "auto");
  if (S.settings.theme !== "auto") document.documentElement.dataset.theme = S.settings.theme;
  const sh = activeShow();
  $("#showChip").textContent = sh ? showLabel(sh) : "No show yet";
  document.querySelectorAll(".tab").forEach((b) => b.setAttribute("aria-current", b.dataset.view === ui.view ? "page" : "false"));
  document.body.classList.toggle("full", ui.view === "board" && ui.full === true);
  const keep = {};
  view.querySelectorAll("[data-keep]").forEach((e) => { keep[e.dataset.keep] = e.scrollTop; });
  view.innerHTML = ({ sell: sellView, board: boardView, report: reportView, setup: setupView })[ui.view]();
  view.querySelectorAll("[data-keep]").forEach((e) => { if (keep[e.dataset.keep]) e.scrollTop = keep[e.dataset.keep]; });
  renderFan();
}

const subtabs = (key, items) => `<div class="subtabs" role="tablist">${items.map(([id, label]) =>
  `<button role="tab" data-action="sub" data-key="${key}" data-sub="${id}" aria-selected="${ui.sub[key] === id}">${label}</button>`).join("")}</div>`;

function sellView() {
  if (!S.products.length) {
    return `<div class="empty"><div class="big">Nothing to sell yet</div>
      <p class="muted">Add your merch in Setup, or try the table with a demo band.</p>
      <div class="row"><button class="btn primary" data-action="go" data-view="setup" data-sub="products">Add merch</button>
      <button class="btn" data-action="demo-load">Try the demo</button></div></div>`;
  }
  if (!activeShow()) {
    const today = new Date().toISOString().slice(0, 10);
    return `<div class="empty"><div class="big">Start tonight's show</div>
      <p class="muted">Sales are counted per show so you get a report for each night.</p>
      <form class="form" data-form="quick-show">
        <label class="f">Date<input type="date" name="date" value="${today}" required></label>
        <label class="f">Venue<input type="text" name="venue" placeholder="Where you're playing" autocomplete="off"></label>
        <label class="f">City<input type="text" name="city" placeholder="City, State" autocomplete="off"></label>
        <button class="btn primary">Start selling</button></form></div>`;
  }
  const low = S.settings.lowStock;
  const cards = S.products.map((p) => {
    const sized = p.variants.length > 1 || p.variants[0].label;
    const total = p.variants.reduce((a, v) => a + v.stock, 0);
    const out = total <= 0;
    if (!sized) {
      const v = p.variants[0], left = v.stock - inCart(v.id), n = inCart(v.id);
      const badge = v.stock <= 0 ? `<span class="badge out">Sold out</span>` : n ? `<span class="badge in-cart">${n} in sale</span>` : v.stock <= low ? `<span class="badge low">${v.stock} left</span>` : "";
      return `<button class="card${out ? " out" : ""}" data-action="add" data-p="${p.id}" data-v="${v.id}" ${left <= 0 ? "disabled" : ""} aria-label="Add ${esc(p.name)}, ${money(p.price)}">
        <span class="name">${esc(p.name)}</span><span class="meta"><span class="price">${money(p.price)}</span>${badge}</span></button>`;
    }
    const chips = p.variants.map((v) => {
      const n = inCart(v.id), gone = v.stock <= 0, full = v.stock - n <= 0;
      const lowTag = !gone && v.stock <= low ? `<small>${v.stock} left</small>` : "";
      return `<button class="chip${gone ? " out" : ""}" data-action="add" data-p="${p.id}" data-v="${v.id}" ${gone || full ? "disabled" : ""} aria-label="Add ${esc(itemName(p, v))}${gone ? ", sold out" : ""}">${esc(v.label || "One")}${lowTag}${n ? `<span class="n">${n}</span>` : ""}</button>`;
    }).join("");
    return `<div class="card${out ? " out" : ""}"><div class="meta"><span class="name">${esc(p.name)}</span><span class="price">${money(p.price)}</span></div>
      ${out ? `<span class="badge out" style="align-self:flex-start">Sold out</span>` : ""}<div class="chips">${chips}</div></div>`;
  }).join("");
  const cart = S.cart ?? [];
  const lines = cart.map((l, i) => {
    const { p, v } = findV(l.productId, l.variantId);
    if (!p) return "";
    return `<div class="line"><span class="q">${l.qty}×</span><span class="grow">${esc(itemName(p, v))}</span><span>${money(p.price * l.qty)}</span>
      <button class="x" data-action="minus" data-i="${i}" aria-label="Remove one ${esc(itemName(p, v))}">−</button></div>`;
  }).join("");
  const last = lastSale();
  const empty = !cart.length;
  return `<div class="sell"><div class="grid" data-keep="grid">${cards}</div>
    <div class="cart">
      <div class="lines">${lines || `<div class="note">Tap an item or a size to start a sale.</div>`}</div>
      <div class="total"><span>Total</span><span data-total>${money(cartTotal())}</span></div>
      <div class="pay">${Object.entries(PAY).map(([k, label], i) => `<button data-action="pay" data-m="${k}" class="${i ? "alt" : ""}" ${empty ? "disabled" : ""}>${label}</button>`).join("")}</div>
      <div class="cart-tools">
        <button class="btn small ghost" data-action="clear" ${empty ? "disabled" : ""}>Clear</button>
        <button class="btn small" data-action="free">Free download</button>
        <button class="btn small" data-action="undo" ${last ? "" : "disabled"}>${last ? "Undo " + money(last.total) : "Undo"}</button>
      </div>
    </div></div>`;
}

function lastSale() {
  for (let i = S.sales.length - 1; i >= 0; i--) {
    const s = S.sales[i];
    if (s.showId === S.activeShowId && !s.undone) return s;
  }
  return null;
}

function boardView() {
  const items = S.products.map((p) => {
    const sized = p.variants.length > 1 || p.variants[0].label;
    const out = p.variants.every((v) => v.stock <= 0);
    const sizes = sized ? `<div class="sizes">${p.variants.map((v) => `<span class="${v.stock <= 0 ? "gone" : ""}">${esc(v.label)}</span>`).join("")}</div>` : "";
    return `<div class="bitem${out ? " out" : ""}"><div class="name">${esc(p.name)}</div><div class="price">${money(p.price)}</div>${out ? `<div class="soldout">Sold out</div>` : sizes}</div>`;
  }).join("") || `<p class="muted">Add merch in Setup to fill the board.</p>`;
  const link = S.band.link?.trim();
  let qr = "";
  try { qr = link ? qrSvg(link, "QR code for " + (S.band.name || "the band")) : ""; } catch { qr = ""; }
  return `<div class="board"><div class="board-head"><div class="bname">${esc(S.band.name || "Merch")}</div>
      <button class="btn small" data-action="full">${ui.full ? "Exit full screen" : "Full screen"}</button></div>
    <div class="board-body" data-keep="board"><div class="board-items">${items}</div>
      ${qr ? `<div class="board-qr"><div class="qrbox">${qr}</div><div><div class="t">${esc(S.band.note || "Scan to get your free download")}</div><div class="note">Card, cash and Venmo welcome</div></div></div>` : ""}
    </div></div>`;
}

// ---------- report
function showStats(showId) {
  const sales = S.sales.filter((s) => s.showId === showId && !s.undone);
  const by = Object.fromEntries(Object.keys(PAY).map((k) => [k, 0]));
  let total = 0, items = 0;
  const per = new Map();
  for (const s of sales) {
    total += s.total; by[s.pay] = (by[s.pay] ?? 0) + s.total;
    for (const it of s.items) {
      items += it.qty;
      const k = it.variantId;
      const r = per.get(k) ?? { name: it.name, label: it.label, qty: 0, amount: 0 };
      r.qty += it.qty; r.amount += it.price * it.qty; per.set(k, r);
    }
  }
  return {
    sales, total, by, items, per,
    codes: S.gives.filter((g) => g.showId === showId).length,
    fans: S.fans.filter((f) => f.showId === showId && f.consent).length,
    undone: S.sales.filter((s) => s.showId === showId && s.undone).length,
  };
}

function reportView() {
  if (!S.shows.length) return `<div class="empty"><div class="big">No shows yet</div><p class="muted">Start a show from the Sell tab and the night's numbers show up here.</p></div>`;
  const id = ui.reportShow && S.shows.some((x) => x.id === ui.reportShow) ? ui.reportShow : (S.activeShowId ?? S.shows[S.shows.length - 1].id);
  ui.reportShow = id;
  const st = showStats(id);
  const opts = [...S.shows].reverse().map((sh) => `<option value="${sh.id}" ${sh.id === id ? "selected" : ""}>${esc(showLabel(sh) || "Show")}</option>`).join("");
  let body = "";
  if (ui.sub.report === "summary") {
    body = `<div class="tiles">
      <div class="tile hero"><div class="k">Total</div><div class="v">${money(st.total)}</div><div class="note">${st.sales.length} sale${st.sales.length === 1 ? "" : "s"}, ${st.items} item${st.items === 1 ? "" : "s"}</div></div>
      ${Object.entries(PAY).map(([k, l]) => `<div class="tile"><div class="k">${l}</div><div class="v">${money(st.by[k])}</div></div>`).join("")}
      <div class="tile"><div class="k">Codes given</div><div class="v">${st.codes}</div></div>
      <div class="tile"><div class="k">Fans signed up</div><div class="v">${st.fans}</div></div>
      </div>
      ${st.undone ? `<p class="note">${st.undone} undone sale${st.undone === 1 ? "" : "s"} not counted.</p>` : ""}
      <div class="row" style="margin-top:12px"><button class="btn small" data-action="csv-sales" data-show="${id}">Sales CSV</button><button class="btn small" data-action="csv-fans" data-show="${id}">Fans CSV</button></div>`;
  } else if (ui.sub.report === "items") {
    const rows = S.products.flatMap((p) => p.variants.map((v) => {
      const r = st.per.get(v.id);
      const low = v.stock > 0 && v.stock <= S.settings.lowStock;
      return `<tr><td>${esc(itemName(p, v))}</td><td class="n">${r?.qty ?? 0}</td><td class="n">${money(r?.amount ?? 0)}</td><td class="n">${v.stock <= 0 ? `<span class="badge out">0</span>` : low ? `<span class="badge low">${v.stock}</span>` : v.stock}</td></tr>`;
    })).join("");
    body = `<table><thead><tr><th>Item</th><th class="n">Sold</th><th class="n">Amount</th><th class="n">Left now</th></tr></thead><tbody>${rows}</tbody></table>`;
  } else if (ui.sub.report === "sales") {
    const all = S.sales.filter((s) => s.showId === id).reverse();
    body = all.length ? `<table><thead><tr><th>Time</th><th>Items</th><th>Paid</th><th class="n">Total</th></tr></thead><tbody>${all.map((s) =>
      `<tr class="${s.undone ? "undone" : ""}"><td>${new Date(s.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</td><td>${s.items.map((i) => `${i.qty}× ${esc(i.name + (i.label ? " " + i.label : ""))}`).join(", ")}</td><td>${PAY[s.pay]}</td><td class="n">${money(s.total)}</td></tr>`).join("")}</tbody></table>`
      : `<p class="muted">No sales at this show yet.</p>`;
  } else {
    const fans = S.fans.filter((f) => f.showId === id && f.consent).reverse();
    body = fans.length ? `<div class="list">${fans.map((f) => `<div class="item"><div class="main"><div class="t">${esc(f.email)}</div><div class="s">${new Date(f.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${f.code ? " · code " + esc(f.code) : ""}</div></div></div>`).join("")}</div>`
      : `<p class="muted">No fans signed up at this show yet.</p>`;
  }
  return `<label class="f" style="margin:4px 0 6px">Show<select data-action="report-show">${opts}</select></label>
    ${subtabs("report", [["summary", "Summary"], ["items", "Items"], ["sales", "Sales"], ["fans", "Fans"]])}
    <div class="pane" data-keep="report">${body}</div>`;
}

// ---------- setup
function setupView() {
  let body = "";
  const sub = ui.sub.setup;
  if (sub === "band") {
    body = `<form class="form" data-form="band">
      <label class="f">Band name<input type="text" name="name" value="${esc(S.band.name)}" placeholder="Your band" autocomplete="off"></label>
      <label class="f">Download link (your ENCORE. page or a free download page)<input type="url" name="link" value="${esc(S.band.link)}" placeholder="https://getencoremusic.studio/..." inputmode="url" autocomplete="off"></label>
      <p class="note">Each fan's QR code opens this link with their code on the end, like ?code=SQLZ-7K4M.</p>
      <label class="f">Line under the QR code<input type="text" name="note" value="${esc(S.band.note)}" maxlength="60" autocomplete="off"></label>
      <div class="row"><label class="f grow">Look<select name="theme">${[["auto", "Match my phone"], ["dark", "Dark"], ["light", "Light"]].map(([v, l]) => `<option value="${v}" ${S.settings.theme === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="f grow">Warn when stock is at<input type="number" name="lowStock" min="0" max="99" value="${S.settings.lowStock}"></label></div>
      <button class="btn primary">Save</button></form>`;
  } else if (sub === "products") {
    body = `<div class="list">${S.products.map((p) => `<div class="item"><div class="main"><div class="t">${esc(p.name)} · ${money(p.price)}</div>
      <div class="s">${p.variants.map((v) => (v.label ? esc(v.label) + " " : "") + v.stock).join(", ")} left</div></div>
      <button class="btn small" data-action="edit-product" data-p="${p.id}">Edit</button></div>`).join("")}</div>
      <div class="row" style="margin-top:10px"><button class="btn primary" data-action="edit-product">Add item</button></div>`;
  } else if (sub === "shows") {
    const today = new Date().toISOString().slice(0, 10);
    body = `<div class="list">${[...S.shows].reverse().map((sh) => {
      const n = S.sales.filter((s) => s.showId === sh.id && !s.undone).length;
      const active = sh.id === S.activeShowId;
      return `<div class="item"><div class="main"><div class="t">${esc(showLabel(sh) || "Show")}</div><div class="s">${n} sale${n === 1 ? "" : "s"}</div></div>
        ${active ? `<span class="active-tag">Selling now</span>` : `<button class="btn small" data-action="activate" data-s="${sh.id}">Sell here</button>`}
        ${!active && !n ? `<button class="btn small ghost" data-action="del-show" data-s="${sh.id}" aria-label="Delete show">Delete</button>` : ""}</div>`;
    }).join("") || `<p class="muted">No shows yet.</p>`}</div>
      <h2 style="margin-top:14px">New show</h2>
      <form class="form" data-form="show"><div class="row"><label class="f grow">Date<input type="date" name="date" value="${today}" required></label>
      <label class="f grow">Venue<input type="text" name="venue" autocomplete="off"></label><label class="f grow">City<input type="text" name="city" autocomplete="off"></label></div>
      <button class="btn primary">Add and sell here</button></form>`;
  } else {
    body = `<div class="list">
      <div class="item"><div class="main"><div class="t">Back up everything</div><div class="s">One file with your merch, shows, sales and fans. Do this after each show.</div></div><button class="btn small" data-action="backup">Save backup</button></div>
      <div class="item"><div class="main"><div class="t">Restore a backup</div><div class="s">Replaces what's on this device.</div></div><label class="btn small" style="display:inline-flex;align-items:center">Choose file<input type="file" accept="application/json,.json" data-action="restore" hidden></label></div>
      <div class="item"><div class="main"><div class="t">All sales and fans</div><div class="s">Spreadsheet files for every show.</div></div><button class="btn small" data-action="csv-sales">Sales</button><button class="btn small" data-action="csv-fans">Fans</button></div>
      <div class="item"><div class="main"><div class="t">Demo band</div><div class="s">Replaces everything with a sample band so you can practice.</div></div><button class="btn small" data-action="demo-load">Load demo</button></div>
      <div class="item"><div class="main"><div class="t">Erase this device</div><div class="s">Removes everything. Save a backup first.</div></div><button class="btn small danger" data-action="erase">Erase</button></div>
      </div><p class="note" style="margin-top:10px">${S.codes.length} download codes ready on this device. Everything is saved on this phone only.</p>`;
  }
  return `${subtabs("setup", [["band", "Band"], ["products", "Merch"], ["shows", "Shows"], ["data", "Data"]])}<div class="pane" data-keep="setup">${body}</div>`;
}

// ---------- fan screen (after each sale, or a free download)
function renderFan() {
  const o = $("#overlay");
  if (!ui.fan) { o.hidden = true; o.innerHTML = ""; return; }
  const f = ui.fan;
  const link = codeLink(S.band.link, f.code);
  let qr = "";
  try { qr = link ? qrSvg(link, "QR code for your free download") : ""; } catch { qr = ""; }
  o.hidden = false;
  o.innerHTML = `<div class="fan" role="dialog" aria-modal="true" aria-label="Your free download">
    <div class="thanks"><div class="t1">${f.saleId ? "Thank you!" : "A free download for you"}</div><div class="muted">${esc(S.band.note || "Scan to get your free download")}</div></div>
    <div>${qr ? `<div class="qrbox">${qr}</div>` : `<p class="muted" style="text-align:center">Add a download link in Setup to show a QR code here.</p>`}
      <div class="code" style="margin-top:12px">${esc(f.code)}</div><div class="sub">Your download code</div></div>
    <div class="signup">${f.joined ? `<div class="ok">You're on the list. Thanks!</div>` : `
      <form class="form" data-form="fan" novalidate>
        <label class="f">Your email (optional)<input type="email" name="email" placeholder="you@example.com" autocomplete="email" inputmode="email"></label>
        <label class="check"><input type="checkbox" name="consent"><span>Email me about new music and shows from ${esc(S.band.name || "the band")}</span></label>
        <button class="btn" data-fan-submit>Sign me up</button><div class="note" data-fan-msg>Tick the box to sign up. We never share your email.</div>
      </form>`}</div>
    <button class="btn primary done" data-action="fan-done">Done</button></div>`;
}

function openFan(code, saleId = null) {
  ui.fan = { code, saleId, joined: false };
  renderFan();
  $(".done", $("#overlay"))?.focus({ preventScroll: true });
}

// ---------- actions
const actions = {
  go(b) { ui.view = b.dataset.view; if (b.dataset.sub) ui.sub[ui.view] = b.dataset.sub; ui.full = false; render(); view.focus({ preventScroll: true }); },
  sub(b) { ui.sub[b.dataset.key] = b.dataset.sub; render(); },
  add(b) {
    const { p, v } = findV(b.dataset.p, b.dataset.v);
    if (!p || !v) return;
    if (v.stock - inCart(v.id) <= 0) { toast(v.stock <= 0 ? `${itemName(p, v)} is sold out` : `Only ${v.stock} ${itemName(p, v)} left`); return; }
    S.cart ??= [];
    const l = S.cart.find((x) => x.variantId === v.id);
    if (l) l.qty++; else S.cart.push({ productId: p.id, variantId: v.id, qty: 1 });
    commit();
  },
  minus(b) {
    const l = S.cart?.[Number(b.dataset.i)];
    if (!l) return;
    l.qty--;
    if (l.qty <= 0) S.cart.splice(Number(b.dataset.i), 1);
    commit();
  },
  clear() { S.cart = []; commit(); },
  pay(b) {
    if (ui.payLock || !S.cart?.length || !activeShow()) return;
    // a second tap on the same button is ignored; the fan screen covers the table right after
    ui.payLock = true;
    setTimeout(() => { ui.payLock = false; }, 700);
    // check stock again, then take it
    for (const l of S.cart) {
      const { p, v } = findV(l.productId, l.variantId);
      if (!p || !v || v.stock < l.qty) { toast(`Not enough ${p ? itemName(p, v) : "stock"} left`); return; }
    }
    const items = S.cart.map((l) => { const { p, v } = findV(l.productId, l.variantId); v.stock -= l.qty; return { productId: p.id, variantId: v.id, name: p.name, label: v.label, price: p.price, qty: l.qty }; });
    const sale = { id: uid(), showId: S.activeShowId, at: new Date().toISOString(), items, total: items.reduce((a, i) => a + i.price * i.qty, 0), pay: b.dataset.m, code: takeCode(S), undone: false };
    S.sales.push(sale);
    S.gives.push({ id: uid(), showId: S.activeShowId, at: sale.at, code: sale.code, saleId: sale.id });
    S.cart = [];
    commit();
    openFan(sale.code, sale.id);
  },
  free() {
    if (!activeShow()) return;
    const code = takeCode(S);
    S.gives.push({ id: uid(), showId: S.activeShowId, at: new Date().toISOString(), code, saleId: null });
    commit();
    openFan(code);
  },
  undo(b) {
    const s = lastSale();
    if (!s) return;
    if (!armed(b, `Tap again to undo ${money(s.total)} ${PAY[s.pay].toLowerCase()}`)) return;
    s.undone = true;
    s.undoneAt = new Date().toISOString();
    for (const it of s.items) { const { v } = findV(it.productId, it.variantId); if (v) v.stock += it.qty; }
    commit();
    toast(`Undid the ${money(s.total)} sale. Stock is back.`);
  },
  "fan-done"() { ui.fan = null; ui.payLock = false; renderFan(); render(); },
  full() {
    ui.full = !ui.full;
    try { if (ui.full) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen?.(); } catch {}
    render();
  },
  activate(b) { S.activeShowId = b.dataset.s; S.cart = []; ui.reportShow = null; commit(); toast("Selling at this show now"); },
  "del-show"(b) {
    if (!armed(b, "Tap again")) return;
    S.shows = S.shows.filter((x) => x.id !== b.dataset.s);
    S.gives = S.gives.filter((g) => g.showId !== b.dataset.s);
    commit();
  },
  "edit-product"(b) { editProduct(b.dataset.p); },
  backup() { download(`merch-table-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(S, null, 2), "application/json"); },
  "csv-sales"(b) { csvSales(b.dataset.show); },
  "csv-fans"(b) { csvFans(b.dataset.show); },
  "demo-load"(b) {
    if ((S.products.length || S.sales.length) && !armed(b, "Tap again to replace")) return;
    S = demoState();
    ui.view = "sell"; ui.reportShow = null;
    commit();
    toast("Demo band loaded");
  },
  async erase(b) {
    if (!armed(b, "Tap again to erase")) return;
    S = emptyState(); refill(S); ui.view = "setup"; ui.sub.setup = "band"; ui.reportShow = null;
    await commit();
    toast("Erased");
  },
};

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
  if (b.disabled) return;
  const fn = actions[b.dataset.action];
  if (fn) { e.preventDefault(); fn(b); }
  keepAwake();
});

document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.action === "report-show") { ui.reportShow = t.value; render(); }
  if (t.dataset.action === "restore" && t.files?.[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      if (!data || typeof data !== "object" || !Array.isArray(data.products)) throw new Error("not a backup");
      S = normalize(data); refill(S); ui.reportShow = null;
      await commit();
      toast("Backup restored");
    } catch { toast("That file isn't a Merch Table backup"); }
  }
});

document.addEventListener("submit", (e) => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(f));
  const kind = f.dataset.form;
  if (kind === "band") {
    const link = d.link.trim();
    if (link && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(link)) { toast("The link should start with https://"); return; }
    S.band = { name: d.name.trim(), link, note: d.note.trim() || "Scan to get your free download" };
    S.settings.theme = d.theme;
    S.settings.lowStock = Math.max(0, Math.min(99, Number(d.lowStock) || 0));
    commit(); toast("Saved");
  } else if (kind === "show" || kind === "quick-show") {
    if (!d.date) { toast("Pick a date"); return; }
    const sh = { id: uid(), date: d.date, venue: d.venue.trim(), city: d.city.trim() };
    S.shows.push(sh); S.activeShowId = sh.id; S.cart = []; ui.reportShow = null;
    if (kind === "quick-show") ui.view = "sell";
    commit(); toast("Selling at " + (sh.venue || "this show"));
  } else if (kind === "fan") {
    const email = String(d.email ?? "").trim().toLowerCase();
    const msg = $("[data-fan-msg]", f);
    if (!EMAIL_RE.test(email)) { msg.textContent = "That email doesn't look right. Check it and try again."; return; }
    if (!d.consent) { msg.textContent = "Tick the box to sign up."; return; }
    if (S.fans.some((x) => x.email === email && x.consent)) { ui.fan.joined = true; renderFan(); return; }
    S.fans.push({ id: uid(), showId: S.activeShowId, at: new Date().toISOString(), email, consent: true, code: ui.fan?.code ?? null });
    ui.fan.joined = true;
    commit({ quiet: true });
    renderFan();
  }
});

// ---------- product editor (a dialog, so typing never jumps around)
function editProduct(id) {
  const dlg = $("#dlg");
  const p = id ? S.products.find((x) => x.id === id) : null;
  const sized = p ? p.variants.length > 1 || !!p.variants[0].label : false;
  const vrow = (v = { id: "", label: "", stock: 0 }) => `<div class="vrow" data-vid="${esc(v.id)}"><input type="text" name="vl" value="${esc(v.label)}" placeholder="Size" aria-label="Size" autocomplete="off"><input type="number" name="vs" value="${v.stock}" min="0" aria-label="How many"><button type="button" class="btn small ghost" data-x aria-label="Remove size">×</button></div>`;
  dlg.innerHTML = `<form method="dialog" data-editor novalidate>
    <h2>${p ? "Edit item" : "Add item"}</h2>
    <label class="f">Name<input type="text" name="name" value="${esc(p?.name ?? "")}" placeholder="Logo tee" required autocomplete="off"></label>
    <label class="f">Price<input type="text" name="price" value="${p ? (p.price / 100).toFixed(p.price % 100 ? 2 : 0) : ""}" placeholder="25" inputmode="decimal" required autocomplete="off"></label>
    <label class="check"><input type="checkbox" name="sized" ${sized ? "checked" : ""}><span>Comes in sizes</span></label>
    <div data-single ${sized ? "hidden" : ""}><label class="f">How many you have<input type="number" name="stock" min="0" value="${p && !sized ? p.variants[0].stock : 0}"></label></div>
    <div data-multi ${sized ? "" : "hidden"}><div class="vrows">${(sized ? p.variants : ["S", "M", "L", "XL"].map((l) => ({ id: "", label: l, stock: 0 }))).map(vrow).join("")}</div>
      <button type="button" class="btn small" data-addsize style="margin-top:6px">Add a size</button></div>
    <p class="note" data-err></p>
    <div class="row">${p ? `<button type="button" class="btn small danger" data-del>Delete item</button>` : ""}<span class="grow"></span>
      <button type="button" class="btn" data-cancel>Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`;
  const form = $("form", dlg);
  form.sized.addEventListener("change", () => { $("[data-single]", form).hidden = form.sized.checked; $("[data-multi]", form).hidden = !form.sized.checked; });
  $("[data-addsize]", form).addEventListener("click", () => { $(".vrows", form).insertAdjacentHTML("beforeend", vrow()); $(".vrows .vrow:last-child input", form).focus(); });
  $(".vrows", form).addEventListener("click", (e) => { if (e.target.closest("[data-x]")) e.target.closest(".vrow").remove(); });
  $("[data-cancel]", form).addEventListener("click", () => dlg.close());
  form.addEventListener("input", () => { $("[data-err]", form).textContent = ""; });
  $("[data-del]", form)?.addEventListener("click", (e) => {
    if (!armed(e.currentTarget, "Tap again to delete")) return;
    S.products = S.products.filter((x) => x.id !== p.id);
    S.cart = (S.cart ?? []).filter((l) => l.productId !== p.id);
    dlg.close(); commit(); toast("Deleted");
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const err = $("[data-err]", form);
    const name = form.name.value.trim(), price = toCents(form.price.value);
    if (!name) { err.textContent = "Give it a name."; return; }
    if (!Number.isFinite(price) || price <= 0) { err.textContent = "Enter a price, like 25 or 12.50."; return; }
    let variants;
    if (form.sized.checked) {
      variants = [...form.querySelectorAll(".vrow")].map((r) => ({ id: r.dataset.vid || uid(), label: r.querySelector("[name=vl]").value.trim(), stock: Math.max(0, Math.floor(Number(r.querySelector("[name=vs]").value) || 0)) })).filter((v) => v.label);
      if (!variants.length) { err.textContent = "Add at least one size, or untick Comes in sizes."; return; }
      if (new Set(variants.map((v) => v.label.toLowerCase())).size !== variants.length) { err.textContent = "Each size can only be listed once."; return; }
    } else {
      variants = [{ id: (p && !sized ? p.variants[0].id : "") || uid(), label: "", stock: Math.max(0, Math.floor(Number(form.stock.value) || 0)) }];
    }
    variants.forEach((v) => { const old = p?.variants.find((x) => x.id === v.id); v.start = old?.start ?? v.stock; });
    if (p) Object.assign(p, { name, price, variants });
    else S.products.push({ id: uid(), name, price, variants });
    const ids = new Set(S.products.flatMap((x) => x.variants.map((v) => v.id)));
    S.cart = (S.cart ?? []).filter((l) => ids.has(l.variantId));
    dlg.close(); commit(); toast("Saved");
  });
  dlg.showModal();
  form.name.focus();
}

// ---------- exports
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const showById = (id) => S.shows.find((x) => x.id === id);
function csvSales(showId) {
  const rows = [["show_date", "venue", "city", "time", "item", "size", "qty", "price", "line_total", "paid_with", "sale_id", "code", "undone"]];
  for (const s of S.sales.filter((x) => !showId || x.showId === showId)) {
    const sh = showById(s.showId);
    for (const it of s.items) rows.push([sh?.date, sh?.venue, sh?.city, s.at, it.name, it.label, it.qty, (it.price / 100).toFixed(2), (it.price * it.qty / 100).toFixed(2), PAY[s.pay], s.id, s.code, s.undone ? "yes" : ""]);
  }
  download(`sales${showId ? "-" + (showById(showId)?.date ?? "show") : "-all"}.csv`, csv(rows), "text/csv");
}
function csvFans(showId) {
  const rows = [["email", "joined_list", "signed_up_at", "show_date", "venue", "city", "code"]];
  for (const f of S.fans.filter((x) => !showId || x.showId === showId)) {
    const sh = showById(f.showId);
    rows.push([f.email, f.consent ? "yes" : "no", f.at, sh?.date, sh?.venue, sh?.city, f.code]);
  }
  download(`fans${showId ? "-" + (showById(showId)?.date ?? "show") : "-all"}.csv`, csv(rows), "text/csv");
}

// keep the screen on while selling (where the phone allows it)
let lock = null;
async function keepAwake() {
  try { if (!lock && "wakeLock" in navigator && document.visibilityState === "visible") { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") keepAwake(); });

// another tab on this device changed something (for example the board open in a second tab)
chan?.addEventListener("message", async () => { const s = await load(); if (s) { S = normalize(s); render(); } });

document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ui.fan) actions["fan-done"](); });

// ---------- start
(async () => {
  const saved = await load();
  S = saved ? normalize(saved) : emptyState();
  const before = S.codes.length;
  refill(S);
  if (!saved || S.codes.length !== before) await save(S);
  if (!S.products.length) ui.view = "sell";
  render();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  window.__mt = { get state() { return S; }, ui }; // for tests
})();
