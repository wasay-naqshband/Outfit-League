import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
const { wearable, classifyKind, classifyStyle } = createRequire(
  import.meta.url,
)("../scripts/catalog-classify.cjs");
const kind = (title: string, productType = "", tags = "") =>
  wearable({ title, productType, tags })
    ? classifyKind({ title, productType, tags })
    : "HIDDEN";

test("art prints and home goods are not wearable", () => {
  assert.equal(
    kind("Mt Hood Art Print by Tomi Lahdesmaki", "accessory"),
    "HIDDEN",
  );
  assert.equal(kind("Summit Poster", "decor"), "HIDDEN");
  assert.equal(kind("Soy Candle - Cedar"), "HIDDEN");
  // Real clothes that merely contain a trigger word stay.
  assert.equal(kind("Cotton Canvas Jacket", "outerwear"), "Jackets");
  assert.equal(kind("Blanket Shirt - Outerworn", "shirts"), "Shirts");
  assert.equal(kind("Angel Girl Sweatshirt", "sweatshirt"), "Hoodies");
});

test("footwear is never a top, and colourways do not decide the garment", () => {
  assert.equal(
    kind("VANS Premium Old Skool 36 - Pearlized White", "low top sneakers"),
    "Shoes",
  );
  assert.equal(
    kind("Nike Kobe 8 Protro", "low top sneakers", "footwear"),
    "Shoes",
  );
  assert.equal(kind("High Twist Zip Parka - Top Blue", "parkas"), "Jackets");
  assert.equal(kind("Cap Sleeve Top", "tops"), "Tops");
});

test("garment type follows the head noun", () => {
  assert.equal(kind("Insulated Work Jacket Raw Denim"), "Jackets");
  assert.equal(kind("Low Rise Baggy Jeans", "jeans"), "Denim");
  assert.equal(kind("Lynea Halter Bikini Top", "swimwear"), "Swimwear");
  assert.equal(kind("Corset Hoodie", "outerwear"), "Hoodies");
  assert.equal(kind("Canvas Market Tote", "accessory"), "Accessories");
});

test("explicit style words beat the brand default; weak ones do not", () => {
  const s = (title: string, brandStyle: string) =>
    classifyStyle({ title, productType: "", tags: "", brandStyle });
  assert.equal(s("Vintage Wash Tee", "Streetwear").style, "Vintage");
  assert.equal(s("Seamless Training Legging", "Casual").style, "Athleisure");
  // "Oversized" alone must not pull a Y2K brand's item into Streetwear.
  assert.deepEqual(s("Oversized Cami", "Y2K"), {
    style: "Y2K",
    explicit: true,
  });
  assert.equal(s("Duffle Bag", "Streetwear").explicit, false);
});

let db: PGlite;
before(async () => {
  db = new PGlite();
  const base = await readFile(
    "supabase/migrations/202610190004_explore.sql",
    "utf8",
  );
  await db.exec(`create role anon;create role authenticated;`);
  await db.exec(
    base.slice(
      base.indexOf("create table public.explore_outfits"),
      base.indexOf("alter table public.explore_outfits enable"),
    ),
  );
  await db.exec(
    `alter table public.explore_outfits drop constraint explore_outfits_style_check;
     alter table public.explore_outfits add column photo_url text, add column price_label text not null default '';`,
  );
  for (const file of [
    "202611200034_us_explore.sql",
    "202611200035_explore_quality.sql",
    "202611270038_photo_white.sql",
    "202612080039_explore_price.sql",
    "202612090040_explore_strict.sql",
    "202612100041_explore_tabs.sql",
  ])
    await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
});
after(() => db.close());

async function feed(filter: string, search = "") {
  const out: any[] = [];
  let cursor = -1;
  for (;;) {
    const { rows } = await db.query<any>(
      "select * from public.explore_page($1,$2,$3,40)",
      [search, filter, cursor],
    );
    out.push(...rows);
    if (rows.length < 40) return out;
    cursor = rows.at(-1).rank;
  }
}

test("Trending is wearable apparel and shoes only, mixed across brands", async () => {
  const trending = await feed("");
  assert.ok(trending.length > 1000);
  assert.ok(trending.every((x) => x.category !== "Accessories"));
  assert.ok(trending.every((x) => !/art print/i.test(x.name)));
  assert.ok(new Set(trending.slice(0, 40).map((x) => x.brand)).size >= 25);
  assert.equal((await feed("", "mt hood")).length, 0);
});

