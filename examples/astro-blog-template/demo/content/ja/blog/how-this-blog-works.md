---
title: このブログの書き方（Notion でできること）
description: 見出し、画像、表、折りたたみ。Notion に書いたものが、このサイトでどう見えるかの一覧です。
category: 読みもの
tags: [お知らせ]
author: 編集部
published: true
published_at: 2026-10-30
---

このサイトの記事は、すべて Notion のデータベースに書いています。1ページが1記事です。`published` にチェックを入れ、`published_at` の日付になると公開されます。

## 文字の飾り

**太字**、*斜体*、~~取り消し線~~、<u>下線</u>、`コード`、[リンク](https://www.notcms.com/ja/)がそのまま使えます。

## コールアウトと引用

> 💡 コールアウトは、Notion で選んだ絵文字と一緒に表示します。

> 引用は、このように表示します。

## 折りたたみ

<details>
<summary>トグルの中にも書けます</summary>
箇条書きや画像も入れられます。

- 一つ目
- 二つ目
</details>

## 表とコード

| プロパティ | 使いみち |
| --- | --- |
| `slug` | 記事の URL。空なら自動で付きます |
| `category` | 上のメニューに並ぶ分類 |
| `cover` | 一覧と記事の先頭に出る画像 |

```ts
const [posts] = await nc.query.blog.list({
  where: { published: true },
});
```

## 画像

![画像のキャプションは、このように表示します](/demo/hill.webp)
