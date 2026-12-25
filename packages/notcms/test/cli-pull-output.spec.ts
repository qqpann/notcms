import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const cliPath = path.join(packageRoot, "dist/cli.cjs");

beforeAll(async () => {
  const result = await runProcess(
    process.execPath,
    [path.join(packageRoot, "node_modules/tsup/dist/cli-default.js")],
    { cwd: packageRoot }
  );
  expect(result.code, `${result.stdout}\n${result.stderr}`).toBe(0);
});

describe("CLI pull output paths", () => {
  // The output path and the credential source are independent, so each case
  // covers one of each. Every case builds a project and runs the CLI twice.
  it.each([
    ["schema.ts", "process"],
    ["src/notcms/schema.ts", "file"],
  ])(
    "writes a schema at %s with %s credentials through the packaged CLI",
    async (schemaPath, source) => {
      const project = await mkdtemp(path.join(tmpdir(), "notcms-cli-pull-"));
      const server = await startSchemaServer();

      try {
        await writeFile(
          path.join(project, "notcms.config.json"),
          JSON.stringify({ schema: schemaPath })
        );

        const env = { ...process.env };
        delete env.NOTCMS_API_HOST;
        delete env.NOTCMS_SECRET_KEY;
        delete env.NOTCMS_WORKSPACE_ID;
        const fixtureEnv = {
          NOTCMS_API_HOST: server.url,
          NOTCMS_SECRET_KEY: "sk_test",
          NOTCMS_WORKSPACE_ID: "ws_test",
        };
        if (source === "file") {
          await writeFile(
            path.join(project, ".env.local"),
            Object.entries(fixtureEnv)
              .map(([key, value]) => `${key}=${value}`)
              .join("\n")
          );
        } else {
          Object.assign(env, fixtureEnv);
        }
        const options = { cwd: project, env };
        const result = await runProcess(
          process.execPath,
          [cliPath, "pull"],
          options
        );

        expect(result.code, `${result.stdout}\n${result.stderr}`).toBe(0);
        // Projects rarely have every default env file, so the missing ones
        // must not be reported as errors.
        expect(`${result.stdout}${result.stderr}`).not.toContain(
          "MISSING_ENV_FILE"
        );
        await expect(
          readFile(path.join(project, schemaPath), "utf-8")
        ).resolves.toContain("export const schema = {");
        expect(result.stdout).toContain('nc.query["blog"].list()');
        const repeated = await runProcess(
          process.execPath,
          [cliPath, "pull"],
          options
        );
        expect(repeated.code, `${repeated.stdout}\n${repeated.stderr}`).toBe(0);
        expect(repeated.stdout).toContain("No schema changes detected.");
        const formatted =
          (await readFile(path.join(project, schemaPath), "utf8"))
            .replace(/"/g, "'")
            .replace(/;/g, "") + "\n";
        await writeFile(path.join(project, schemaPath), formatted);
        const checked = await runProcess(
          process.execPath,
          [cliPath, "pull", "--check"],
          options
        );
        expect(checked.code, `${checked.stdout}\n${checked.stderr}`).toBe(0);
        expect(checked.stdout).toContain("is up to date.");
        expect(checked.stdout).not.toContain("Schema changes:");
        expect(await readFile(path.join(project, schemaPath), "utf8")).toBe(
          formatted
        );
        const stale = formatted.replace("db_1", "db_old");
        await writeFile(path.join(project, schemaPath), stale);
        const drift = await runProcess(
          process.execPath,
          [cliPath, "pull", "--check"],
          options
        );
        expect(drift.code).toBe(1);
        expect(drift.stdout).toContain('Changed database ID: "blog"');
        expect(drift.stdout).toContain("npx notcms pull");
        expect(drift.stdout).toContain("commit the updated schema");
        expect(await readFile(path.join(project, schemaPath), "utf8")).toBe(
          stale
        );
      } finally {
        await closeServer(server.server);
        await rm(project, { recursive: true, force: true });
      }
    }
  );
});

describe("CLI pull with unsupported property types", () => {
  it("writes the rest of the schema, warns about each omission and keeps --check passing", async () => {
    const project = await mkdtemp(
      path.join(tmpdir(), "notcms-cli-unsupported-")
    );
    const server = await startSchemaServer({
      blog: {
        id: "db_1",
        properties: { title: "title", action: "button", ai: "ai_summary" },
      },
      authors: { id: "db_2", properties: { name: "title" } },
    });
    try {
      await writeFile(
        path.join(project, "notcms.config.json"),
        JSON.stringify({ schema: "schema.ts" })
      );
      const env = {
        ...process.env,
        NOTCMS_API_HOST: server.url,
        NOTCMS_SECRET_KEY: "sk_test",
        NOTCMS_WORKSPACE_ID: "ws_test",
      };
      const options = { cwd: project, env };

      const pulled = await runProcess(
        process.execPath,
        [cliPath, "pull"],
        options
      );
      expect(pulled.code, `${pulled.stdout}\n${pulled.stderr}`).toBe(0);
      const generated = await readFile(path.join(project, "schema.ts"), "utf8");
      expect(generated).toContain('"authors"');
      expect(generated).toContain('"title"');
      expect(generated).not.toContain("button");
      expect(generated).not.toContain("ai_summary");
      expect(pulled.stderr).toContain("[ Unsupported properties ]");
      expect(pulled.stderr).toMatch(
        /NotCMS does not deliver values[\s\S]*blog\.action \(button\)/
      );
      expect(pulled.stderr).toMatch(
        /does not know[\s\S]*blog\.ai \(ai_summary\)[\s\S]*Update notcms/
      );

      const checked = await runProcess(
        process.execPath,
        [cliPath, "pull", "--check"],
        options
      );
      expect(checked.code, `${checked.stdout}\n${checked.stderr}`).toBe(0);
      expect(checked.stdout).toContain("is up to date.");
      expect(checked.stderr).toContain("blog.action (button)");
    } finally {
      await closeServer(server.server);
      await rm(project, { recursive: true, force: true });
    }
  });
});

describe("CLI env files", () => {
  it("still reports a missing env file that was passed with --env", async () => {
    const project = await mkdtemp(path.join(tmpdir(), "notcms-cli-env-"));
    try {
      const env = { ...process.env };
      delete env.NOTCMS_SECRET_KEY;
      delete env.NOTCMS_WORKSPACE_ID;
      const result = await runProcess(
        process.execPath,
        [cliPath, "--env", ".env.missing", "pull"],
        { cwd: project, env }
      );

      expect(result.code).toBe(1);
      expect(`${result.stdout}${result.stderr}`).toContain("MISSING_ENV_FILE");
      expect(`${result.stdout}${result.stderr}`).toContain(".env.missing");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });
});

async function startSchemaServer(
  schema: unknown = { blog: { id: "db_1", properties: { title: "title" } } }
): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    if (
      request.url === "/v1/ws/ws_test/schema?include=options" &&
      request.headers.authorization === "Bearer sk_test"
    ) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ schema }));
      return;
    }

    response.writeHead(404);
    response.end();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Expected the schema fixture server to have a TCP address");
  }
  return { server, url: `http://127.0.0.1:${address.port}/v1` };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function runProcess(
  command: string,
  args: readonly string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv }
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
      signal: AbortSignal.timeout(15000),
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      resolve({ code, signal, stdout, stderr });
    });
  });
}

type ProcessResult = {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
};
