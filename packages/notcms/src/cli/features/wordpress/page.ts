import type { ContentBlock } from "../notion-import/html.js";
import type { ImportFormat, ImportItem } from "../notion-import/importer.js";
import {
  dateValue,
  imagesValue,
  multiSelectValue,
  selectValue,
  textValue,
  titleValue,
} from "../notion-import/properties.js";

export type ImportPost = {
  wordpressId: number;
  wordpressUrl: string;
  title: string;
  slug: string;
  type: string;
  published: boolean;
  publishedAt: string | null;
  modifiedAt: string | null;
  author: string;
  excerpt: string;
  categories: string[];
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  thumbnailUrl: string | null;
  blocks: ContentBlock[];
};

export const wordpressFormat: ImportFormat<number> = {
  propertyTypes: {
    title: "title",
    slug: "rich_text",
    published: "checkbox",
    published_at: "date",
    modified_at: "date",
    type: "select",
    categories: "multi_select",
    tags: "multi_select",
    author: "select",
    excerpt: "rich_text",
    thumbnail: "files",
    seo_title: "rich_text",
    seo_description: "rich_text",
    wordpress_url: "url",
    wordpress_id: "number",
  },
  readPage({ wordpress_id: id, wordpress_url: url }) {
    if (id?.type === "number" && id.number !== null) return { key: id.number };
    // wordpress_id is written last, so this page was cut off midway.
    return url?.type === "url" && url.url ? "unfinished" : null;
  },
};

export function toImportItem(post: ImportPost): ImportItem<number> {
  const images = post.thumbnailUrl ? [post.thumbnailUrl] : [];
  return {
    key: post.wordpressId,
    title: post.title,
    blocks: post.blocks,
    propertyImages: images,
    initialProperties: (uploads) => ({
      title: titleValue(post.title),
      slug: textValue(post.slug),
      published_at: dateValue(post.publishedAt),
      modified_at: dateValue(post.modifiedAt),
      type: selectValue(post.type),
      author: selectValue(post.author),
      categories: multiSelectValue(post.categories),
      tags: multiSelectValue(post.tags),
      excerpt: textValue(post.excerpt),
      seo_title: textValue(post.seoTitle),
      seo_description: textValue(post.seoDescription),
      wordpress_url: { url: post.wordpressUrl },
      thumbnail: imagesValue(images, post.title || "thumbnail", uploads),
    }),
    finalProperties: {
      published: { checkbox: post.published },
      wordpress_id: { number: post.wordpressId },
    },
  };
}
