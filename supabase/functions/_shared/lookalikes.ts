// Shopping and visual search helpers shared by Scan and Try On.
import { fetchPublicAsset, type ResolveDns } from "./link-image.ts";
export type Lookalike = {
  title: string;
  store: string;
  price: number | null; // USD; null when only the store page shows it
  url: string;
  image: string;
  score?: number; // 0–10 look-alike score from the AI
};

const https = (value: unknown) => {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};
// "$1,249.99", "$49.99 now", "49.99" → number; anything else → null.
export const usd = (value: unknown) => {
  const match =
    typeof value === "string"
      ? value.match(/\$?\s*([\d,]+(?:\.\d{1,2})?)/)
      : null;
  const price = match ? Number(match[1]!.replace(/,/g, "")) : NaN;
  return Number.isFinite(price) && price > 0 && price < 10000 ? price : null;
};

async function serper(
  key: string,
  kind: "shopping" | "lens" | "search",
  body: Record<string, unknown>,
  request: typeof fetch,
) {
  const response = await request(`https://google.serper.dev/${kind}`, {
    method: "POST",
    headers: { "X-API-KEY": key, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ gl: "us", hl: "en", ...body }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 429 ? "PROVIDER_BUSY" : "LOOKALIKES_FAILED",
    );
  return await response.json();
}

// US shopping results with a real price, secure link and photo.
export async function shopping(
  key: string,
  query: string,
  request: typeof fetch = fetch,
  num = 20,
): Promise<Lookalike[]> {
  const data = await serper(key, "shopping", { q: query, num }, request);
  return ((data?.shopping ?? []) as Record<string, unknown>[])
    .map((item) => ({
      title: String(item.title ?? "")
        .trim()
        .slice(0, 120),
      store: String(item.source ?? "")
        .trim()
        .slice(0, 60),
      price: usd(item.price),
      url: https(item.link),
      image: https(item.imageUrl),
    }))
    .filter(
      (item): item is Lookalike =>
        !!item.title &&
        !!item.store &&
        !!item.price &&
        !!item.url &&
        !!item.image,
    );
}

// Store pages a US shopper can use: no social, wholesale or foreign storefronts.
const NOT_STORES =
  /(^|\.)(instagram|tiktok|pinterest|facebook|youtube|reddit|x|twitter|dhgate|alibaba|mercadolibre|ebay)\./;
export function usStorePage(link: string | null) {
  if (!link) return false;
  const url = new URL(link);
  const host = url.hostname.toLowerCase();
  const sub = host.split(".").length > 2 ? host.split(".")[0]! : "";
  return (
    /\.(com|us)$/.test(host) &&
    /^(?:www\d*|us|m|shop|store)?$/.test(sub) &&
    !NOT_STORES.test(host) &&
    url.pathname.length > 1 &&
    // Foreign storefront paths like /au/en/ or /is-en/.
    !/^\/(?!(?:us|en[-_]us)(?:\/|$))[a-z]{2}([-_][a-z]{2})?(\/|$)/i.test(
      url.pathname,
    )
  );
}

// Require a priced Shopping result and a recognizable product-detail route.
const NON_PRODUCT_HOST =
  /(^|\.)(faire|fashiongo|creoate|abound|framer|piclumen|pinterest|instagram|tiktok|behance|dribbble|midjourney|freepik|unsplash|pexels|shutterstock|adobe|canva|wordpress|blogspot)\./;
export function shoppingProductPage(link: string) {
  const secure = https(link);
  if (!secure || !usStorePage(secure) || isGoogle(secure)) return false;
  const { hostname, pathname, username, password, port } = new URL(secure);
  return (
    !username &&
    !password &&
    !port &&
    !NON_PRODUCT_HOST.test(hostname) &&
    (/\/(?:products?|productpage|prd|p|dp|ip)\/[^/]+|\/productpage\.[^/]+|\/prd-\d+(?:\/|$)/i.test(
      pathname,
    ) ||
      (/(^|\.)pacsun\.com$/.test(hostname) &&
        /\/[a-z0-9-]+-\d+\.html$/i.test(pathname)) ||
      (/(^|\.)zara\.com$/.test(hostname) && /-p\d+\.html$/i.test(pathname)))
  );
}

// Visual matches: products that look like the garment (no prices), plus
// their names as extra shopping queries.
export async function lens(
  key: string,
  imageUrl: string,
  request: typeof fetch = fetch,
): Promise<{ items: Lookalike[]; queries: string[] }> {
  const data = await serper(key, "lens", { url: imageUrl }, request);
  const organic = (data?.organic ?? []) as Record<string, unknown>[];
  const items = organic
    .map((item) => ({
      title: String(item.title ?? "")
        .split(/[|–—]/)[0]!
        .trim()
        .slice(0, 120),
      store: String(item.source ?? "")
        .trim()
        .slice(0, 60),
      price: null as number | null,
      url: https(item.link),
      image: https(item.thumbnailUrl) ?? https(item.imageUrl),
    }))
    .filter(
      (item) =>
        !!item.title && !!item.store && !!item.image && usStorePage(item.url),
    ) as Lookalike[];
  const seen = new Set<string>();
  const queries = items
    .map((item) =>
      item.title
        .replace(/[^\p{L}\p{N}' -]/gu, " ")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 10)
        .join(" "),
    )
    .filter((q) => q.length > 8 && !seen.has(q) && !!seen.add(q))
    .slice(0, 2);
  return { items, queries };
}

// Resolve only Shopping-derived offers, and never surface unresolved redirects.
export async function verifiedOffers(
  key: string,
  items: Lookalike[],
  request: typeof fetch = fetch,
) {
  const offers: Lookalike[] = [];
  const pages = new Set<string>();
  const images = new Set<string>();
  for (let i = 0; i < items.length && offers.length < 8; i += 3) {
    const batch = await Promise.all(
      items.slice(i, i + 3).map(async (item) => ({
        ...item,
        url: await storeLink(key, item, request, true).catch(() => item.url),
      })),
    );
    for (const item of batch) {
      if (
        typeof item.price !== "number" ||
        !Number.isFinite(item.price) ||
        item.price <= 0 ||
        !shoppingProductPage(item.url) ||
        !https(item.image)
      )
        continue;
      const page = new URL(item.url);
      const image = new URL(item.image);
      const pageKey =
        page.hostname.replace(/^www\d*\./, "") +
        page.pathname.replace(/\/$/, "");
      const imageKey = image.hostname + image.pathname;
      if (pages.has(pageKey) || images.has(imageKey)) continue;
      pages.add(pageKey);
      images.add(imageKey);
      offers.push(item);
      if (offers.length === 8) break;
    }
  }
  return offers;
}

// Read a USD offer attached to Product JSON-LD, never an estimated price range.
export function productPrice(html: string): number | null {
  function offerPrice(value: unknown): number | null {
    if (!value || typeof value !== "object") return null;
    if (Array.isArray(value)) {
      for (const offer of value) {
        const price = offerPrice(offer);
        if (price !== null) return price;
      }
      return null;
    }
    const offer = value as Record<string, unknown>;
    if (
      offer.priceCurrency !== "USD" ||
      /OutOfStock|Discontinued|SoldOut/i.test(String(offer.availability ?? ""))
    )
      return null;
    const price = Number(offer.price);
    return Number.isFinite(price) && price > 0 ? price : null;
  }
  function find(value: unknown): number | null {
    if (!value || typeof value !== "object") return null;
    const object = value as Record<string, unknown>;
    const types = Array.isArray(object["@type"])
      ? object["@type"]
      : [object["@type"]];
    if (types.includes("Product")) {
      const price = offerPrice(object.offers);
      if (price !== null) return price;
    }
    for (const child of Object.values(object)) {
      const price = find(child);
      if (price !== null) return price;
    }
    return null;
  }
  for (const script of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const price = find(JSON.parse(script[1]!));
      if (price !== null) return price;
    } catch {
      // A malformed metadata block must not prevent checking another block.
    }
  }
  return null;
}

// Scan returns only public product pages with a resolved current USD offer.
export async function retailOffers(
  key: string,
  items: Lookalike[],
  request: typeof fetch = fetch,
  resolve?: ResolveDns,
  count = 3,
): Promise<Lookalike[]> {
  const candidates = await verifiedOffers(key, items, request);
  const checked = await Promise.all(
    candidates.map(async (item) => {
      try {
        const page = await fetchPublicAsset(
          item.url,
          2_000_000,
          request,
          resolve,
        );
        if (!page.type.includes("html") || !shoppingProductPage(page.url))
          return null;
        const html = new TextDecoder().decode(page.data);
        const price = productPrice(html);
        // The link must open the very product shown: store search can land on
        // a neighbouring product of the same store.
        return price === null || !samePiece(item.title, pageName(html))
          ? null
          : { ...item, url: page.url, price };
      } catch {
        return null;
      }
    }),
  );
  return pieceOptions(
    checked.filter((item) => item !== null),
    count,
  );
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "men",
  "mens",
  "women",
  "womens",
  "unisex",
  "new",
  "sale",
  "size",
]);
// Lowercase words, "gray" = "grey", plural "s" dropped: "Washed Greys" ≈ "washed grey".
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/gray/g, "grey")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/s$/, ""));

