---
title: How this blog is written in Notion
description: Headings, images, tables, and toggles. This post shows how each Notion block looks on the site.
category: Notes
tags: [about]
author: The editors
published: true
published_at: 2026-10-30
---

Every post here is a page in one Notion database. Check `published`, set `published_at`, and the post appears when that date arrives.

## Text styles

**Bold**, *italic*, ~~strikethrough~~, <u>underline</u>, `code`, and [links](https://www.notcms.com) carry over as they are.

## Callouts and quotes

> 💡 A callout keeps the emoji you chose in Notion.

> A quote looks like this.

## Toggles

<details>
<summary>You can write inside a toggle, too</summary>
Lists and images work here as well.

- One
- Two
</details>

## Tables and code

| Property | What it does |
| --- | --- |
| `slug` | The post's URL. Leave it empty to use the page ID |
| `category` | The groups in the menu |
| `cover` | The image on the list and at the top of the post |

```ts
const [posts] = await nc.query.blog.list({
  where: { published: true },
});
```

## Images

![Image captions appear here](/demo/hill.webp)
