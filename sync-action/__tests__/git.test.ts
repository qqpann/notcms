import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findOpenSyncPr,
  findStaleSyncFiles,
  handleOnChange,
  syncScopeKey,
} from "../src/git.js";

const prList = vi.hoisted(() => vi.fn());
vi.mock("@actions/github", () => ({
  getOctokit: () => ({ rest: { pulls: { list: prList } } }),
  context: { repo: { owner: "fixture", repo: "repo" }, payload: {} },
}));

function managedMarkdown(id: string): string {
  return [
    "---",
    'title: "Old"',
    `notcms_id: "${id}"`,
    'notcms_db: "blog"',
    "---",
    "# Old",
    "",
  ].join("\n");
}

describe("findStaleSyncFiles", () => {
  let originalCwd: string;
  let repoDir: string;

  function git(args: string[]): void {
    execFileSync("git", args, { cwd: repoDir, stdio: "ignore" });
  }

  function writeFile(file: string, content: string): void {
    const absPath = path.join(repoDir, file);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content);
  }

  beforeEach(() => {
    prList.mockResolvedValue({ data: [] });
    originalCwd = process.cwd();
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "notcms-sync-action-"));
    git(["init"]);
    git(["checkout", "-b", "main"]);
    git(["config", "user.name", "Test"]);
    git(["config", "user.email", "test@example.com"]);
    writeFile("README.md", "base\n");
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    git(["checkout", "-b", "notcms/sync-1"]);
    writeFile("content/old.md", managedMarkdown("page-1"));
    writeFile("notes/manual.md", "# Manual\n");
    git(["add", "."]);
    git(["commit", "-m", "sync"]);
    process.chdir(repoDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(repoDir, { force: true, recursive: true });
  });

  it("ignores malformed GitHub pull request entries", async () => {
    prList.mockResolvedValue({
      data: [null, {}, { title: "NotCMS: Sync content", head: {} }],
    });
    await expect(handleOnChange("pr", "fixture-token", [])).resolves.toEqual(
      {}
    );
  });

  it("rejects a non-array GitHub pull request response", async () => {
    prList.mockResolvedValue({ data: {} });
    await expect(handleOnChange("pr", "fixture-token", [])).rejects.toThrow(
      "Invalid GitHub pull request list"
    );
  });

  it("marks a previous generated path stale when the same page is generated elsewhere", async () => {
    await expect(
      findStaleSyncFiles(
        "main",
        "notcms/sync-1",
        ["content/new.md"],
        ["page-1"],
        ["page-1"]
      )
    ).resolves.toEqual(["content/old.md"]);
  });

  it("keeps a previous generated path when the page was seen but skipped", async () => {
    await expect(
      findStaleSyncFiles("main", "notcms/sync-1", [], [], ["page-1"])
    ).resolves.toEqual([]);
  });

  it("marks a previous generated path stale when the page disappears", async () => {
    await expect(
      findStaleSyncFiles("main", "notcms/sync-1", [], [], [])
    ).resolves.toEqual(["content/old.md"]);
  });
});

describe("sync PR scope", () => {
  const scopeA = syncScopeKey("workspace-a", "content/{db}/{title}.md");
  const scopeB = syncScopeKey("workspace-b", "docs/{db}/{title}.md");

  function syncPr(number: number, ref: string) {
    return {
      title: "chore(notcms): sync content",
      number,
      html_url: `https://github.com/fixture/repo/pull/${number}`,
      head: { ref, repo: { full_name: "fixture/repo" } },
    };
  }

  beforeEach(() => {
    prList.mockReset();
  });

  it("derives a stable key that differs by workspace and output path and hides the workspace ID", () => {
    expect(syncScopeKey("workspace-a", "content/{db}/{title}.md")).toBe(scopeA);
    expect(scopeA).not.toBe(scopeB);
    expect(syncScopeKey("workspace-a", "docs/{db}/{title}.md")).not.toBe(
      scopeA
    );
    expect(scopeA).toMatch(/^[0-9a-f]{12}$/);
  });

  it("reuses only the PR opened by the same scope (A → B → A)", async () => {
    const prA = syncPr(1, `notcms/sync-${scopeA}-100`);
    prList.mockResolvedValue({ data: [prA] });

    // B must not pick up A's PR (and so never deletes A's files from it).
    await expect(findOpenSyncPr("fixture-token", scopeB)).resolves.toBeNull();

    const prB = syncPr(2, `notcms/sync-${scopeB}-200`);
    prList.mockResolvedValue({ data: [prB, prA] });

    await expect(findOpenSyncPr("fixture-token", scopeA)).resolves.toEqual({
      number: 1,
      url: prA.html_url,
      branch: prA.head.ref,
    });
    await expect(findOpenSyncPr("fixture-token", scopeB)).resolves.toEqual({
      number: 2,
      url: prB.html_url,
      branch: prB.head.ref,
    });
  });

  it("does not reuse a PR from an older Action version whose branch has no scope", async () => {
    prList.mockResolvedValue({
      data: [syncPr(3, "notcms/sync-1700000000000")],
    });

    await expect(findOpenSyncPr("fixture-token", scopeA)).resolves.toBeNull();
  });
});
