<div align="center">
  <a href="https://www.notcms.com">
    <picture>
      <img alt="NotCMS ロゴ" src="./docs/assets/notcms-icon.png" height="128">
    </picture>
  </a>
  <h1>NotCMS</h1>

  <a href="https://docs.notcms.com/ja/introduction">ドキュメント</a> ·

  <a href="https://www.notcms.com">
    ウェブサイト
  </a> ·
  <a href="https://dash.notcms.com">
    ダッシュボード
  </a> ·
  <a href="https://www.notcms.com/templates">
    テンプレート
  </a> ·
  <a href="https://www.notcms.com/blog">
    ブログ
  </a>

NotCMS は、Notion を使った CMS の構築を簡単にします。Notion データベースをコンテンツの保存先として扱うための、型安全な TypeScript SDK を提供します。

[![npm package][npm-img]][npm-url]
[![Downloads][downloads-img]][downloads-url]
[![Issues][issues-img]][issues-url]
[![Ask DeepWiki](https://img.shields.io/badge/deepwiki-qqpann%2Fnotcms-blue)](https://deepwiki.com/qqpann/notcms)

</div>

[English](README.md) | [日本語](README.ja.md)

## 主な機能

- 🛡️ **型安全**: TypeScript による、クエリとレスポンスの型付け
- 🎯 **シンプルな API**: コンテンツを取得するための分かりやすい API
- 📝 **Notion をバックエンドに**: Notion の使いやすいエディターでコンテンツを作成
- 🔄 **フレームワークに依存しない**: サーバー側またはビルド時にコンテンツを取得する JavaScript フレームワーク（Next.js、Astro、Nuxt など）で利用可能
- 🛠️ **CLI ツール**: プロジェクトのセットアップ、ブラウザーログイン、スキーマ管理に使う NotCMS CLI を同梱

## はじめに

### インストール

```bash
npm install notcms
```

CLI は `notcms` に含まれるため、別の CLI パッケージは不要です。非推奨の `npx notcms-kit <command>` は `npx notcms <command>` に置き換えてください。

### 使い方

#### 1. プロジェクトの初期化

npx で CLI を直接実行します。

```bash
npx notcms init
```

`notcms.config.json` が作成されます。認証情報がない場合はブラウザーでログイン画面が開き、`NOTCMS_SECRET_KEY` と `NOTCMS_WORKSPACE_ID` が `.env.local` に保存されます。
ログインは必須ではありません。2つの変数が環境変数か env ファイルに設定済みなら、ブラウザーは開きません。CI、コンテナ、リモート環境やエージェントのセッション、追加の Git ワークツリーではこの方法を使います（シークレットはダッシュボードの **ワークスペースのシークレット** で作成します）。

`notcms` がプロジェクトの直接依存として登録され、利用可能な状態になっていることも確認します。検出したパッケージマネージャーのインストールまたは追加コマンドを提示し、既存の依存バージョン指定は置き換えません。その後、スキーマを取得し、実行できる最初のクエリ例を表示します。

Claude Code、Codex、Cursor などの AI コーディングエージェントを使う場合は、`npx notcms skills` で [NotCMS のスキル](https://docs.notcms.com/ja/cli-commands/skills)をプロジェクトに追加できます。

#### 2. スキーマの更新

Notion データベースのスキーマが変わったら、pull コマンドを実行します。

```bash
npx notcms pull
```

NotCMS からデータベースのスキーマを取得し、設定した TypeScript ファイルを再生成します。

[PR と定期実行のスキーマチェック](https://docs.notcms.com/ja/cli-commands/schema-ci)で、生成した型を Notion のスキーマと同期した状態に保てます。

生成されるスキーマの例は次のとおりです。

```ts
// src/notcms/schema.ts
import { Client } from "notcms";
import type { Schema } from "notcms";

export const schema = {
  blog: {
    id: "your_notion_database_id",
    properties: {
      title: "title",
      description: "rich_text",
      published: "checkbox",
      thumbnails: "files",
      // プロパティを更新したら notcms pull を再実行してください
    },
  },
} as const satisfies Schema;

export const nc = new Client({ schema });
```

#### 3. コンテンツの取得

```ts
import { nc } from "./notcms/schema";

// ブログ記事の一覧を取得
const [pages] = await nc.query.blog.list();

// Markdown 本文を含めて一覧を1回で取得
const [posts] = await nc.query.blog.list({ include: ["content"] });

// スキーマのプロパティで絞り込み・並べ替え
const [published] = await nc.query.blog.list({
  where: { published: true },
  sort: { title: "asc" },
});

// 特定のブログ記事を取得
const [page] = await nc.query.blog.get("page_id");

// 条件に合う最初のページを取得（なければ null）
const [post] = await nc.query.blog.getFirst({ where: { title: "Hello" } });

// エラーへの対応
const [data, error] = await nc.query.blog.list();
if (error) {
  console.error("Failed to fetch blog posts:", error);
}
```

### ドキュメント

| 内容 | ガイド |
| --- | --- |
| プロジェクトの準備 | [クイックスタート](https://docs.notcms.com/ja/quickstart)、[クライアントの初期化](https://docs.notcms.com/ja/usage/initializing-client) |
| コンテンツの取得 | [一覧取得](https://docs.notcms.com/ja/usage/list)（絞り込み、並べ替え、本文、リレーション）、[1件の取得](https://docs.notcms.com/ja/usage/get) |
| 型 | [スキーマと型](https://docs.notcms.com/ja/usage/schema-and-types)：Notion のプロパティと TypeScript の型の対応 |
| エラー | [エラーとレート制限](https://docs.notcms.com/ja/usage/errors-and-rate-limits) |
| CLI | [init](https://docs.notcms.com/ja/cli-commands/init)、[login](https://docs.notcms.com/ja/cli-commands/login)、[pull](https://docs.notcms.com/ja/cli-commands/pull)、[CI でのスキーマ確認](https://docs.notcms.com/ja/cli-commands/schema-ci) |

### 従来の CLI・SDK からのアップグレード

SDK と CLI は `notcms` にまとめて提供されています。古い依存バージョンの指定は明示的に更新してください。`init` は既存 SDK のバージョン指定を保持し、自動でアップグレードしません。

```bash
npm uninstall notcms-kit # プロジェクトの依存関係に含まれる場合のみ
npm install notcms@latest
npx notcms pull
npx notcms pull --check
```

`notcms.config.json` とサーバー側の認証情報は保持してください。古い `notcms-kit init` / `notcms-kit pull` のスクリプトは `notcms init` / `notcms pull` に置き換えます。

アップグレードをデプロイする前に、スキーマを再生成し、アプリケーションの型検査を実行してください。`0.0.12-development` などのプレリリース版 SDK から更新する場合は特に必要です。パッケージマネージャーごとのコマンド、CI での利用方法、互換性の確認については、[移行チェックリスト](docs/ja/cli-commands/migration.mdx)を参照してください。

## サンプルとテンプレート

次のサンプルを参考に、すぐに使い始められます。

- 📚 [Next.js シンプルブログのテンプレート](https://github.com/qqpann/notcms/tree/main/examples/nextjs-simple-blog-template)
- 🚀 [Astro でブログを作る](https://docs.notcms.com/ja/examples/astro)
- 🧩 ブログやリリースノート向けの[公開状態・言語・安定した URL の実装例](examples/content-recipes/README.md)
- 🎨 [ウェブサイトで公開しているその他のテンプレート](https://www.notcms.com/templates)

実行可能なサンプルのソースは [`examples/`](examples/) にあります。

## トラブルシューティング

### 認証エラー

「secretKey is required」や「workspaceId is required」というエラーが表示されたら、次の点を確認してください。

1. 環境変数が正しく設定されていること
2. 変数名が正しいこと（`NOTCMS_SECRET_KEY` と `NOTCMS_WORKSPACE_ID`）
3. 環境変数が正しく読み込まれていること

### スキーマエラー

スキーマに関するエラーが発生したら、次の点を確認してください。

1. Notion データベースの ID が正しいこと
2. プロパティの型が Notion データベースの設定と一致していること
3. `npx notcms pull` を実行してスキーマを再生成すること

## コントリビューション

貢献を歓迎します。詳しくは[コントリビューションガイド](CONTRIBUTING.md)を参照してください。

**補足**: このプロジェクトはバージョン管理に [Changesets](https://github.com/changesets/changesets) を使用しています。リリース対象の変更を行う場合は、`pnpm changeset` を実行し、変更内容を説明する changeset を作成してください。

## ライセンス

このプロジェクトは、複数のパッケージを含むモノレポです。

- `packages/notcms`: [MIT ライセンス](packages/notcms/LICENSE)
- `packages/notcms-kit`（非推奨）: [MIT ライセンス](packages/notcms-kit/LICENSE)
- `examples/nextjs-simple-blog-template`: [MIT ライセンス](examples/nextjs-simple-blog-template/LICENSE)

詳細は各ディレクトリのライセンスを参照してください。

<!-- -->

[downloads-img]: https://img.shields.io/npm/dt/notcms
[downloads-url]: https://www.npmtrends.com/notcms
[npm-img]: https://img.shields.io/npm/v/notcms
[npm-url]: https://www.npmjs.com/package/notcms
[issues-img]: https://img.shields.io/github/issues/qqpann/notcms
[issues-url]: https://github.com/qqpann/notcms/issues
