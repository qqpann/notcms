import type { Site } from "./types";

export const en: Site = {
  lang: "en",
  locale: "en-US",
  timeZone: "UTC",
  name: "The Long Way Round",
  description:
    "Walks for people with nowhere to be. One route at a time, mapped on foot.",
  fonts:
    "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:ital,wght@0,400..900;1,400..900&display=swap",
  labels: {
    allPosts: "All posts",
    feed: "RSS",
    latest: "Latest",
    earlier: "Earlier posts",
    readPost: "Read the post",
    contents: "On this route",
    newer: "Newer",
    older: "Older",
    noPosts: "There are no posts yet. Check “published” on a page in Notion.",
    notFound: "This path ends here",
    notFoundText: "The page has moved or never existed.",
    backHome: "Back to all posts",
    skipToContent: "Skip to content",
    minutes: (count) => `${count} min read`,
    by: (author) => `By ${author}`,
  },
};
