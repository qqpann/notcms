import type { Site } from "./types";

export const en: Site = {
  lang: "en",
  locale: "en-US",
  timeZone: "UTC",
  name: "Mogiri",
  title: "How can we help?",
  description:
    "Guides to selling tickets, running the door, and getting paid with Mogiri.",
  contact: {
    label: "Email support",
    href: "mailto:help@example.com",
    note: "We reply within one working day. On show days, we answer until 22:00.",
  },
  fonts:
    "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400..800&display=swap",
  labels: {
    home: "Help center",
    search: "Search the help center",
    searchPlaceholder: "Refund, QR code, payout…",
    results: (count) => (count === 1 ? "1 article" : `${count} articles`),
    noResults: "No articles match. Try a shorter word, or email us.",
    featured: "Asked most often",
    categories: "Browse by topic",
    articles: "articles",
    contents: "On this page",
    updated: (date) => `Updated ${date}`,
    previous: "Previous",
    next: "Next",
    stillStuck: "Still stuck?",
    noArticles:
      "There are no articles yet. Check “published” on a page in Notion.",
    notFound: "We could not find that article",
    notFoundText: "It may have a new address. Try searching for it.",
    skipToContent: "Skip to content",
  },
};