// The product's own name from its page: Product JSON-LD, else og:title, else <title>.
export function pageName(html: string): string {
  const find = (value: unknown): string => {
    if (!value || typeof value !== "object") return "";
    const object = value as Record<string, unknown>;
    const types = Array.isArray(object["@type"])
      ? object["@type"]
      : [object["@type"]];
    if (types.includes("Product") && typeof object.name === "string")
      return object.name;
    for (const child of Object.values(object)) {
      const name = find(child);
      if (name) return name;
    }
    return "";
  };
  for (const script of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const name = find(JSON.parse(script[1]!));
      if (name) return name;
    } catch {
      // Another block may be valid.
    }
  }
  return (
    html.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    )?.[1] ??
    html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ??
    ""
  );
}
// Same product when most of the shown title's words are in the page's name.
// A page with no readable name can't be checked and passes.
export function samePiece(shown: string, page: string): boolean {
  const want = words(shown);
  const have = new Set(words(page));
  if (!want.length || !have.size) return true;
  return want.filter((w) => have.has(w)).length / want.length >= 0.6;
}

// Garment type by its head noun (the last one named: "graphic bomber jacket").
const FAMILIES: [string, RegExp][] = [
  [
    "outer",
    /\b(bomber|jacket|coat|parka|puffer|windbreaker|anorak|blazer|varsity|trucker|shacket|fleece|vest|trench|overcoat|peacoat)s?\b/g,
  ],
  ["hoodie", /\b(hoodie|hooded|sweatshirt|crewneck)s?\b/g],
  ["knit", /\b(sweater|pullover|knit|jumper|cardigan|turtleneck)s?\b/g],
  [
    "top",
    /\b(t-?shirt|tee|shirt|top|blouse|tank|polo|henley|bodysuit|cami)s?\b/g,
  ],
  [
    "bottom",
    /\b(pants?|jeans?|trousers?|shorts?|skirt|cargos?|joggers?|sweatpants|leggings?|chinos?)\b/g,
  ],
  [
    "shoe",
    /\b(sneakers?|shoes?|boots?|loafers?|sandals?|trainers?|clogs?|heels?|slides)\b/g,
  ],
  ["dress", /\b(dress|gown|jumpsuit|romper)s?\b/g],
  ["bag", /\b(bag|tote|backpack|purse|wallet|crossbody)s?\b/g],
  ["head", /\b(hat|cap|beanie|bucket)s?\b/g],
];
export function family(text: string): string | null {
  let best: [number, string] | null = null;
  for (const [name, re] of FAMILIES)
    for (const m of text.toLowerCase().matchAll(re))
      if (!best || m.index! > best[0]) best = [m.index!, name];
  return best?.[1] ?? null;
}
// Shopping results of the scanned garment's type, best word and colour matches
// first (Google's order breaks ties).
export function relevantFirst(
  items: Lookalike[],
  scan: { name: string; query: string; colors: { name: string }[] },
): Lookalike[] {
  const want = family(scan.name) ?? family(scan.query);
  const terms = new Set(words(scan.name + " " + scan.query));
  const colours = new Set(scan.colors.flatMap((c) => words(c.name)));
  const score = (item: Lookalike) =>
    words(item.title).reduce(
      (n, w) => n + (colours.has(w) ? 2 : terms.has(w) ? 1 : 0),
      0,
    );
  return items
    .map((item, i) => ({ item, i, s: score(item) }))
    .filter(({ item }) => {
      const have = family(item.title);
      return !want || !have || have === want;
    })
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ item }) => item);
}

