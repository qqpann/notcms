export type Site = {
  /** Language of the site, for example "en" or "ja". */
  lang: string;
  /** Locale and time zone for the date an article was updated. */
  locale: string;
  timeZone: string;
  name: string;
  title: string;
  description: string;
  /** Where people go when no article helps. */
  contact: { label: string; href: string; note: string };
  /** Google Fonts stylesheet. Use null to keep the visitor's system fonts. */
  fonts: string | null;
  labels: {
    home: string;
    search: string;
    searchPlaceholder: string;
    results: (count: number) => string;
    noResults: string;
    featured: string;
    categories: string;
    articles: string;
    contents: string;
    updated: (date: string) => string;
    previous: string;
    next: string;
    stillStuck: string;
    noArticles: string;
    notFound: string;
    notFoundText: string;
    skipToContent: string;
  };
};
