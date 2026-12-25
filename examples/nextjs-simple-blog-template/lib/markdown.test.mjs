import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMarkdown } from "./markdown.ts";

function hrefs(html) {
  return [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((match) => match[1]);
}

test("renders raw HTML as text", () => {
  assert.ok(!renderMarkdown("<script>alert(1)</script>").includes("<script"));
  assert.ok(
    !renderMarkdown("hi <img src=x onerror=alert(1)> there").includes("<img")
  );
});

test("keeps only the plain tags that NotCMS writes", () => {
  assert.match(
    renderMarkdown("<u>under</u> and <strong>「bold」</strong>text"),
    /<u>under<\/u> and <strong>「bold」<\/strong>text/
  );
  assert.match(renderMarkdown("| a |\n| - |\n| b<br>c |"), /b<br>c/);
  for (const input of [
    "<u onclick=alert(1)>x</u>",
    "<strong style=color:red>x</strong>",
    "<details open ontoggle=alert(1)>\n<summary>x</summary>\n\ntext\n\n</details>",
    "<details>\n<summary onclick=alert(1)>x</summary>\n\ntext\n\n</details>",
    "<details>\n<summary>x</summary>\n\nnever closed",
  ]) {
    assert.doesNotMatch(
      renderMarkdown(input),
      /<(?:u |strong |details|summary)/,
      input
    );
  }
});

test("renders the summary and the body of nested toggles as Markdown", () => {
  const output = renderMarkdown(
    [
      "before",
      "",
      "<details>",
      "<summary>Can I *change* it?</summary>",
      "",
      "Yes, *you* can.",
      "",
      "<details>",
      "<summary>Inner <img src=x onerror=alert(1)></summary>",
      "- item <script>alert(1)</script>",
      "</details>",
      "",
      "</details>",
      "",
      "after",
    ].join("\n")
  );
  assert.match(
    output,
    /<details><summary[^>]*>Can I <em>change<\/em> it\?<\/summary><p[^>]*>Yes, <em>you<\/em> can\.<\/p><details>/
  );
  assert.match(output, /<summary[^>]*>Inner &lt;img[^<]*<\/summary><ul>/);
  assert.match(output, /<\/details><\/details>\s*<p[^>]*>after<\/p>/);
  assert.doesNotMatch(output, /<(?:img|script)/);
});

test("renders toggles in list items and titles with a line break", () => {
  for (const marker of ["-", "1."]) {
    // NotCMS indents the children of a list item by four spaces.
    const output = renderMarkdown(
      `${marker} item\n\n    <details>\n    <summary>one\n    two</summary>\n    **body**\n    \n    - x\n        - y\n    </details>\n    \n    \n\n${marker} next\n`
    );
    assert.match(output, /<summary[^>]*>one<br>\s*two<\/summary><p/, marker);
    assert.match(output, /<strong[^>]*>body<\/strong><\/p><ul>/, marker);
    assert.match(output, /<li>x\s*<ul>\s*<li>y<\/li>/, marker);
    assert.doesNotMatch(output, /&lt;/, marker);
  }
});

test("drops links and images with unsafe schemes", () => {
  for (const input of [
    "[x](javascript:alert(1))",
    "[x](JAVASCRIPT:alert(1))",
    "![x](data:text/html,<script>alert(1)</script>)",
  ]) {
    assert.deepEqual(hrefs(renderMarkdown(input)), [], input);
  }
});

test("keeps character references in URLs literal", () => {
  // The HTML parser would decode `&#58;` to `:` inside an attribute.
  for (const input of [
    "[x](javascript&#58;alert(1))",
    "[x](java&#x73;cript:alert(1))",
    "![x](javascript&#58;alert(1))",
  ]) {
    for (const href of hrefs(renderMarkdown(input))) {
      assert.ok(!/&#/.test(href), `${input} -> ${href}`);
    }
  }
});

test("keeps safe links, images, and code", () => {
  assert.deepEqual(
    hrefs(
      renderMarkdown(
        "[a](/posts/1#x) [b](mailto:a@b.c) [c](https://a.com/?a=1&b=2)"
      )
    ),
    ["/posts/1#x", "mailto:a@b.c", "https://a.com/?a=1&amp;b=2"]
  );
  assert.match(
    renderMarkdown("```\n<b>code</b>\n```"),
    /&lt;b&gt;code&lt;\/b&gt;/
  );
});
