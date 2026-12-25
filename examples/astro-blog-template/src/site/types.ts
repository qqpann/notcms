export type Site = {
  /** Language of the site, for example "en" or "ja". */
  lang: string;
  /** Locale for dates, and the time zone that scheduled posts follow. */
  locale: string;
  timeZone: string;
  name: string;
  description: string;
  /** Google Fonts stylesheet. Use null to keep the visitor's system fonts. */
  fonts: string | null;
  labels: {
    allPosts: string;
    feed: string;
    latest: string;
    earlier: string;
    readPost: string;
    contents: string;
    newer: string;
    older: string;
    noPosts: string;
    notFound: string;
    notFoundText: string;
    backHome: string;
    skipToContent: string;
    minutes: (count: number) => string;
    by: (author: string) => string;
  };
};
