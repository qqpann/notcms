import { getImage, inferRemoteSize } from "astro:assets";
import { findImages, type ImageAttributes, renderMarkdown } from "./markdown";
import { withBase } from "./url";

// Files uploaded to Notion come from NotCMS. Astro copies them into the build
// in the sizes the page needs. Links to other hosts are used as they are.
const UPLOADS = "https://api.notcms.com/";
const WIDTHS = [480, 800, 1200, 1600];
const FORMATS = new Set(["avif", "gif", "jpeg", "jpg", "png", "webp"]);

/** The attributes of an <img>. `sizes` is the width it has on the page. */
export async function toImage(
  src: string,
  sizes: string
): Promise<ImageAttributes> {
  if (!src.startsWith(UPLOADS)) return { src: withBase(src) };
  try {
    const { width, height, format } = await inferRemoteSize(src);
    if (!FORMATS.has(format)) return { src, width, height };

    const widths = WIDTHS.filter((size) => size < width);
    if (width <= WIDTHS[WIDTHS.length - 1]) widths.push(width);
    const largest = widths[widths.length - 1];
    const image = await getImage({
      src,
      width: largest,
      height: Math.round((height * largest) / width),
      widths,
    });
    return {
      src: image.src,
      srcset: image.srcSet.attribute,
      sizes,
      width: image.attributes.width,
      height: image.attributes.height,
    };
  } catch (error) {
    // One image that is missing should not stop the whole site.
    console.warn(`Could not read the image ${src}\n${error}`);
    return { src };
  }
}

/** Renders the body of a Notion page together with its images. */
export async function renderPage(content: string, sizes: string) {
  const images = new Map(
    await Promise.all(
      findImages(content)
        .filter((src) => src.startsWith(UPLOADS))
        .map(async (src) => [src, await toImage(src, sizes)] as const)
    )
  );
  return renderMarkdown(content, { resolveUrl: withBase, images });
}
