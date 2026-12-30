<div align="center">
  <a href="https://www.notcms.com">
    <picture>
      <img alt="NotCMS logo" src="https://docs.notcms.com/assets/notcms-icon.png" height="128">
    </picture>
  </a>
  <h1>NotCMS</h1>

  <a href="https://www.notcms.com">
    Website
  </a> · 
  <a href="https://dash.notcms.com">
    Dashboard
  </a> · 
  <a href="https://www.notcms.com/templates">
    Templates
  </a> · 
  <a href="https://www.notcms.com/blog">
    Blog
  </a>

Use Notion as a headless CMS. Write in Notion, and fetch typed content from Next.js, Astro, Nuxt, or any server-side JavaScript.

[![npm package][npm-img]][npm-url]
[![Downloads][downloads-img]][downloads-url]
[![Issues][issues-img]][issues-url]

</div>

```ts
import { nc } from "./notcms/schema";

const [posts, error] = await nc.query.blog.list({
  where: { published: true },
});
```

## Why NotCMS

- **Typed queries**: the CLI generates TypeScript types from your Notion properties, so database and property names autocomplete.
- **Images that keep working**: Notion's file URLs expire after an hour. NotCMS copies images during sync and serves them from a CDN.
- **Builds that do not wait on Notion**: your site reads a synced copy from the NotCMS API, not the rate-limited Notion API.
- **Markdown content**: page bodies come back as Markdown, ready for the renderer you already use.
- **No new editor**: writers keep using Notion.

The free plan covers up to 10 databases. See [pricing](https://www.notcms.com/pricing).

## Getting Started

### Install

```bash
npm install notcms
```

### CLI Usage

Initialize NotCMS from config through the first schema pull:

```bash
npx notcms init
```

When credentials are missing, `init` opens browser login, saves them to
`.env.local`, ensures `notcms` is a direct and installed project dependency,
pulls the schema, and prints a runnable first query example. Existing dependency
specs are preserved by running the package manager's plain install command.
Use the standalone commands when you need to log in or refresh the schema later:

```bash
npx notcms login
npx notcms pull
npx notcms pull --check # Check without writing, for CI/CD
```

Login is optional. Every command reads `NOTCMS_SECRET_KEY` and
`NOTCMS_WORKSPACE_ID`; when both are set in the environment or an env file, no
browser opens. Use that in CI, containers, and remote or agent sessions.

Using an AI coding agent such as Claude Code, Codex, or Cursor? Add the
[NotCMS skill](https://docs.notcms.com/en/cli-commands/skills) to your project:

```bash
npx notcms skills
```

> **Migration from notcms-kit**: The CLI is now included in the `notcms` package.
> Use `npx notcms` instead of `npx notcms-kit`.

### Upgrade from the legacy CLI or SDK

The SDK and CLI now ship together in `notcms`. Update old dependency specs
explicitly: `init` preserves an existing SDK version rather than upgrading it.

```bash
npm uninstall notcms-kit # Only if it is a project dependency
npm install notcms@latest
npx notcms pull
npx notcms pull --check
```

Keep `notcms.config.json` and your server-side credentials. Replace old
`notcms-kit init` / `notcms-kit pull` scripts with `notcms init` / `notcms pull`.
Regenerate the schema and typecheck your application before deploying an upgrade;
this is especially necessary for prerelease SDKs such as `0.0.12-development`.
See the [migration checklist](https://docs.notcms.com/en/cli-commands/migration) for package-manager equivalents,
CI usage, and compatibility checks.

See the [tested blog and release-note recipes](https://github.com/qqpann/notcms/tree/main/examples/content-recipes) for publication, language, URLs, and failure handling.

### SDK Usage

```ts
import { nc } from "./notcms/schema";

const [pages, error] = await nc.query.blog.list();
if (error) throw error;
const [page] = await nc.query.blog.get(pages[0].id);

// Include each page's Markdown content in the list response
const [posts] = await nc.query.blog.list({ include: ["content"] });

// Filter and sort, or find the first match (null when none)
const [published] = await nc.query.blog.list({
  where: { published: true },
  sort: { title: "asc" },
});
const [post] = await nc.query.blog.getFirst({ where: { title: "Hello" } });
```

Every query resolves to `[data, error, response]` instead of throwing.

### Documentation

- [Quickstart](https://docs.notcms.com/en/quickstart)
- [List](https://docs.notcms.com/en/usage/list) and [Get](https://docs.notcms.com/en/usage/get)
- [Schema and types](https://docs.notcms.com/en/usage/schema-and-types)
- [Errors and rate limits](https://docs.notcms.com/en/usage/errors-and-rate-limits)
- CLI: [init](https://docs.notcms.com/en/cli-commands/init), [login](https://docs.notcms.com/en/cli-commands/login), [pull](https://docs.notcms.com/en/cli-commands/pull)

<!-- -->

[build-img]: https://github.com/qqpann/notcms/actions/workflows/main.yml/badge.svg
[build-url]: https://github.com/qqpann/notcms/actions/workflows/main.yml
[downloads-img]: https://img.shields.io/npm/dt/notcms
[downloads-url]: https://www.npmtrends.com/notcms
[npm-img]: https://img.shields.io/npm/v/notcms
[npm-url]: https://www.npmjs.com/package/notcms
[issues-img]: https://img.shields.io/github/issues/qqpann/notcms
[issues-url]: https://github.com/qqpann/notcms/issues
[codecov-img]: https://codecov.io/gh/qqpann/notcms/branch/main/graph/badge.svg
[codecov-url]: https://codecov.io/gh/qqpann/notcms
[semantic-release-img]: https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg
[semantic-release-url]: https://github.com/semantic-release/semantic-release
[commitizen-img]: https://img.shields.io/badge/commitizen-friendly-brightgreen.svg
[commitizen-url]: http://commitizen.github.io/cz-cli/
