import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// People copy one template at a time, so the templates cannot import a shared
// package. They carry copies of the same files instead, and a fix to one copy
// has to reach the others.
const SHARED_FILES = [
  ".gitignore",
  "LICENSE",
  "demo/run.mjs",
  "demo/server.mjs",
  "notcms.config.json",
  "src/components/Picture.astro",
  "src/lib/date.test.mjs",
  "src/lib/date.ts",
  "src/lib/fresh-content.mjs",
  "src/lib/images.ts",
  "src/lib/markdown.test.mjs",
  "src/lib/markdown.ts",
  "src/lib/url.test.mjs",
  "src/lib/url.ts",
  "src/pages/robots.txt.ts",
  "src/site/index.ts",
  "tsconfig.json",
];
// The help center has no images outside its articles.
const EXCEPTIONS = new Set([
  "astro-help-center-template/src/components/Picture.astro",
]);

const examples = fileURLToPath(new URL("../examples/", import.meta.url));
const templates = readdirSync(examples).filter((name) =>
  /^astro-.+-template$/.test(name)
);

test("the Astro templates carry the same copies of their shared files", () => {
  assert.ok(templates.length > 1);
  for (const file of SHARED_FILES) {
    const [first, ...others] = templates.filter(
      (template) => !EXCEPTIONS.has(`${template}/${file}`)
    );
    const expected = readFileSync(`${examples}${first}/${file}`, "utf8");
    for (const template of others) {
      assert.equal(
        readFileSync(`${examples}${template}/${file}`, "utf8"),
        expected,
        `${template}/${file} differs from ${first}/${file}`
      );
    }
  }
});

test("the Japanese and English samples of a template have the same pages", () => {
  for (const template of templates) {
    const [english, japanese] = ["en", "ja"].map((lang) =>
      readdirSync(`${examples}${template}/demo/content/${lang}`, {
        recursive: true,
      }).sort()
    );
    assert.deepEqual(japanese, english, template);
  }
});
