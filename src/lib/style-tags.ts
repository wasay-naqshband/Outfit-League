// Saved store pieces carry raw Shopify tag dumps ("todd snyder jackets minimal
// 07012026_deactivate 11252024-email-klayvio-bfcm"). Keep short, human tags;
// from anything else keep only a known style word, else drop it.
const STYLES = [
  "vintage streetwear",
  "y2k streetwear",
  "streetwear",
  "minimal",
  "y2k",
  "casual",
  "vintage",
  "athleisure",
  "formal",
  "eastern",
];
const title = (s: string) =>
  s.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bY2k\b/, "Y2K");
// strict: tags copied from a store (Explore saves) keep only known style words.
export function styleTags(tags: string, strict = false): string[] {
  const out = tags.split(",").flatMap((raw) => {
    const tag = raw.trim().toLowerCase();
    if (!strict && /^[a-z&' ]{2,24}$/.test(tag) && tag.split(" ").length <= 3)
      return [title(tag)];
    const style = STYLES.find((s) =>
      new RegExp(`(^|[^a-z0-9])${s}([^a-z0-9]|$)`).test(tag),
    );
    return style ? [title(style)] : [];
  });
  return [...new Set(out)];
}
