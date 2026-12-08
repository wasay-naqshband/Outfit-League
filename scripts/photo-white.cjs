// Prints SQL that records how grey each studio photo's backdrop is, so the app
// can lift it to white. Re-run after importing new products:
//   node scripts/photo-white.cjs > supabase/migrations/<date>_photo_white.sql
// Reads published products with the public key from .env.
const fs = require("node:fs");
const jpeg = require("jpeg-js");
const png = require("fast-png");

// PNG pixels as RGBA bytes; unusual formats are skipped as unreadable.
function rgba(bytes) {
  const { data, width, height, channels, depth } = png.decode(bytes);
  if (depth !== 8 || channels < 3) throw new Error("Unsupported PNG");
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++)
    for (let c = 0; c < 4; c++)
      out[i * 4 + c] = c < channels ? data[i * channels + c] : 255;
  return { data: out, width, height };
}

// Read only when run as a script; tests (and CI, which has no .env) just import backdrop.
const readEnv = () =>
  Object.fromEntries(
    fs
      .readFileSync(".env", "utf8")
      .split(/\r?\n/)
      .filter((line) => line.includes("="))
      .map((line) => line.split(/=(.*)/).slice(0, 2)),
  );

// The backdrop level (0-255) of a studio shot, or null when there is nothing to
// fix or it isn't a plain light-grey backdrop (lifestyle, coloured, white).
function backdrop({ data, width, height }) {
  const size = Math.max(3, Math.round(width * 0.04));
  const corners = [
    [0, 0],
    [width - size, 0],
    [0, height - size],
    [width - size, height - size],
  ].map(([left, top]) => {
    const channels = [[], [], []];
    for (let y = top; y < top + size; y++)
      for (let x = left; x < left + size; x++)
        for (let c = 0; c < 3; c++)
          channels[c].push(data[(y * width + x) * 4 + c]);
    return channels.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
  });
  // A model often fills one corner; three agreeing corners make a backdrop.
  const levels = corners.map((c) => Math.min(...c)).sort((a, b) => b - a);
  const neutral = corners.filter(
    (c) => Math.max(...c) - Math.min(...c) <= 12 && Math.min(...c) >= 222,
  );
  if (neutral.length < 3 || levels[0] - levels[2] > 10) return null;
  return levels[2] >= 252 ? null : levels[2];
}
module.exports = { backdrop };

async function main() {
  const env = readEnv();
  const rows = [];
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  for (let from = 0; ; from += 1000) {
    const response = await fetch(
      `${env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/explore_outfits?select=id,photo_url&published=eq.true&photo_url=not.is.null&order=id`,
      {
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          range: `${from}-${from + 999}`,
        },
      },
    );
    if (!response.ok) throw new Error("Catalog read failed " + response.status);
    const page = await response.json();
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const found = [];
  let failed = 0,
    next = 0;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      while (next < rows.length) {
        const row = rows[next++];
        try {
          const response = await fetch(
            row.photo_url +
              (row.photo_url.includes("?") ? "&" : "?") +
              "width=200",
            {
              headers: { accept: "image/jpeg" },
              signal: AbortSignal.timeout(20000),
            },
          );
          const bytes = Buffer.from(await response.arrayBuffer());
          // The CDN keeps some originals as PNG whatever we ask for.
          const level = backdrop(
            bytes[0] === 0x89
              ? rgba(bytes)
              : jpeg.decode(bytes, { useTArray: true }),
          );
          if (level) found.push([row.id, level]);
        } catch (error) {
          failed++;
          if (failed <= 6) console.error(row.id, String(error).slice(0, 120));
        }
      }
    }),
  );
  found.sort((a, b) => a[0].localeCompare(b[0]));
  console.error(
    `${rows.length} photos, ${found.length} grey backdrops, ${failed} unread`,
  );
  console.log(`-- Backdrop shade of grey studio photos (scripts/photo-white.cjs). Null means
-- leave the photo alone. explore_page returns whole rows, so it comes with them.
alter table public.explore_outfits
 add column if not exists photo_white smallint check(photo_white between 222 and 251);
update public.explore_outfits o set photo_white=v.white from (values
${found.map(([id, level]) => `('${id.replace(/'/g, "''")}',${level})`).join(",\n")}
) v(id,white) where o.id=v.id;
notify pgrst, 'reload schema';`);
}
if (require.main === module) main();
