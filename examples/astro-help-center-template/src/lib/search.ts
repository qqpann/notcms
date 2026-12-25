export type SearchEntry = {
  title: string;
  url: string;
  category: string;
  description: string;
  keywords: string;
  text: string;
};

/** Treats full-width letters, case, and hiragana or katakana as the same. */
export function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (character) =>
      String.fromCharCode(character.charCodeAt(0) - 0x60)
    );
}

/** Entries that contain every word of the query, best match first. */
export function search(
  entries: SearchEntry[],
  query: string,
  limit = 8
): SearchEntry[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  return entries
    .map((entry) => {
      const fields: [string, number][] = [
        [normalize(entry.title), 8],
        [normalize(entry.keywords), 5],
        [normalize(`${entry.description} ${entry.category}`), 3],
        [normalize(entry.text), 1],
      ];
      const scores = words.map((word) =>
        fields.reduce(
          (score, [text, weight]) => score + (text.includes(word) ? weight : 0),
          0
        )
      );
      return {
        entry,
        score: scores.includes(0) ? 0 : scores.reduce((a, b) => a + b, 0),
      };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ entry }) => entry);
}
