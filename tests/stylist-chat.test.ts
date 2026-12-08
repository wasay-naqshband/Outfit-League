import test from "node:test";
import assert from "node:assert/strict";
import { OFF_TOPIC, stylistChat } from "../supabase/functions/_shared/stylist";

// Fake Gemini: returns the given JSON as the model's text.
const gemini = (value: unknown) =>
  (async () =>
    new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
      }),
    )) as unknown as typeof fetch;

test("chat declines anything that is not fashion", async () => {
  const out = await stylistChat(
    "k",
    [{ role: "user", text: "what is 2+2" }],
    gemini({ fashion: false, reply: "4", suggestions: [] }),
  );
  assert.equal(out.reply, OFF_TOPIC);
  assert.equal(out.fashion, false);
  assert.ok(out.suggestions.length >= 3);
});

test("chat passes fashion answers through, bounded", async () => {
  const out = await stylistChat(
    "k",
    [{ role: "user", text: "style cargo pants" }],
    gemini({
      fashion: true,
      reply: "Pair them with a fitted tee.",
      suggestions: ["a", "b", "c", "d"],
    }),
  );
  assert.equal(out.reply, "Pair them with a fitted tee.");
  assert.equal(out.suggestions.length, 3);
});
