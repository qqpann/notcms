import type { Site } from "./types";

export const ja: Site = {
  lang: "ja",
  locale: "ja-JP",
  timeZone: "Asia/Tokyo",
  name: "もぎり",
  title: "何をお手伝いしましょうか",
  description:
    "チケットの販売、当日の受付、売上の入金まで。「もぎり」の使い方をまとめています。",
  contact: {
    label: "メールで問い合わせる",
    href: "mailto:help@example.com",
    note: "1営業日以内にお返事します。公演のある日は22時まで対応します。",
  },
  fonts:
    "https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap",
  labels: {
    home: "ヘルプセンター",
    search: "ヘルプを検索",
    searchPlaceholder: "払い戻し、QRコード、入金日…",
    results: (count) => `${count}件の記事`,
    noResults:
      "見つかりませんでした。短い言葉で試すか、メールでお問い合わせください。",
    featured: "よく読まれている記事",
    categories: "テーマから探す",
    articles: "記事",
    contents: "このページの内容",
    updated: (date) => `${date} 更新`,
    previous: "前の記事",
    next: "次の記事",
    stillStuck: "解決しませんでしたか",
    noArticles:
      "記事はまだありません。Notion のページで「published」にチェックを入れてください。",
    notFound: "記事が見つかりません",
    notFoundText: "URL が変わった可能性があります。検索してみてください。",
    skipToContent: "本文へ移動",
  },
};
