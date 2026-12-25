# Astro Company Template

A website for a small business, written in Notion: a home page, services, news,
and any other page you add.

It is a static [Astro](https://astro.build) site. NotCMS is read while the site
builds, so visitors get plain HTML, and images uploaded to Notion are resized and
copied into the site. It needs Node.js 22.23.4 or later.

## Try it without an account

```bash
npm create astro@latest -- --template qqpann/notcms/examples/astro-company-template
cd your-project
npm run demo
```

`npm run demo` shows the sample pages in `demo/content`. Use
`DEMO_LANG=ja npm run demo` for the Japanese ones. The people and businesses
in the samples are fictional.

## Use your own Notion pages

### 1. Prepare the databases

NotCMS names each database and property after its name in Notion, so create
them with these names and types:

| Database | Property | Notion type | What it does |
| --- | --- | --- | --- |
| `pages` | `title` | Title | Title of the page |
| | `slug` | Text | Address: `/<slug>/`. `home` is the home page |
| | `description` | Text | Introduction, and summary for search engines |
| | `image` | Files & media | Image at the top |
| | `order` | Number | Position in the menu |
| | `show_in_menu` | Checkbox | Adds the page to the menu |
| | `published` | Checkbox | Only checked pages are shown |
| `services` | `title` | Title | Name of the service |
| | `slug` | Text | Address: `/services/<slug>/` |
| | `description` | Text | Shown in the list of services |
| | `image` | Files & media | Image in the list and on the page |
| | `order` | Number | Position in the list |
| | `published` | Checkbox | Only checked services are shown |
| `news` | `title` | Title | Headline |
| | `slug` | Text | Address: `/news/<slug>/` |
| | `category` | Select | Label next to the date |
| | `published` | Checkbox | Only checked news is shown |
| | `published_at` | Date | Order of the news. A later date waits for a build after it |

Create a page with the slug `home` first. Its title is the headline of the home
page. The slugs `services`, `news`, and `404` belong to the template.

In the [NotCMS dashboard](https://dash.notcms.com), connect Notion, register
the databases, and wait for the first sync to finish.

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

- `src/site/en.ts` and `src/site/ja.ts`: the site's name, phone number, address, and
  labels. Choose the language in `src/site/index.ts`.
- `src/styles/global.css`: colors, fonts, and widths.
- `public/favicon.svg`: the icon in the browser tab.

Fonts come from Google Fonts. Set `fonts: null` in `src/site` to use the
visitor's system fonts instead.

Delete `demo/`, `public/demo/`, and the two `demo` scripts in `package.json` when
you no longer need the samples.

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
