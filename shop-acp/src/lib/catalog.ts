// The demo store's catalog, shared by all three apps. A made-up coffee-gear shop: no real brand.
// Prices are integer minor units (cents, USD). `stock` is the starting stock; the checkout app
// keeps live stock and price in its database so it can show a price or stock change mid-checkout.

export interface Product {
  id: string;
  name: string;
  category: "grinder" | "brewer" | "kettle" | "scale" | "beans" | "accessory";
  price: number;
  stock: number;
  rating: number; // 0-5, one decimal
  summary: string;
  specs: Record<string, string>;
  image: string; // emoji stand-in, so no image hosting is needed
}

export const STORE = {
  name: "Kettle & Pine",
  currency: "usd",
  tagline: "Coffee gear, sold by agents",
};

export const CATALOG: Product[] = [
  { id: "grinder-burr-48", name: "Burr Grinder 48", category: "grinder", price: 14900, stock: 12, rating: 4.6, summary: "48 mm flat burrs, 40 grind settings, quiet motor.", specs: { burrs: "48 mm flat steel", settings: "40", weight: "2.1 kg" }, image: "⚙️" },
  { id: "grinder-hand-38", name: "Hand Grinder 38", category: "grinder", price: 8900, stock: 20, rating: 4.4, summary: "Travel hand grinder with 38 mm conical burrs.", specs: { burrs: "38 mm conical", settings: "stepless", weight: "0.6 kg" }, image: "🫙" },
  { id: "brewer-pour-02", name: "Pour-over Cone 02", category: "brewer", price: 2900, stock: 40, rating: 4.7, summary: "Ceramic cone for 1-4 cups, spiral ribs.", specs: { material: "ceramic", cups: "1-4", filter: "02 cone" }, image: "🔻" },
  { id: "brewer-press-8", name: "French Press 8-cup", category: "brewer", price: 3900, stock: 25, rating: 4.3, summary: "Double-wall steel press, keeps coffee hot for an hour.", specs: { material: "steel", capacity: "1 L", walls: "double" }, image: "🫖" },
  { id: "brewer-aero", name: "Travel Press", category: "brewer", price: 3400, stock: 3, rating: 4.8, summary: "Compact pressure brewer for one cup.", specs: { material: "BPA-free plastic", cups: "1", weight: "0.3 kg" }, image: "🧪" },
  { id: "kettle-goose-1", name: "Gooseneck Kettle 1 L", category: "kettle", price: 7900, stock: 15, rating: 4.6, summary: "Electric gooseneck, holds temperature to 1 °C.", specs: { capacity: "1 L", control: "40-100 °C", power: "1200 W" }, image: "🫗" },
  { id: "kettle-stove-06", name: "Stovetop Gooseneck 0.6 L", category: "kettle", price: 3600, stock: 18, rating: 4.2, summary: "Simple stovetop pour-over kettle.", specs: { capacity: "0.6 L", heat: "gas, induction", material: "steel" }, image: "🔥" },
  { id: "scale-timer", name: "Brew Scale with Timer", category: "scale", price: 4500, stock: 30, rating: 4.5, summary: "0.1 g scale with built-in timer, USB-C.", specs: { precision: "0.1 g", max: "2 kg", charging: "USB-C" }, image: "⚖️" },
  { id: "beans-ethiopia", name: "Ethiopia Guji, 250 g", category: "beans", price: 1800, stock: 60, rating: 4.9, summary: "Light roast: peach, jasmine, black tea.", specs: { roast: "light", process: "washed", origin: "Guji, Ethiopia" }, image: "🫘" },
  { id: "beans-colombia", name: "Colombia Huila, 250 g", category: "beans", price: 1600, stock: 2, rating: 4.6, summary: "Medium roast: caramel, red apple, cocoa.", specs: { roast: "medium", process: "washed", origin: "Huila, Colombia" }, image: "🫘" },
  { id: "acc-filters-100", name: "Paper Filters 02 (100)", category: "accessory", price: 700, stock: 200, rating: 4.5, summary: "Unbleached cone filters, size 02.", specs: { count: "100", size: "02", paper: "unbleached" }, image: "📄" },
  { id: "acc-canister", name: "Airtight Canister", category: "accessory", price: 2400, stock: 0, rating: 4.4, summary: "Vacuum-seal canister for 250 g of beans. Out of stock.", specs: { capacity: "250 g beans", seal: "vacuum lid", material: "steel" }, image: "🥫" },
];

export const SHIPPING = [
  { id: "ship-standard", title: "Standard shipping", subtitle: "3-5 business days", amount: 600 },
  { id: "ship-express", title: "Express shipping", subtitle: "1-2 business days", amount: 1500 },
];

export const TAX_RATE = 0.08; // flat demo tax

export function findProduct(id: string) {
  return CATALOG.find((p) => p.id === id);
}

export function money(cents: number, currency = "usd") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
}

export function searchCatalog(opts: { query?: string; category?: string; maxPrice?: number; inStockOnly?: boolean; limit?: number }) {
  const q = (opts.query ?? "").toLowerCase().trim();
  const words = q.split(/\s+/).filter(Boolean);
  let rows = CATALOG.filter((p) => {
    if (opts.category && p.category !== opts.category) return false;
    if (opts.maxPrice != null && p.price > opts.maxPrice) return false;
    if (opts.inStockOnly && p.stock <= 0) return false;
    if (!words.length) return true;
    const hay = `${p.name} ${p.category} ${p.summary} ${Object.values(p.specs).join(" ")}`.toLowerCase();
    return words.some((w) => hay.includes(w));
  });
  rows = rows.sort((a, b) => b.rating - a.rating);
  return rows.slice(0, opts.limit ?? 10);
}
