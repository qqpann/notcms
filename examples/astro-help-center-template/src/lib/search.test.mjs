import assert from "node:assert/strict";
import { test } from "node:test";
import { search } from "./search.ts";

const entry = (title, fields = {}) => ({
  title,
  url: `/${title}/`,
  category: "",
  description: "",
  keywords: "",
  text: "",
  ...fields,
});
const titles = (entries, query) =>
  search(entries, query).map(({ title }) => title);

test("finds words written in other forms", () => {
  const entries = [entry("スマホでQRコードを読み取る")];
  for (const query of ["ＱＲ", "qr", "すまほ", "読み取る"]) {
    assert.deepEqual(titles(entries, query), [entries[0].title], query);
  }
});

test("needs every word, in any field", () => {
  const entries = [
    entry("Refund one ticket", { text: "Open the order." }),
    entry("Refund everyone", { text: "Cancel the show." }),
  ];
  assert.deepEqual(titles(entries, "refund order"), ["Refund one ticket"]);
  assert.deepEqual(titles(entries, "refund parking"), []);
  assert.deepEqual(titles(entries, "  "), []);
});

test("puts matches in the title before matches in the body", () => {
  const entries = [
    entry("Plans", { text: "Payouts are included." }),
    entry("Payouts"),
    entry("Bank account", { keywords: "payouts" }),
  ];
  assert.deepEqual(titles(entries, "payouts"), [
    "Payouts",
    "Bank account",
    "Plans",
  ]);
});
