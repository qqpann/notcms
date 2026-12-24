import {
  type ContentBlock,
  type RichText,
  splitText,
} from "../src/cli/features/notion-import/html.js";
import {
  type ConversionContext,
  convertHtml,
} from "../src/cli/features/wordpress/html.js";

/** Write rich text compactly: `text`, `text{bold}`, or `text(url)`. */
function text(richText: RichText[]): string {
  return richText
    .map((item) => {
      const marks = Object.keys(item.annotations ?? {});
      return `${item.text.content}${marks.length > 0 ? `{${marks}}` : ""}${
        item.text.link ? `(${item.text.link.url})` : ""
      }`;
    })
    .join("|");
}

type Outline = string | [string, ...Outline[]];
function outline(blocks: ContentBlock[]): Outline[] {
  const describeBlock = (block: ContentBlock): Outline => {
    switch (block.kind) {
      case "divider":
        return "divider";
      case "embed":
        return `embed: ${block.url}`;
      case "code":
        return `code ${block.language}: ${block.text}`;
      case "media":
        return `${block.type}: ${block.url} "${text(block.caption)}"`;
      case "table":
        return `table${block.hasColumnHeader ? " with header" : ""}: ${block.rows
          .map((row) => row.map(text).join(" ; "))
          .join(" / ")}`;
      case "text": {
        const line = `${block.type}: ${text(block.richText)}`;
        return block.children.length > 0
          ? [line, ...outline(block.children)]
          : line;
      }
    }
  };
  return blocks.map(describeBlock);
}

function convert(html: string, context: Partial<ConversionContext> = {}) {
  const { blocks, warnings } = convertHtml(html, {
    baseUrl: "https://old.example/2024/hello/",
    ...context,
  });
  return { blocks: outline(blocks), warnings };
}

const attachments = new Map([
  [
    7,
    {
      id: 7,
      parentId: 1,
      url: "https://old.example/wp-content/uploads/photo.jpg",
      title: "Photo",
      alt: "A photo",
    },
  ],
]);

describe("convertHtml with classic editor content", () => {
  it("turns blank lines into paragraphs and newlines into line breaks", () => {
    expect(
      convert("First <b>bold</b>\nsecond line<br />\nthird\n\nNext").blocks
    ).toEqual([
      "paragraph: First |bold{bold}|\nsecond line\nthird",
      "paragraph: Next",
    ]);
  });

  it("embeds a URL that stands alone, but keeps linked and inline URLs", () => {
    expect(
      convert(
        "https://youtu.be/abc\n\nSee https://youtu.be/abc\n\n<a href='https://a.example/'>https://a.example/</a>"
      ).blocks
    ).toEqual([
      "embed: https://youtu.be/abc",
      "paragraph: See https://youtu.be/abc",
      "paragraph: https://a.example/(https://a.example/)",
    ]);
  });

  it("expands the caption, gallery, embed and audio shortcodes", () => {
    const { blocks, warnings } = convert(
      `[caption id="a" width="300"]<a href="/x"><img class="wp-image-7" src="/wp-content/uploads/photo-300x200.jpg" alt="Alt" /></a> The <em>caption</em>[/caption]

[gallery ids="7"]

[embed]https://youtu.be/abc[/embed]

[audio mp3="https://old.example/a.mp3"][/audio]`,
      { attachments }
    );
    expect(blocks).toEqual([
      'image: https://old.example/wp-content/uploads/photo.jpg "The |caption{italic}"',
      'image: https://old.example/wp-content/uploads/photo.jpg "A photo"',
      "embed: https://youtu.be/abc",
      'file: https://old.example/a.mp3 ""',
    ]);
    expect(warnings).toEqual([]);
  });

  it("reports other shortcodes and ignores ordinary brackets and code", () => {
    expect(
      convert(
        '[contact-form-7 id="1"] [su_button]Go[/su_button] [sic] [1]\n\n<code>[my_code a="b"]</code>'
      ).warnings
    ).toEqual([
      { code: "shortcode", detail: "contact-form-7" },
      { code: "shortcode", detail: "su_button" },
    ]);
  });
});