// Small product photo for the AI score, bounded and image-only.
export async function thumbnail(
  url: string,
  request: typeof fetch = fetch,
): Promise<{ mime: string; data: string } | null> {
  let photo: { type: string; data: Uint8Array };
  try {
    photo = await fetchPublicAsset(url, 1_500_000, request);
  } catch {
    return null;
  }
  const mime = photo.type;
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) return null;
  const bytes = photo.data;
  let text = "";
  for (let i = 0; i < bytes.length; i += 16384)
    text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { mime, data: btoa(text) };
}

// Close matches (7+) first; if fewer than three, top up with similar styles
// (5–6). One per store, closest first, then cheapest (unpriced last).
// Without scores, fall back to cheapest first.
// "Shein", "shein.com" and "SHEIN" are one store.
const storeKey = (store: string) =>
  store
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.(com|us)$/, "")
    .trim();
const cheaper = (a: Lookalike, b: Lookalike) =>
  (a.price ?? Infinity) - (b.price ?? Infinity);
export function rank(items: Lookalike[]): Lookalike[] {
  const scored = items.some((item) => item.score !== undefined);
  const best = new Map<string, Lookalike>();
  for (const item of items
    .slice()
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || cheaper(a, b)))
    if (!best.has(storeKey(item.store))) best.set(storeKey(item.store), item);
  const stores = [...best.values()];
  if (!scored) return stores.sort(cheaper).slice(0, 6);
  const close = stores.filter((item) => item.score! >= 7);
  const similar = stores.filter((item) => item.score! >= 5 && item.score! < 7);
  const [closest, ...rest] = [
    ...close,
    ...(close.length < 3 ? similar.slice(0, 3 - close.length) : []),
  ];
  return closest ? [closest, ...rest.sort(cheaper)].slice(0, 6) : [];
}

