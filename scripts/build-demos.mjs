// Builds the Astro templates with their sample pages into one static site:
//
//   node scripts/build-demos.mjs [output directory]
//
//   /blog/  /company/  /help/          English
//   /ja/blog/  /ja/company/  /ja/help/ Japanese
//
// CI runs it to check that each template builds in both languages, works under
// a base path, and has no broken links. DEMOS_URL sets the public address.
// demos.wrangler.jsonc publishes the result at https://demo.notcms.com.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const TEMPLATES = {
  blog: "astro-blog-template",
  company: "astro-company-template",
  help: "astro-help-center-template",
};
const LANGUAGES = ["en", "ja"];
const LABELS = {
  en: {
    note: "A sample site made with Notion and NotCMS. The people and businesses in it are fictional.",
    source: "Use this template",
    other: "日本語",
  },
  ja: {
    note: "Notion と NotCMS でつくった見本のサイトです。登場する会社や人物は架空のものです。",
    source: "このテンプレートを使う",
    other: "English",
  },
};
const REPOSITORY = "https://github.com/qqpann/notcms/tree/main/examples";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.resolve(process.argv[2] ?? path.join(root, "dist-demos"));
const origin = new URL(process.env.DEMOS_URL ?? "https://example.com").origin;
const run = promisify(execFile);

/** /company/ in English and /ja/company/ in Japanese. */
const demoPath = (name, lang) => `${lang === "en" ? "" : `/${lang}`}/${name}/`;

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all(
  Object.keys(TEMPLATES).map(async (name) => {
    // Both languages build in the same folder, so they take turns.
    for (const lang of LANGUAGES) await buildDemo(name, lang);
  })
);

// Search engines should not list fictional businesses. Astro puts a hash in the
// names of the files in _astro, so browsers can keep them.
const demoPaths = LANGUAGES.flatMap((lang) =>
  Object.keys(TEMPLATES).map((name) => demoPath(name, lang))
);
await writeFile(
  path.join(output, "_headers"),
  [
    "/*\n  X-Robots-Tag: noindex\n",
    ...demoPaths.map(
      (demo) =>
        `${demo}_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n`
    ),
  ].join("")
);
await writeFile(
  path.join(output, "_redirects"),
  "/ https://www.notcms.com/templates 302\n/ja/ https://www.notcms.com/ja/templates 302\n"
);

const files = await readdir(output, { recursive: true });
const pages = files.filter((file) => file.endsWith(".html"));
const broken = (await Promise.all(pages.map(findBrokenLinks))).flat();
if (broken.length > 0) {
  throw new Error(`Broken links:\n${broken.join("\n")}`);
}
console.log(`Built ${pages.length} pages in ${output}`);

async function buildDemo(name, lang) {
  const template = path.join(root, "examples", TEMPLATES[name]);
  try {
    await run(process.execPath, ["demo/run.mjs", "build"], {
      cwd: template,
      env: {
        ...process.env,
        DEMO_LANG: lang,
        SITE_URL: origin + demoPath(name, lang),
      },
    });
  } catch (error) {
    throw new Error(
      `${TEMPLATES[name]} (${lang}) did not build:\n${error.stdout}${error.stderr}`
    );
  }
  const target = path.join(output, demoPath(name, lang));
  await cp(path.join(template, "dist"), target, { recursive: true });
  await rm(path.join(template, "dist"), { recursive: true });

  const banner = renderBanner(name, lang);
  for (const file of await readdir(target, { recursive: true })) {
    if (!file.endsWith(".html")) continue;
    const page = path.join(target, file);
    const html = await readFile(page, "utf8");
    const body = /<body[^>]*>/.exec(html)?.[0];
    if (!body) throw new Error(`${page} has no <body>`);
    await writeFile(page, html.replace(body, body + banner));
  }
}

function renderBanner(name, lang) {
  const { note, source, other } = LABELS[lang];
  const otherLang = LANGUAGES.find((language) => language !== lang);
  const link = 'style="color:inherit;white-space:nowrap"';
  return `<div style="display:flex;flex-wrap:wrap;gap:0 1.25rem;padding:.5rem clamp(1.25rem,4vw,3rem);background:#111;color:#fff;font:400 13px/1.7 system-ui,sans-serif"><span style="flex:1 1 20rem">${note}</span><a ${link} href="${REPOSITORY}/${TEMPLATES[name]}">${source}</a><a ${link} href="${demoPath(name, otherLang)}" hreflang="${otherLang}" lang="${otherLang}">${other}</a></div>`;
}

/** Internal links and images that point at nothing in the output. */
async function findBrokenLinks(page) {
  const html = await readFile(path.join(output, page), "utf8");
  // Links in samples of code are text, so they have no unescaped quotes.
  const urls = [...html.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)].flatMap(
    ([, value]) => value.split(/,\s+/).map((item) => item.split(" ")[0])
  );
  return [...new Set(urls)]
    .filter((url) => url.startsWith("/") && !url.startsWith("//"))
    .filter((url) => {
      const { pathname } = new URL(url, origin);
      const file = path.join(output, decodeURIComponent(pathname));
      return !existsSync(
        pathname.endsWith("/") ? path.join(file, "index.html") : file
      );
    })
    .map((url) => `${page}: ${url}`);
}
