import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";

export type FrontMatter = Record<string, unknown>;

export type MarkdownFile = {
  file: string;
  /** Path relative to the imported directory, with forward slashes. */
  sourcePath: string;
  frontMatter: FrontMatter;
  body: string;
};

/** List the files below a directory, without hidden files and dependencies. */
export async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries
      .filter(({ name }) => !name.startsWith(".") && name !== "node_modules")
      .map((entry) => {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) return listFiles(file);
        return entry.isFile() ? [file] : [];
      })
  );
  return files.flat().sort();
}

/** Split the YAML front matter from the Markdown, or throw if it is invalid. */
export function parseFrontMatter(source: string): {
  frontMatter: FrontMatter;
  body: string;
} {
  const text = source.replace(/^\uFEFF/, "");
  if (/^\+\+\+[ \t]*\r?\n/.test(text)) {
    throw new Error("TOML front matter is not supported. Convert it to YAML.");
  }
  const match = text.match(
    /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/
  );
  if (!match) return { frontMatter: {}, body: text };
  const value: unknown = parse(match[1] ?? "", { logLevel: "error" });
  const body = text.slice(match[0].length);
  if (value === null || value === undefined) return { frontMatter: {}, body };
  // A post can also start with a horizontal rule.
  if (typeof value !== "object" || Array.isArray(value)) {
    return { frontMatter: {}, body: text };
  }
  return { frontMatter: value as FrontMatter, body };
}

export async function readMarkdownFile(
  directory: string,
  file: string
): Promise<MarkdownFile> {
  return {
    file,
    sourcePath: toSourcePath(directory, file),
    ...parseFrontMatter(await readFile(file, "utf-8")),
  };
}

export function toSourcePath(directory: string, file: string): string {
  return path.relative(directory, file).split(path.sep).join("/");
}

/** `2024-01-02-hello.md` and `hello/index.md` both become `hello`. */
export function slugFromPath(sourcePath: string): string {
  const { dir, name } = path.posix.parse(sourcePath);
  const base = /^_?index$/i.test(name) && dir ? path.posix.basename(dir) : name;
  return base.replace(/^\d{4}-\d{2}-\d{2}-(?=.)/, "");
}
