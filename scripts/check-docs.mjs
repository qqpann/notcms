import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));
const coreGuides = [
  "introduction",
  "quickstart",
  "usage/initializing-client",
  "usage/list",
  "usage/get",
  "examples/nextjs",
  "examples/astro",
];

async function filesUnder(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await filesUnder(path.join(directory, entry.name), name)));
    } else {
      files.push(name);
    }
  }
  return files;
}

export function extractSnippets(source, file) {
  return [
    ...source.matchAll(
      /\{\/\* docs-check \*\/\}\s*```(?:ts|typescript)\s*\n([\s\S]*?)\n```/g
    ),
  ].map((match) => ({
    file,
    line: source.slice(0, match.index).split("\n").length + 2,
    code: match[1],
  }));
}

// Mintlify ignores mint.json keys in docs.json without reporting an error, so
// the setting silently disappears from the published site.
const legacyConfigKeys = {
  topbarLinks: "navbar.links",
  topbarCtaButton: "navbar.primary",
  modeToggle: "appearance",
  footerSocials: "footer.socials",
  anchors: "navigation.global.anchors",
  tabs: "navigation.tabs",
  analytics: "integrations",
  feedback: "the Mintlify dashboard",
  i18n: "navigation.languages",
};

export function checkConfigKeys(config) {
  const errors = [];
  for (const [key, replacement] of Object.entries(legacyConfigKeys)) {
    if (Object.hasOwn(config, key)) {
      errors.push(
        `docs.json: ${key} is a mint.json key that Mintlify ignores; use ${replacement}`
      );
    }
  }
  // docs.json metadata only configures page timestamps; meta tags belong in seo.
  const metatags = Object.keys(config.metadata ?? {}).filter(
    (key) => key !== "timestamp"
  );
  if (metatags.length) {
    errors.push(
      `docs.json: move ${metatags.join(", ")} from metadata to seo.metatags`
    );
  }
  return errors;
}

// Registries and other package viewers show the README from the published
// package, away from the repository. Relative links there resolve to a guessed
// location or not at all, so a published README needs absolute URLs.
export const publishedReadmes = ["packages/notcms/README.md"];

export function findRelativeLinks(source) {
  const prose = source.replace(/```[^\n]*\n[\s\S]*?```/g, "");
  return [
    ...prose.matchAll(/\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g),
    ...prose.matchAll(/(?:href|src)=["']([^"']+)["']/g),
    ...prose.matchAll(/^\s*\[(?!\^)[^\]]+\]:\s*(\S+)/gm),
  ]
    .map(([, url]) => url)
    .filter((url) => !/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(url));
}

export async function auditPublishedReadmes(root = repository) {
  const errors = [];
  for (const file of publishedReadmes) {
    const source = await readFile(path.join(root, file), "utf8");
    for (const url of findRelativeLinks(source)) {
      errors.push(
        `${file}: use an absolute URL for ${url}; registries show this README outside the repository`
      );
    }
  }
  return errors;
}

