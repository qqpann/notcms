import type { APIRoute } from "astro";
import { getArticles } from "../lib/articles";
import type { SearchEntry } from "../lib/search";
import { withBase } from "../lib/url";

/** Downloaded when a visitor starts to search. */
export const GET: APIRoute = async () => {
  const articles = await getArticles();
  return Response.json(
    articles.map(
      (article): SearchEntry => ({
        title: article.title,
        url: withBase(article.path),
        category: article.category,
        description: article.description ?? "",
        keywords: article.keywords,
        text: article.text.slice(0, 4000),
      })
    )
  );
};
