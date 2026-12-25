#!/usr/bin/env node
// Installs the packed notcms tarball into an empty project and checks that the
// current Node version can load it: ESM import, CJS require and `notcms --help`.
// CI runs it on the minimum Node version declared in packages/notcms "engines".
//
// Usage: node scripts/verify-packed-package.mjs <notcms-x.y.z.tgz> <project-dir>

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const [tarball, projectDir] = process.argv.slice(2);
if (!tarball || !projectDir) {
  console.error(
    "Usage: node scripts/verify-packed-package.mjs <tarball> <project-dir>"
  );
  process.exit(1);
}

mkdirSync(projectDir, { recursive: true });
writeFileSync(
  path.join(projectDir, "package.json"),
  `${JSON.stringify({ name: "notcms-min-node-check", private: true }, null, 2)}\n`
);

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
// --engine-strict makes npm fail if notcms "engines" excludes this Node.
execFileSync(
  npm,
  [
    "install",
    "--no-audit",
    "--no-fund",
    "--engine-strict",
    path.resolve(tarball),
  ],
  { cwd: projectDir, stdio: "inherit" }
);

function node(args) {
  return execFileSync(process.execPath, args, {
    cwd: projectDir,
    encoding: "utf8",
  });
}

const esm = node([
  "--input-type=module",
  "-e",
  'import { Client } from "notcms"; console.log(typeof Client);',
]);
assert.equal(esm.trim(), "function", "ESM import of notcms failed");

const cjs = node([
  "-e",
  'const { Client } = require("notcms"); console.log(typeof Client);',
]);
assert.equal(cjs.trim(), "function", "CJS require of notcms failed");

const help = node([
  path.join("node_modules", "notcms", "dist", "cli.cjs"),
  "--help",
]);
assert.match(help, /Usage: notcms/, "notcms --help failed");

console.log(
  `notcms loads on Node ${process.version}: ESM import, CJS require and --help`
);