export async function auditDocs(directory) {
  const files = new Set(await filesUnder(directory));
  const pages = [...files].filter((file) => file.endsWith(".mdx"));
  const errors = [];
  const snippets = [];
  const config = JSON.parse(
    await readFile(path.join(directory, "docs.json"), "utf8")
  );
  errors.push(...checkConfigKeys(config));
  const languages = config.navigation.languages;
  // Mintlify serves every Markdown file under docs/ as a page, even when the
  // navigation omits it. Maintainer notes placed here become public pages.
  const languageDirectories = languages.map(({ language }) => `${language}/`);
  for (const file of files) {
    if (
      /\.mdx?$/.test(file) &&
      !languageDirectories.some((prefix) => file.startsWith(prefix))
    ) {
      errors.push(
        `${file}: Mintlify publishes Markdown outside the language directories; move maintainer notes to maintainers/`
      );
    }
  }
  function checkLink(url, from) {
    const resolved = new URL(
      url,
      `https://docs.notcms.com/${from.replace(/\.mdx$/, "")}`
    );
    if (resolved.hostname === "notcms.com") {
      errors.push(`${from}: use https://www.notcms.com instead of ${url}`);
      return;
    }
    if (resolved.origin !== "https://docs.notcms.com" || url.startsWith("#"))
      return;
    const target = decodeURIComponent(resolved.pathname).replace(
      /^\/+|\/+$/g,
      ""
    );
    if (
      ![target, `${target}.mdx`, `${target}/index.mdx`].some((candidate) =>
        files.has(candidate)
      )
    ) {
      errors.push(`${from}: missing link target ${url}`);
    }
  }
  function checkConfigLinks(value, location = "docs.json") {
    if (typeof value === "string") {
      if (/^https?:\/\//.test(value) || value.startsWith("/")) {
        checkLink(value, location);
      }
    } else if (Array.isArray(value)) {
      for (const [index, item] of value.entries()) {
        checkConfigLinks(item, `${location}[${index}]`);
      }
    } else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        checkConfigLinks(item, `${location}.${key}`);
      }
    }
  }
  checkConfigLinks(config);
  for (const language of languages) {
    // Navigation groups may be nested; only page strings represent local routes.
    function checkNavigation(value) {
      if (typeof value === "string") checkLink(`/${value}`, "docs.json");
      else if (Array.isArray(value)) value.forEach(checkNavigation);
      else if (value && typeof value === "object") {
        if (value.pages) checkNavigation(value.pages);
        if (value.groups) checkNavigation(value.groups);
      }
    }
    checkNavigation(language.groups);
    for (const guide of coreGuides) {
      const name = `${language.language}/${guide}.mdx`;
      if (!files.has(name)) errors.push(`Missing core guide: ${name}`);
    }
  }
  for (const file of pages) {
    const source = await readFile(path.join(directory, file), "utf8");
    const checked = extractSnippets(source, file);
    snippets.push(...checked);
    const guide = file
      .split("/")
      .slice(1)
      .join("/")
      .replace(/\.mdx$/, "");
    if (coreGuides.includes(guide) && checked.length === 0) {
      errors.push(
        `${file}: mark at least one primary TypeScript example with {/* docs-check */}`
      );
    }
    const prose = source.replace(/```[^\n]*\n[\s\S]*?```/g, "");
    const links = [
      ...prose.matchAll(/\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g),
      ...prose.matchAll(/(?:href|src)=["']([^"']+)["']/g),
    ];
    for (const [, url] of links) checkLink(url, file);
    const suffix = file.split("/").slice(1).join("/");
    // English pages may stand alone; translations must retain an English source.
    if (!file.startsWith("en/") && !files.has(`en/${suffix}`)) {
      errors.push(`${file}: missing en counterpart`);
    }
  }
  return { errors, snippets, pageCount: pages.length };
}

export async function typecheckSnippets(snippets, root = repository) {
  const sdkRequire = createRequire(
    path.join(root, "packages/notcms/package.json")
  );
  const ts = sdkRequire("typescript");
  const temporary = await mkdtemp(path.join(tmpdir(), "notcms-docs-"));
  try {
    await mkdir(path.join(temporary, "notcms"));
    await writeFile(
      path.join(temporary, "notcms/schema.ts"),
      await readFile(path.join(root, "scripts/docs-schema.ts"), "utf8")
    );
    // Next.js is not a dependency here, so declare only what the guides import.
    const nextTypes = path.join(temporary, "next.d.ts");
    await writeFile(
      nextTypes,
      'declare module "next/cache" { export function cacheLife(profile: string): void; }\n'
    );
    // Guides import the client from src/ as "./notcms/schema" and from a folder
    // in src/ as "../notcms/schema", so give the second kind its own folder.
    await mkdir(path.join(temporary, "lib"));
    const sources = new Map();
    for (const [index, snippet] of snippets.entries()) {
      const folder = snippet.code.includes('"../notcms/schema"') ? "lib" : "";
      const filename = path.join(temporary, folder, `example-${index}.ts`);
      // Each published example is an independent module, never executed.
      await writeFile(filename, `${snippet.code}\nexport {};\n`);
      sources.set(filename, snippet);
    }
    const program = ts.createProgram([nextTypes, ...sources.keys()], {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: ["node"],
      typeRoots: [
        path.dirname(
          path.dirname(sdkRequire.resolve("@types/node/package.json"))
        ),
      ],
      paths: {
        notcms: [path.join(root, "packages/notcms/src/index.ts")],
        "@/*": [path.join(temporary, "*")],
      },
    });
    return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
      const source = sources.get(diagnostic.file?.fileName);
      const line =
        diagnostic.file && diagnostic.start !== undefined
          ? diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line
          : 0;
      const location = source
        ? `${source.file}:${source.line + line}`
        : (diagnostic.file?.fileName ?? "TypeScript");
      return `${location}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    const result = await auditDocs(path.join(repository, "docs"));
    const errors = [
      ...result.errors,
      ...(await auditPublishedReadmes()),
      ...(await typecheckSnippets(result.snippets)),
    ];
    if (errors.length) {
      console.error(errors.join("\n"));
      process.exitCode = 1;
    } else {
      console.log(
        `Checked links and English sources for translations across ${result.pageCount} pages; typechecked ${result.snippets.length} published examples.`
      );
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
