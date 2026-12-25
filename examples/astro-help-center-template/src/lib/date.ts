const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A Notion date range arrives as "start - end". The site uses the start. */
export function toStartDate(value: string | null): string | null {
  return value?.split(" - ")[0] ?? null;
}

/** Formats a Notion date. A date without a time is the same day everywhere. */
export function formatDate(
  value: string,
  { locale, timeZone }: { locale: string; timeZone: string }
): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
    timeZone: DATE_ONLY.test(value) ? "UTC" : timeZone,
  }).format(new Date(value));
}

/** Whether a Notion date has arrived, so future pages can be scheduled. */
export function hasArrived(
  value: string,
  timeZone: string,
  now: Date = new Date()
): boolean {
  if (!DATE_ONLY.test(value)) return Date.parse(value) <= now.getTime();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  return value <= today;
}
