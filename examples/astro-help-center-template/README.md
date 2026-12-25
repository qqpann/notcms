# Astro Help Center Template

A help center written in Notion: topics, a search that works without a server, and
links to your support team.

It is a static [Astro](https://astro.build) site. NotCMS is read while the site
builds, so visitors get plain HTML, and images uploaded to Notion are resized and
copied into the site. It needs Node.js 22.23.4 or later.

## Try it without an account

```bash
npm create astro@latest -- --template qqpann/notcms/examples/astro-help-center-template
cd your-project
npm run demo
```

`npm run demo` shows the sample pages in `demo/content`. Use
`DEMO_LANG=ja npm run demo` for the Japanese ones. The people and businesses
in the samples are fictional.

## Use your own Notion pages

### 1. Prepare the database

NotCMS names each database and property after its name in Notion, so create
it with these names and types:

| Database | Property | Notion type | What it does |
| --- | --- | --- | --- |
| `articles` | `title` | Title | Title of the article |
| | `slug` | Text | Address: `/articles/<slug>/`. Without it, the page ID is used |
| | `description` | Text | Summary for lists and search engines |
| | `category` | Select | Topic. Every published article needs one |
| | `keywords` | Text | Other words people search for. Not shown |
| | `order` | Number | Position. A topic takes the place of its first article |
| | `featured` | Checkbox | Lists the article on the home page |
| | `published` | Checkbox | Only checked articles are shown |
| | `updated_at` | Last edited time | Shown at the end of the article |

The content of each page is the article. Toggles, callouts, tables, and code
blocks keep their look.

The search downloads the text of the articles when a visitor starts to type. That
is small for a few hundred articles. For more, use a search service.

In the [NotCMS dashboard](https://dash.notcms.com), connect Notion, register
the database, and wait for the first sync to finish.

### 2. Connect the project

```bash
npx notcms login
npx notcms pull
npm run dev
```

`login` saves your credentials to `.env.local`, and `pull` writes your database
IDs to `src/notcms/schema.ts`. If you use other names in Notion, `npm run
typecheck` lists the places to update.

### 3. Make it yours

- `src/site/en.ts` and `src/site/ja.ts`: the site's name, contact details, and labels.
  Choose the language in `src/site/index.ts`.
- `src/styles/global.css`: colors, fonts, and widths.
- `public/favicon.svg`: the icon in the browser tab.

Fonts come from Google Fonts. Set `fonts: null` in `src/site` to use the
visitor's system fonts instead.

Delete `demo/` and the two `demo` scripts in `package.json` when you no longer
need the samples.

### 4. Deploy

Any static host works. Use `npm run build` as the build command, `dist` as the
output directory, and set these variables:

| Variable | Value |
| --- | --- |
| `NOTCMS_SECRET_KEY` | The secret in `.env.local` |
| `NOTCMS_WORKSPACE_ID` | The workspace ID in `.env.local` |
| `SITE_URL` | Your public URL, such as `https://example.com`. A path is allowed |

For Cloudflare Workers, `wrangler.jsonc` is ready: change its `name` and use
`npx wrangler deploy` as the deploy command.

The site shows an edit after NotCMS syncs it and the site is built again. Create
a deploy hook at your host and call it when you want to publish, or on a
schedule.
