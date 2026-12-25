export type Site = {
  /** Language of the site, for example "en" or "ja". */
  lang: string;
  /** Locale for dates, and the time zone that scheduled news follows. */
  locale: string;
  timeZone: string;
  name: string;
  /** A character or short text shown next to the name. */
  mark: string;
  description: string;
  phone: string;
  hours: string;
  email: string;
  address: string;
  /** Google Fonts stylesheet. Use null to keep the visitor's system fonts. */
  fonts: string | null;
  labels: {
    menu: string;
    services: string;
    allServices: string;
    news: string;
    allNews: string;
    noNews: string;
    contact: string;
    contactLead: string;
    phone: string;
    email: string;
    notFound: string;
    notFoundText: string;
    backHome: string;
    skipToContent: string;
  };
};
