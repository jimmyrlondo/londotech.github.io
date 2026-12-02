// A made-up band to try the table with. Load it from Setup, Data.
import { uid, emptyState } from "./store.js";
import { refill } from "./codes.js";

const v = (label, stock) => ({ id: uid(), label, stock, start: stock });

export function demoState() {
  const s = emptyState();
  s.band = { name: "The Demo Tapes", link: "https://getencoremusic.studio/", note: "Scan to get your free download" };
  s.products = [
    { id: uid(), name: "Logo tee", price: 2500, variants: [v("S", 6), v("M", 10), v("L", 10), v("XL", 4)] },
    { id: uid(), name: "Tour tee", price: 3000, variants: [v("S", 2), v("M", 3), v("L", 0), v("XL", 2)] },
    { id: uid(), name: "Vinyl LP", price: 3000, variants: [v("", 12)] },
    { id: uid(), name: "CD", price: 1000, variants: [v("", 25)] },
    { id: uid(), name: "Tote bag", price: 1500, variants: [v("", 2)] },
    { id: uid(), name: "Sticker", price: 300, variants: [v("", 80)] },
  ];
  const show = { id: uid(), date: new Date().toISOString().slice(0, 10), venue: "The Corner Room", city: "Denver, CO" };
  s.shows = [show];
  s.activeShowId = show.id;
  refill(s);
  return s;
}
