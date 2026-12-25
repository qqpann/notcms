---
title: 販売ボタンを自分のサイトに置く
description: コードを1行貼ると、サイトから離れずにチケットを買ってもらえます。
category: チケットを売る
keywords: 埋め込み HTML ウェブサイト ブログ コード
order: 6
featured: false
published: true
updated_at: 2026-12-10T03:00:00.000Z
---

公演の「共有」のタブで、ボタンの文字と色を選んでコードをコピーします。自分のサイトの、ボタンを出したい場所に貼ってください。

```html
<script src="https://mogiri.example/button.js"
  data-event="yoruno-eigakai" data-label="チケットを買う" async></script>
```

残りの枚数が5枚以下になると、ボタンに「残りわずか」と出ます。売り切れると、[空き待ち](/articles/waiting-list/)の申し込みに変わります。

## ボタンが出ないとき

- サイトの作成サービスによっては、無料プランでコードを貼れないことがあります。その場合は販売ページへのリンクを置いてください。
- 公演が下書きのままだと表示されません。公開しているかをご確認ください。