test("garment tabs match category exactly, so shoes never appear under Tops", async () => {
  for (const category of [
    "Tops",
    "Shirts",
    "Knitwear",
    "Hoodies",
    "Jackets",
    "Denim",
    "Bottoms",
    "Dresses",
    "Shoes",
  ]) {
    const rows = await feed(category);
    assert.ok(rows.length > 50, category);
    assert.ok(
      rows.every((x) => x.category === category),
      category,
    );
  }
  const tops = await feed("Tops");
  assert.ok(!tops.some((x) => /\b(vans|sneaker|old skool)\b/i.test(x.name)));
  assert.ok((await feed("Shoes")).some((x) => /old skool/i.test(x.name)));
});

test("style tabs match style exactly and accessories need explicit evidence", async () => {
  for (const style of [
    "Streetwear",
    "Y2K",
    "Minimal",
    "Casual",
    "Vintage",
    "Athleisure",
    "Formal",
  ]) {
    const rows = await feed(style);
    assert.ok(rows.length > 50, style);
    assert.ok(
      rows.every((x) => x.style === style),
      style,
    );
    assert.ok(
      rows.every((x) => x.category !== "Accessories" || x.style_explicit),
      style,
    );
  }
});

const { backdrop } = createRequire(import.meta.url)(
  "../scripts/photo-white.cjs",
);
// A 100x100 picture of one colour, with an optional dark bottom-left corner.
const picture = (rgb: number[], model = false) => {
  const data = new Uint8Array(100 * 100 * 4);
  for (let i = 0; i < 100 * 100; i++) {
    const dark = model && i % 100 < 10 && i >= 90 * 100;
    data.set([...(dark ? [20, 20, 20] : rgb), 255], i * 4);
  }
  return { data, width: 100, height: 100 };
};

test("only plain light-grey backdrops are lifted to white", () => {
  assert.equal(backdrop(picture([236, 236, 237])), 236);
  assert.equal(backdrop(picture([236, 236, 236], true)), 236);
  assert.equal(backdrop(picture([255, 255, 255])), null);
  assert.equal(backdrop(picture([150, 150, 150])), null);
  assert.equal(backdrop(picture([245, 230, 200])), null);
});

test("backdrop shades reach the Explore feed", async () => {
  const rows = await feed("");
  const lifted = rows.filter((x) => x.photo_white !== null);
  assert.ok(lifted.length > 1000);
  assert.ok(lifted.every((x) => x.photo_white >= 222 && x.photo_white <= 251));
});

test("toys, mystery bags and mailer bags are not catalog items; Minimal stays minimal", () => {
  const {
    wearable,
    classifyStyle,
  } = require("../scripts/catalog-classify.cjs");
  for (const title of [
    "Nermiee Creepiee Creatures Mystery Bag",
    "Take Back Bag by Trashie",
    "Plush Bear Toy",
  ])
    assert.equal(wearable({ title, productType: "", tags: "" }), false, title);
  assert.equal(
    wearable({ title: "Canvas Tote Bag", productType: "", tags: "" }),
    true,
  );
  const style = (title: string) =>
    classifyStyle({ title, productType: "", tags: "", brandStyle: "Minimal" })
      .style;
  assert.equal(style("Leather Bomber Jacket"), "Streetwear");
  assert.equal(style("Cotton Plaid Union Standard Shirt"), "Casual");
  assert.equal(style("Merino Crew Sweater"), "Minimal");
});

test("style and price filters combine: only that style, in price order", async () => {
  const rows = (
    await db.query<{ style: string; price_value: string | null }>(
      "select style, price_value from public.explore_page('', 'Minimal', -1, 40, 'asc', 20, 200)",
    )
  ).rows;
  assert.ok(rows.every((r) => r.style === "Minimal"));
  const prices = rows.map((r) => Number(r.price_value));
  assert.deepEqual(
    prices,
    [...prices].sort((a, b) => a - b),
  );
  assert.ok(prices.every((p) => p >= 20 && p < 200));
});

test("the new Explore tabs each return clothes, never accessories", async () => {
  for (const tab of [
    "Old Money",
    "Oversized / Baggy",
    "Essentials",
    "Gorpcore",
    "Smart Casual",
    "Outerwear",
    "Pants & Denim",
  ]) {
    const rows = await feed(tab);
    assert.ok(rows.length >= 40, `${tab}: ${rows.length}`);
    assert.ok(
      rows.every((x) => x.category !== "Accessories"),
      tab,
    );
  }
});