// Shop the look, from Google's relevance order (one per store, top 8): the
// closest result, the cheapest of the rest, then the next closest.
export function pieceOptions(items: Lookalike[], count = 3): Lookalike[] {
  const seen = new Set<string>();
  const [best, ...rest] = items
    .filter(
      (item) =>
        !seen.has(storeKey(item.store)) && !!seen.add(storeKey(item.store)),
    )
    .slice(0, Math.max(8, count));
  if (!best) return [];
  const cheapest = rest.slice().sort(cheaper)[0];
  return [
    best,
    ...rest.filter((item) => item === cheapest),
    ...rest.filter((item) => item !== cheapest),
  ].slice(0, count);
}

// "zarausa" (Zara USA) is zara.com; "walmart" is walmart.com.
const sameStore = (domain: string, name: string) =>
  domain === name ||
  (domain.length >= 3 && (name.startsWith(domain) || domain.startsWith(name)));
export const isGoogle = (url: string) =>
  /(^|\.)google\./.test(new URL(url).hostname);
// Shop the look: up to 3 options that open the store's own product page.
// Links are resolved now, in parallel, so tapping Shop opens instantly.
export async function directOptions(
  key: string,
  items: Lookalike[],
  request: typeof fetch = fetch,
  count = 3,
): Promise<Lookalike[]> {
  // Up to 8 stores, 3 lookups at a time, stopping once `count` resolve: a
  // burst of lookups gets throttled, and every throttled one was lost.
  const candidates = pieceOptions(items, count + 5);
  const found: Lookalike[] = [];
  for (let i = 0; i < candidates.length && found.length < count; i += 3) {
    const batch = await Promise.all(
      candidates.slice(i, i + 3).map((item) =>
        storeLink(key, item, request)
          .then((url) => ({ ...item, url }))
          .catch(() => item),
      ),
    );
    found.push(...batch.filter((item) => !isGoogle(item.url)));
  }
  return pieceOptions(found, count);
}
// Products clearly made for the other department ("Women's …" for a man).
export function forShopper(
  items: Lookalike[],
  department: "men" | "women" | null,
) {
  if (!department) return items;
  const other =
    department === "men"
      ? /\b(women'?s?|womens|woman|ladies|girls?)\b/i
      : /\b(men'?s?|mens|man|boys?)\b/i;
  return items.filter((item) => !other.test(item.title));
}
// Shop tab rails: shared by everyone in a department and style, so results
// are cached per query (and the shopper's department per account).
// ponytail: per-isolate memory cache; a table if cold starts cost too much.
const FEED_TTL = 6 * 60 * 60 * 1000;
const feedCache = new Map<string, { at: number; items: Lookalike[] }>();
export async function cachedRail(
  query: string,
  load: () => Promise<Lookalike[]>,
) {
  const hit = feedCache.get(query);
  if (hit && Date.now() - hit.at < FEED_TTL) return hit.items;
  const items = await load();
  if (items.length) {
    feedCache.delete(query);
    if (feedCache.size >= 500) feedCache.delete(feedCache.keys().next().value!);
    feedCache.set(query, { at: Date.now(), items });
  }
  return items;
}
export function feedRails(
  department: "men" | "women" | null,
  styles: string[],
) {
  const d =
    department === "men" ? "men's" : department === "women" ? "women's" : "";
  const q = (text: string) => (d + " " + text).trim();
  const style = (styles[0] ?? "everyday").toLowerCase();
  return [
    {
      id: "style",
      title: "Picked for your style",
      query: q(style + " hoodie"),
    },
    { id: "outerwear", title: "Jackets and layers", query: q("jacket") },
    { id: "tops", title: "Everyday tops", query: q(style + " t-shirt") },
    { id: "bottoms", title: "Jeans and trousers", query: q("wide leg jeans") },
    { id: "shoes", title: "Sneakers and shoes", query: q("sneakers") },
    {
      id: "extras",
      title: "Bags and accessories",
      query: q("accessories bag"),
    },
  ];
}
// Google Shopping links open Google, not the store. Find the store's own
// product page with one web search (done when "Buy" is tapped, then saved).
export async function storeLink(
  key: string,
  item: Lookalike,
  request: typeof fetch = fetch,
  productOnly = false,
): Promise<string> {
  if (!isGoogle(item.url)) return item.url;
  const data = await serper(
    key,
    "search",
    { q: item.title + " " + item.store, num: 10 },
    request,
  );
  // "Walmart - Zpanxa" → "walmart", "H&M" → "hm", "shein.com" → "shein".
  const name = storeKey(item.store.split(/ - |\(/)[0]!).replace(
    /[^a-z0-9]/g,
    "",
  );
  // The store's own domain (www2.hm.com → "hm"), on a product page, not a
  // category, search or listing page.
  const domain = (link: string) =>
    new URL(link).hostname.toLowerCase().split(".").slice(-2)[0]!;
  const listing =
    /\/(browse|brand|b|search[\w-]*|s|c|category|categories|collections?|shop|catalog|deals)(\/|$|\?|\.)/i;
  const links = ((data?.organic ?? []) as { link?: unknown }[])
    .map((result) => https(result.link))
    .filter((link): link is string => !!link);
  return (
    links.find(
      (link) =>
        name.length > 1 &&
        sameStore(domain(link).replace(/[^a-z0-9]/g, ""), name) &&
        (productOnly
          ? shoppingProductPage(link)
          : !listing.test(new URL(link).pathname)),
    ) ?? item.url
  );
}