describe("convertHtml with block editor content", () => {
  it("does not treat source newlines as line breaks", () => {
    expect(
      convert(
        "<!-- wp:paragraph -->\n<p>One\ntwo  <strong> three</strong></p>\n<!-- /wp:paragraph -->"
      ).blocks
    ).toEqual(["paragraph: One two |three{bold}"]);
  });

  it("nests lists, including lists placed next to their item", () => {
    expect(
      convert(
        "<!-- wp:list --><ol><li>A<ul><li>B</li></ul></li><ul><li>C</li></ul><li><p>D</p><p>E</p></li></ol>"
      ).blocks
    ).toEqual([
      [
        "numbered_list_item: A",
        "bulleted_list_item: B",
        "bulleted_list_item: C",
      ],
      ["numbered_list_item: D", "paragraph: E"],
    ]);
  });

  it("keeps headings within the levels that NotCMS serves", () => {
    expect(
      convert("<!-- wp:heading --><h1>A</h1><h2>B</h2><h5>C</h5>").blocks
    ).toEqual(["heading_1: A", "heading_2: B", "heading_3: C"]);
  });

  it("converts quotes, code, tables, details, embeds and dividers", () => {
    expect(
      convert(`<!-- wp:quote --><blockquote><p>Q</p><cite>Me</cite></blockquote>
<pre class="wp-block-code language-ts"><code>const a = 1;\n  b &lt; 2;\n</code></pre>
<figure class="wp-block-table"><table><thead><tr><th>H</th><th>I</th></tr></thead><tbody><tr><td>1<br>2</td></tr></tbody></table><figcaption>Cap</figcaption></figure>
<details><summary>More</summary><p>Hidden</p></details>
<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">
https://youtu.be/abc
</div></figure><hr/>`).blocks
    ).toEqual([
      ["quote: Q", "paragraph: Me{italic}"],
      "code typescript: const a = 1;\n  b < 2;",
      "table with header: H ; I / 1 2 ; ",
      "paragraph: Cap",
      ["toggle: More", "paragraph: Hidden"],
      "embed: https://youtu.be/abc",
      "divider",
    ]);
  });

  it("moves images out of paragraphs and keeps stale attachment IDs away", () => {
    expect(
      convert(
        '<!-- wp:paragraph --><p>Before <img class="wp-image-7" src="/other-300x200.jpg" alt="Other"> after</p>',
        { attachments }
      ).blocks
    ).toEqual([
      "paragraph: Before",
      'image: https://old.example/other-300x200.jpg "Other"',
      "paragraph: after",
    ]);
  });

  it("inlines synced patterns and footnotes, and survives a cycle", () => {
    const { blocks, warnings } = convert(
      '<!-- wp:block {"ref":3} /--><!-- wp:footnotes /--><!-- wp:latest-posts {"a":{"b":1}} /-->',
      {
        reusableBlocks: new Map([
          [3, '<!-- wp:paragraph --><p>Shared</p><!-- wp:block {"ref":3} /-->'],
        ]),
        footnotes: ["Note $1"],
      }
    );
    expect(blocks).toEqual([
      "paragraph: Shared",
      "numbered_list_item: Note $1",
    ]);
    expect(warnings).toEqual([
      { code: "dynamic_block", detail: "block" },
      { code: "dynamic_block", detail: "latest-posts" },
    ]);
  });

  it("resolves links and drops the ones Notion would reject", () => {
    expect(
      convert(
        '<!-- wp:paragraph --><p><a href="/about">A</a> <a href="#top">B</a> <a href="javascript:alert(1)">C</a> <a href="mailto:me@example.com">D</a></p>'
      ).blocks
    ).toEqual([
      "paragraph: A(https://old.example/about)| B C |D(mailto:me@example.com)",
    ]);
  });

  it("reports dropped elements and links to uploaded files", () => {
    expect(
      convert(
        '<!-- wp:html --><script>x()</script><form><p>F</p></form><a href="/wp-content/uploads/a.pdf">PDF</a>'
      )
    ).toEqual({
      blocks: ["paragraph: PDF(https://old.example/wp-content/uploads/a.pdf)"],
      warnings: [
        { code: "dropped_element", detail: "script" },
        { code: "dropped_element", detail: "form" },
        {
          code: "uploads_link",
          detail: "https://old.example/wp-content/uploads/a.pdf",
        },
      ],
    });
  });
});

it("splits long text without cutting an emoji", () => {
  const pieces = splitText(`${"a".repeat(1999)}😀b`);
  expect(pieces).toEqual(["a".repeat(1999), "😀b"]);
});
