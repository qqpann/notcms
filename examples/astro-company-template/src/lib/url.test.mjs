import assert from "node:assert/strict";
import { test } from "node:test";
import { toSlug } from "./url.ts";

test("reads the slug of a page the way people type it", () => {
  assert.equal(toSlug("about", "id"), "about");
  assert.equal(toSlug(" /about/ ", "id"), "about");
  assert.equal(toSlug(null, "id"), "id");
  assert.equal(toSlug("/", "id"), "id");
  assert.throws(() => toSlug("guides/intro", "id"), /guides\/intro/);
});
