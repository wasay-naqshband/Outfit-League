import test from "node:test";
import assert from "node:assert/strict";
import { styleTags } from "../src/lib/style-tags";

test("style tags drop Shopify dumps but keep the style word", () => {
  assert.deepEqual(
    styleTags(
      "todd snyder sportcoat jackets minimal 07012026_deactivate 11252024-email-klayvio-bfcm",
    ),
    ["Minimal"],
  );
  assert.deepEqual(
    styleTags("john elliott shirts shirts minimal 06.25.2026 08.24.26 50%-off"),
    ["Minimal"],
  );
  assert.deepEqual(styleTags("vintage streetwear, Y2K streetwear, cosy"), [
    "Vintage Streetwear",
    "Y2K Streetwear",
    "Cosy",
  ]);
  assert.deepEqual(styleTags("11252024-email-klayvio-bfcm, best-seller"), []);
  assert.deepEqual(styleTags(""), []);
  // Store tags: brand/category words are not styles.
  assert.deepEqual(styleTags("todd snyder jackets", true), []);
  assert.deepEqual(styleTags("kith hoodies streetwear", true), ["Streetwear"]);
});
