import assert from "node:assert/strict";
import { test } from "node:test";
import { findImages, markdownToText, renderMarkdown } from "./markdown.ts";

const html = (content, options) => renderMarkdown(content, options).html;

test("shows raw HTML as text", () => {
  for (const input of [
    "<script>alert(1)</script>",
    "hi <img src=x onerror=alert(1)> there",
    "<u onclick=alert(1)>x</u>",
    "<details open ontoggle=alert(1)>\n<summary>x</summary>\n</details>",
    "- item <svg onload=alert(1)>",
    "| a |\n| - |\n| <img src=x onerror=alert(1)> |",
  ]) {
    assert.doesNotMatch(html(input), /<(?:script|img|svg|u |details )/, input);
  }
});

test("drops links and images with unsafe schemes", () => {
  for (const input of [
    "[x](javascript:alert(1))",
    "[x](JAVASCRIPT:alert(1))",
    "[x](java&#x73;cript:alert(1))",
    "![x](data:text/html,<script>alert(1)</script>)",
  ]) {
    assert.doesNotMatch(html(input), /(?:href|src)="(?!java&amp;)/, input);
  }
});

test("escapes headings, captions, and code languages in attributes", () => {
  assert.doesNotMatch(html('## "><img src=x onerror=alert(1)>'), /<img/);
  assert.match(html('![a"b c](/x.png)'), /alt="a&quot;b c"/);
  assert.match(html('```js" onclick="x\n1\n```'), /class="language-js"/);
});

test("keeps the tags that NotCMS writes", () => {
  assert.match(
    html("これは<strong>「重要」</strong>です。<u>下線</u>"),
    /<strong>「重要」<\/strong>です。<u>下線<\/u>/
  );
});

test("renders the body of nested toggles as Markdown", () => {
  const output = html(
    [
      "before",
      "",
      "<details>",
      "<summary>Q **1**</summary>",
      "Answer with **bold**",
      "",
      "<details>",
      "<summary>Inner</summary>",
      "- item",
      "</details>",
      "</details>",
      "",
      "after",
    ].join("\n")
  );
  assert.match(
    output,
    /<summary>Q <strong>1<\/strong><\/summary><p>Answer with <strong>bold<\/strong><\/p>/
  );
  assert.match(output, /<details><summary>Inner<\/summary><ul>/);
  assert.equal(output.match(/<\/details>/g).length, 2);
  assert.match(output, /<p>after<\/p>/);
});

test("renders a quote that starts with an icon as a callout", () => {
  const output = html("> 💡 **Tip**\n> text");
  assert.match(
    output,
    /<aside class="callout">.*💡<\/span><div><p><strong>Tip/
  );
  assert.match(html("> a quote 💡"), /<blockquote>/);
});

test("starts headings at h2 and gives them unique IDs", () => {
  const { html: output, headings } = renderMarkdown("# 準備\n## 手順\n# 準備");
  assert.deepEqual(headings, [
    { id: "準備", text: "準備", depth: 2 },
    { id: "手順", text: "手順", depth: 3 },
    { id: "準備-2", text: "準備", depth: 2 },
  ]);
  assert.match(output, /<h2 id="準備">/);
  assert.equal(renderMarkdown("### a").headings[0].depth, 2);
});

test("uses captions but not file names for images", () => {
  assert.match(html("![A view](/a.png)"), /<figcaption>A view<\/figcaption>/);
  assert.doesNotMatch(html("![a.png](/a.png)"), /figcaption|alt="a/);
});

test("names untitled bookmarks after their address", () => {
  assert.match(
    html("[bookmark](https://www.example.com/a/)"),
    /<a href="https:\/\/www.example.com\/a\/">example.com\/a<\/a>/
  );
});

test("rewrites URLs", () => {
  const resolveUrl = (url) => (url.startsWith("/") ? `/base${url}` : url);
  assert.match(html("[a](/x/)", { resolveUrl }), /href="\/base\/x\/"/);
  assert.match(html("[a](https://a.com/)", { resolveUrl }), /"https:\/\/a.com/);
});

test("renders toggles in list items and titles with a line break", () => {
  for (const marker of ["-", "1."]) {
    // NotCMS indents the children of a list item by four spaces.
    const output = html(
      `${marker} item\n\n    <details>\n    <summary>one\n    two</summary>\n    **body**\n    \n    - x\n        - y\n    </details>\n    \n    \n\n${marker} next\n`
    );
    assert.match(output, /<summary>one<br>\s*two<\/summary><p>/, marker);
    assert.match(output, /<strong>body<\/strong><\/p>\s*<ul>/, marker);
    assert.match(output, /<li>x\s*<ul>\s*<li>y<\/li>/, marker);
    assert.doesNotMatch(output, /&lt;/, marker);
  }
});

test("replaces images, also inside a toggle", () => {
  const content =
    "![Two cats](https://a.com/1.png)\n\n<details>\n<summary>Q</summary>\n![](https://a.com/2.png)\n</details>";
  assert.deepEqual(findImages(content), [
    "https://a.com/1.png",
    "https://a.com/2.png",
  ]);
  const images = new Map([
    [
      "https://a.com/1.png",
      { src: "/1.webp", srcset: '/s.webp 480w"', width: 800, height: 600 },
    ],
  ]);
  const result = html(content, { images });
  assert.match(
    result,
    /<img src="\/1.webp" alt="Two cats" srcset="\/s.webp 480w&quot;" width="800" height="600"/
  );
  assert.match(result, /<img src="https:\/\/a.com\/2.png" alt="" loading/);
});

test("extracts plain text", () => {
  assert.equal(
    markdownToText(
      "## Title\n\nA **bold** [link](https://a.com).\n\n- one\n- two\n\n<details>\n<summary>Q</summary>\nA\n</details>"
    ),
    "Title A bold link. one two Q A"
  );
});
