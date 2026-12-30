import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { handleOnChange } from "../src/git.js";

const mocks = vi.hoisted(() => ({
  context: {
    repo: { owner: "fixture", repo: "repo" },
    payload: {} as { repository?: { default_branch: string } },
  },
  graphql: vi.fn(),
  prCreate: vi.fn(),
  prGet: vi.fn(),
  prList: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("@actions/core", () => ({ info: vi.fn(), warning: mocks.warning }));
vi.mock("@actions/github", () => ({
  context: mocks.context,
  getOctokit: () => ({
    graphql: mocks.graphql,
    rest: {
      pulls: {
        create: mocks.prCreate,
        get: mocks.prGet,
        list: mocks.prList,
      },
    },
  }),
}));

const SYNC_BRANCH = "notcms/sync-default-1";
const NEW_PR_URL = "https://github.com/fixture/repo/pull/7";

function managedMarkdown(id: string, body: string): string {
  return `---\ntitle: "${id}"\nnotcms_id: "${id}"\nnotcms_db: "blog"\n---\n${body}\n`;
}

function syncPr(overrides: Record<string, unknown> = {}) {
  return {
    title: "chore(notcms): sync content",
    number: 5,
    html_url: "https://github.com/fixture/repo/pull/5",
    head: { ref: SYNC_BRANCH, repo: { full_name: "fixture/repo" } },
    ...overrides,
  };
}

// These tests run the real git commands against a local bare remote. Only the
// GitHub API is faked.
describe("handleOnChange", () => {
  let originalCwd: string;
  /** A repository with one commit and its bare remote, copied for each test. */
  let templateDir: string;
  let rootDir: string;
  let workDir: string;

  function git(...args: string[]): string {
    return execFileSync("git", args, {
      cwd: workDir,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  }

  function write(file: string, content: string): void {
    const absPath = path.join(workDir, file);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content);
  }

  function remoteBranches(): string[] {
    return git("ls-remote", "--heads", "origin")
      .split("\n")
      .map((line) => line.split("refs/heads/")[1]);
  }

  /** Files and contents at the tip of a remote branch. */
  function remoteFiles(branch: string): Record<string, string> {
    git("fetch", "origin", `+refs/heads/${branch}:refs/remotes/check`);
    const files = git("ls-tree", "-r", "--name-only", "refs/remotes/check");
    return Object.fromEntries(
      files
        .split("\n")
        .map((file) => [file, git("show", `refs/remotes/check:${file}`)])
    );
  }

  /** Push a sync branch with the given files, as an earlier run would have. */
  function pushSyncBranch(files: Record<string, string>): void {
    git("checkout", "-b", "earlier-run");
    for (const [file, content] of Object.entries(files)) write(file, content);
    git("add", ".");
    git("commit", "-m", "earlier sync");
    git("push", "origin", `HEAD:refs/heads/${SYNC_BRANCH}`);
    git("checkout", "main");
    git("branch", "-D", "earlier-run");
    // The Action starts from a fresh checkout that has not fetched the branch.
    git("update-ref", "-d", `refs/remotes/origin/${SYNC_BRANCH}`);
    mocks.prList.mockResolvedValue({ data: [syncPr()] });
  }

  beforeAll(() => {
    originalCwd = process.cwd();
    templateDir = fs.mkdtempSync(path.join(os.tmpdir(), "notcms-on-change-"));
    workDir = path.join(templateDir, "work");
    fs.mkdirSync(workDir);
    git("init", "--bare", "../origin.git");
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    git("remote", "add", "origin", "../origin.git");
    write("README.md", "base\n");
    git("add", ".");
    git("commit", "-m", "base");
    git("push", "-u", "origin", "main");
  });

  afterAll(() => {
    fs.rmSync(templateDir, { force: true, recursive: true });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.payload = {};
    mocks.prList.mockResolvedValue({ data: [] });
    mocks.prCreate.mockResolvedValue({ data: { html_url: NEW_PR_URL } });
    mocks.prGet.mockResolvedValue({ data: { node_id: "PR_node" } });
    mocks.graphql.mockResolvedValue({});

    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "notcms-on-change-"));
    workDir = path.join(rootDir, "work");
    fs.cpSync(templateDir, rootDir, { recursive: true });
    process.chdir(workDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(rootDir, { force: true, recursive: true });
  });

  it("commits only the written files and pushes them to the current branch in commit mode", async () => {
    write("content/a.md", managedMarkdown("a", "A"));
    write("build.log", "left by another step\n");

    await expect(
      handleOnChange("commit", "token", ["content/a.md"])
    ).resolves.toEqual({});

    expect(Object.keys(remoteFiles("main"))).toEqual([
      "README.md",
      "content/a.md",
    ]);
    expect(remoteBranches()).toEqual(["main"]);
    expect(mocks.prList).not.toHaveBeenCalled();
    expect(mocks.prCreate).not.toHaveBeenCalled();
  });

  it.each(["commit", "pr", "pr-auto-merge"])(
    "does not commit or open a PR when nothing was written (%s)",
    async (mode) => {
      const head = git("rev-parse", "HEAD");

      await expect(handleOnChange(mode, "token", [])).resolves.toEqual({});

      expect(git("rev-parse", "HEAD")).toBe(head);
      expect(remoteBranches()).toEqual(["main"]);
      expect(mocks.prCreate).not.toHaveBeenCalled();
    }
  );

  it("opens a PR from a new sync branch and leaves the default branch untouched", async () => {
    mocks.context.payload = { repository: { default_branch: "trunk" } };
    write("content/a.md", managedMarkdown("a", "A"));

    await expect(
      handleOnChange("pr", "token", ["content/a.md"])
    ).resolves.toEqual({ pullRequestUrl: NEW_PR_URL });

    const branch = remoteBranches().find((name) => name !== "main") ?? "";
    expect(branch).toMatch(/^notcms\/sync-/);
    expect(Object.keys(remoteFiles(branch))).toContain("content/a.md");
    expect(Object.keys(remoteFiles("main"))).toEqual(["README.md"]);
    expect(mocks.prCreate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        owner: "fixture",
        repo: "repo",
        base: "trunk",
        head: branch,
      })
    );
    expect(mocks.graphql).not.toHaveBeenCalled();
  });

  it("enables auto-merge on the new PR in pr-auto-merge mode", async () => {
    write("content/a.md", managedMarkdown("a", "A"));

    await handleOnChange("pr-auto-merge", "token", ["content/a.md"]);

    expect(mocks.prGet).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ pull_number: 7 })
    );
    expect(mocks.graphql).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("enablePullRequestAutoMerge"),
      { pullRequestId: "PR_node" }
    );
  });

  it("still returns the PR when auto-merge cannot be enabled", async () => {
    mocks.graphql.mockRejectedValue(new Error("Auto merge is not allowed"));
    write("content/a.md", managedMarkdown("a", "A"));

    await expect(
      handleOnChange("pr-auto-merge", "token", ["content/a.md"])
    ).resolves.toEqual({ pullRequestUrl: NEW_PR_URL });

    expect(mocks.warning).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("Auto merge is not allowed")
    );
  });

  it.each([
    [
      "a fork",
      { head: { ref: SYNC_BRANCH, repo: { full_name: "attacker/repo" } } },
    ],
    ["a deleted fork", { head: { ref: SYNC_BRANCH, repo: null } }],
    [
      "a branch outside the sync prefix",
      { head: { ref: "feature/sync", repo: { full_name: "fixture/repo" } } },
    ],
    ["another title", { title: "docs: edit content" }],
  ])("does not push to an open PR from %s", async (_name, overrides) => {
    mocks.prList.mockResolvedValue({ data: [syncPr(overrides)] });
    write("content/a.md", managedMarkdown("a", "A"));

    await expect(
      handleOnChange("pr", "token", ["content/a.md"])
    ).resolves.toEqual({ pullRequestUrl: NEW_PR_URL });

    expect(remoteBranches()).not.toContain(SYNC_BRANCH);
    expect(remoteBranches()).not.toContain("feature/sync");
  });

  it("updates the open sync PR: rewrites and adds pages, removes pages that are gone, keeps other files", async () => {
    pushSyncBranch({
      "content/changed.md": managedMarkdown("changed", "Before"),
      "content/gone.md": managedMarkdown("gone", "Gone"),
      "notes/by-hand.md": "# Added by a reviewer\n",
    });
    const before = git("ls-remote", "origin", SYNC_BRANCH).split("\t")[0];
    write("content/changed.md", managedMarkdown("changed", "After"));
    write("content/new.md", managedMarkdown("new", "New"));
    const generated = ["content/changed.md", "content/new.md"];

    await expect(
      handleOnChange(
        "pr-auto-merge",
        "token",
        generated,
        generated,
        ["changed", "new"],
        ["changed", "new"]
      )
    ).resolves.toEqual({
      pullRequestUrl: "https://github.com/fixture/repo/pull/5",
    });

    const files = remoteFiles(SYNC_BRANCH);
    expect(Object.keys(files)).toEqual([
      "README.md",
      "content/changed.md",
      "content/new.md",
      "notes/by-hand.md",
    ]);
    expect(files["content/changed.md"]).toContain("After");
    // The update is one commit on top of the branch, not a rewrite of it.
    expect(git("rev-parse", "refs/remotes/check^")).toBe(before);
    expect(Object.keys(remoteFiles("main"))).toEqual(["README.md"]);
    expect(mocks.prCreate).not.toHaveBeenCalled();
    expect(mocks.prGet).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ pull_number: 5 })
    );
  });

  it("leaves the open sync PR alone when it already matches", async () => {
    const content = managedMarkdown("a", "A");
    pushSyncBranch({ "content/a.md": content });
    const before = git("ls-remote", "origin", SYNC_BRANCH);
    write("content/a.md", content);
    const generated = ["content/a.md"];

    await expect(
      handleOnChange("pr", "token", generated, generated, ["a"], ["a"])
    ).resolves.toEqual({
      pullRequestUrl: "https://github.com/fixture/repo/pull/5",
    });

    expect(git("ls-remote", "origin", SYNC_BRANCH)).toBe(before);
  });
});
