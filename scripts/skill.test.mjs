import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { typecheckSnippets } from "./check-docs.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = path.join(root, "packages/notcms/dist/cli.cjs");
const skillFile = "packages/notcms/skills/notcms/SKILL.md";
const skill = await readFile(path.join(root, skillFile), "utf8");

test("the skill's examples typecheck and its docs links exist", async () => {
  const snippets = [...skill.matchAll(/```ts\n([\s\S]*?)\n```/g)].map(
    (match) => ({
      file: skillFile,
      line: skill.slice(0, match.index).split("\n").length + 1,
      code: match[1],
    })
  );
  assert.ok(snippets.length > 0);
  assert.deepEqual(await typecheckSnippets(snippets), []);

  const pages = [
    ...skill.matchAll(/https:\/\/docs\.notcms\.com\/(\S+)\.md/g),
  ].map((match) => match[1]);
  assert.ok(pages.length > 0);
  for (const page of pages) {
    assert.ok(existsSync(path.join(root, "docs", `${page}.mdx`)), page);
  }
});

test("the bundled CLI adds the skill without a terminal and never replaces a changed one", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "notcms-skill-"));
  const run = (...args) =>
    new Promise((resolve) => {
      execFile(
        process.execPath,
        [cli, "skills", ...args],
        { cwd: directory, timeout: 15000 },
        (error, stdout) => resolve({ code: error ? error.code : 0, stdout })
      );
    });
  const claude = path.join(directory, ".claude/skills/notcms/SKILL.md");
  const agents = path.join(directory, ".agents/skills/notcms/SKILL.md");
  try {
    const listed = await run();
    assert.equal(listed.code, 0);
    assert.match(listed.stdout, /npx notcms skills claude/);
    assert.deepEqual(await readdir(directory), []);

    assert.equal((await run("claude", "agents")).code, 0);
    assert.equal(await readFile(claude, "utf8"), skill);
    assert.equal(await readFile(agents, "utf8"), skill);

    await writeFile(claude, "edited");
    assert.equal((await run("claude")).code, 1);
    assert.equal(await readFile(claude, "utf8"), "edited");
    assert.equal((await run("agents")).code, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
