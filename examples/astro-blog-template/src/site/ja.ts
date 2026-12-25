import type { Site } from "./types";

export const ja: Site = {
  lang: "ja",
  locale: "ja-JP",
  timeZone: "Asia/Tokyo",
  name: "よりみち地図",
  description:
    "急がない人のための散歩の記録。歩いた道を、一本ずつ地図に残します。",
  fonts:
    "https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700;900&display=swap",
  labels: {
    allPosts: "すべての記事",
    feed: "RSS",
    latest: "最新の記事",
    earlier: "これまでの記事",
    readPost: "記事を読む",
    contents: "この記事の道順",
    newer: "次の記事",
    older: "前の記事",
    noPosts:
      "記事はまだありません。Notion のページで「published」にチェックを入れてください。",
    notFound: "この道は行き止まりです",
    notFoundText: "ページが移動したか、はじめからなかったようです。",
    backHome: "記事一覧へ戻る",
    skipToContent: "本文へ移動",
    minutes: (count) => `${count}分で読めます`,
    by: (author) => `文・${author}`,
  },
};
