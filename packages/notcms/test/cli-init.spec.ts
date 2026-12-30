import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MockInstance } from "vitest";

const promptMocks = vi.hoisted(() => ({
  checkbox: vi.fn(),
  confirm: vi.fn(),
  input: vi.fn(),
}));
const loginMocks = vi.hoisted(() => ({
  getCredentialsFromEnv: vi.fn(),
  loginViaBrowser: vi.fn(),
  saveCredentials: vi.fn(),
}));
const pullMocks = vi.hoisted(() => ({
  pullSchema: vi.fn(),
}));
const schemaMocks = vi.hoisted(() => ({
  fetchSchemaResponse: vi.fn(),
}));
const terminalMocks = vi.hoisted(() => ({
  isInteractiveTerminal: vi.fn(),
}));
const dependencyMocks = vi.hoisted(() => ({
  ensureNotcmsDependency: vi.fn(),
}));

vi.mock("@inquirer/prompts", () => promptMocks);
vi.mock("../src/cli/features/dependency.js", () => dependencyMocks);
vi.mock("../src/cli/features/login.js", () => loginMocks);
vi.mock("../src/cli/features/pull.js", () => pullMocks);
vi.mock("../src/cli/features/schema.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...schemaMocks,
}));
vi.mock("../src/cli/features/terminal.js", () => terminalMocks);

import { init } from "../src/cli/commands";

const schemaResponse = {
  schema: { Blog: { id: "db_blog", properties: {} } },
  unsupportedProperties: [],
};

describe("init command", () => {
  let dir: string;
  let cwdSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: MockInstance<typeof console.log>;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(tmpdir(), "notcms-init-"));
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(dir);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    promptMocks.input.mockResolvedValue("src/notcms/schema.ts");
    dependencyMocks.ensureNotcmsDependency.mockResolvedValue({
      status: "already-installed",
    });
    schemaMocks.fetchSchemaResponse.mockResolvedValue(schemaResponse);
    terminalMocks.isInteractiveTerminal.mockReturnValue(true);
  });

  afterEach(async () => {
    cwdSpy.mockRestore();
    logSpy.mockRestore();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("automatically pulls with existing credentials and prints a safe query", async () => {
    const credentials = {
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    };
    loginMocks.getCredentialsFromEnv.mockReturnValue(credentials);
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "Blog posts",
    });

    await init();

    expect(promptMocks.confirm).not.toHaveBeenCalled();
    expect(loginMocks.loginViaBrowser).not.toHaveBeenCalled();
    expect(dependencyMocks.ensureNotcmsDependency).toHaveBeenCalledOnce();
    expect(pullMocks.pullSchema).toHaveBeenCalledWith({
      credentials,
      schemaResponse,
    });
    expect(output()).toContain('nc.query["Blog posts"].list()');
  });

  it("passes browser login credentials directly to pull and supports an empty database name", async () => {
    vi.stubEnv("NOTCMS_SECRET_KEY", undefined);
    vi.stubEnv("NOTCMS_WORKSPACE_ID", undefined);
    const credentials = {
      secretKey: "ncsec_browser",
      workspaceId: "ws_browser",
    };
    loginMocks.getCredentialsFromEnv.mockReturnValue(null);
    promptMocks.confirm.mockResolvedValue(true);
    loginMocks.loginViaBrowser.mockResolvedValue(credentials);
    loginMocks.saveCredentials.mockResolvedValue(path.join(dir, ".env.local"));
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "",
    });

    await init();

    expect(loginMocks.saveCredentials).toHaveBeenCalledWith(
      credentials,
      undefined
    );
    expect(pullMocks.pullSchema).toHaveBeenCalledWith({
      credentials,
      schemaResponse,
    });
    expect(output()).toContain('nc.query[""].list()');
    expect(output()).not.toContain("No databases are available");
    expect(output()).not.toContain("Next, pull your schema");
  });

  it("does not log in or pull when browser login is declined", async () => {
    loginMocks.getCredentialsFromEnv.mockReturnValue(null);
    promptMocks.confirm.mockResolvedValue(false);

    await init();

    expect(output()).toContain("npx notcms skills");
    expect(loginMocks.loginViaBrowser).not.toHaveBeenCalled();
    expect(dependencyMocks.ensureNotcmsDependency).not.toHaveBeenCalled();
    expect(pullMocks.pullSchema).not.toHaveBeenCalled();
    expect(output()).toContain("npx notcms login");
    await expect(
      fs.readFile(path.join(dir, "notcms.config.json"), "utf-8")
    ).resolves.toContain('"schema": "src/notcms/schema.ts"');
  });

  describe("database selection", () => {
    const schema = {
      Blog: { id: "db_blog", properties: {} },
      Docs: { id: "db_docs", properties: {} },
      Tasks: { id: "db_tasks", properties: {} },
    };

    beforeEach(() => {
      loginMocks.getCredentialsFromEnv.mockReturnValue({
        secretKey: "ncsec_existing",
        workspaceId: "ws_existing",
      });
      schemaMocks.fetchSchemaResponse.mockResolvedValue({
        schema,
        unsupportedProperties: [],
      });
      // pull reads the selection from the config, so it must be saved by then.
      pullMocks.pullSchema.mockImplementation(async () => {
        const { databases } = await readConfig();
        return {
          status: "written",
          unsupportedProperties: [],
          summary: { status: "missing" },
          schemaPath: "src/notcms/schema.ts",
          firstDatabaseName: String(databases),
        };
      });
    });

    it("saves the selected databases before pulling", async () => {
      promptMocks.checkbox.mockResolvedValue(["db_blog", "db_docs"]);

      await init();

      expect(checkedChoices()).toEqual(["db_blog", "db_docs", "db_tasks"]);
      expect(output()).toContain('nc.query["db_blog,db_docs"]');
      await expect(readConfig()).resolves.toEqual({
        schema: "src/notcms/schema.ts",
        databases: ["db_blog", "db_docs"],
      });
    });

    it("saves no selection when every database stays selected", async () => {
      promptMocks.checkbox.mockResolvedValue([
        "db_blog",
        "db_docs",
        "db_tasks",
      ]);

      await init();

      await expect(readConfig()).resolves.toEqual({
        schema: "src/notcms/schema.ts",
      });
    });

    it("starts from the current config when it runs again", async () => {
      const current = { schema: "app/schema.ts", databases: ["db_docs"] };
      await writeConfig(current);
      promptMocks.input.mockImplementation(async (prompt) => prompt.default);
      promptMocks.checkbox.mockImplementation(async () => checkedChoices());

      await init();

      await expect(readConfig()).resolves.toEqual(current);
    });

    it("keeps the current selection without asking when not interactive", async () => {
      const current = {
        schema: "src/notcms/schema.ts",
        databases: ["db_docs"],
      };
      await writeConfig(current);
      terminalMocks.isInteractiveTerminal.mockReturnValue(false);

      await init();

      expect(promptMocks.checkbox).not.toHaveBeenCalled();
      await expect(readConfig()).resolves.toEqual(current);
    });

    it("does not ask when the workspace has one database", async () => {
      schemaMocks.fetchSchemaResponse.mockResolvedValue(schemaResponse);

      await init();

      expect(promptMocks.checkbox).not.toHaveBeenCalled();
    });

    function checkedChoices(): string[] {
      const { choices } = promptMocks.checkbox.mock.calls[0][0] as {
        choices: { value: string; checked: boolean }[];
      };
      return choices.filter((c) => c.checked).map((c) => c.value);
    }

    async function readConfig() {
      return JSON.parse(
        await fs.readFile(path.join(dir, "notcms.config.json"), "utf-8")
      );
    }

    async function writeConfig(config: object) {
      await fs.writeFile(
        path.join(dir, "notcms.config.json"),
        JSON.stringify(config)
      );
    }
  });

  it("prints setup guidance only when the schema has no database keys", async () => {
    loginMocks.getCredentialsFromEnv.mockReturnValue({
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    });
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: null,
    });

    await init();

    expect(output()).toContain("No databases are available");
    expect(output()).not.toContain("nc.query[");
  });

  it("prints a declined dependency install command after schema generation", async () => {
    loginMocks.getCredentialsFromEnv.mockReturnValue({
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    });
    dependencyMocks.ensureNotcmsDependency.mockResolvedValue({
      status: "manual",
      reason: "declined",
      packageManager: "pnpm",
      command: "pnpm add notcms",
    });
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "Blog",
    });

    await init();

    expect(pullMocks.pullSchema).toHaveBeenCalled();
    expect(output()).toContain('nc.query["Blog"].list()');
    expect(lastLog()).toContain("$ pnpm add notcms");
  });

  it("prints a failed dependency install command and error after schema generation", async () => {
    loginMocks.getCredentialsFromEnv.mockReturnValue({
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    });
    dependencyMocks.ensureNotcmsDependency.mockResolvedValue({
      status: "manual",
      reason: "failed",
      packageManager: "npm",
      command: "npm install notcms",
      error: "npm install failed with exit code 1.",
    });
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "Blog",
    });

    await init();

    expect(output()).toContain('nc.query["Blog"].list()');
    expect(lastLog()).toContain("npm install failed with exit code 1.");
    expect(lastLog()).toContain("$ npm install notcms");
  });

  it("reports an unverified Yarn PnP resolution without claiming the package is missing", async () => {
    loginMocks.getCredentialsFromEnv.mockReturnValue({
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    });
    dependencyMocks.ensureNotcmsDependency.mockResolvedValue({
      status: "manual",
      reason: "non-interactive",
      packageManager: "yarn",
      command: "yarn install",
      verificationRequired: "target-pnp",
    });
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "Blog",
    });

    await init();

    expect(lastLog()).toContain("Yarn PnP project's notcms resolution");
    expect(lastLog()).toContain("has not been verified");
    expect(lastLog()).not.toContain("project still needs the notcms");
    expect(lastLog()).toContain("$ yarn install");
  });

  it("prints package-manager configuration guidance after schema generation", async () => {
    loginMocks.getCredentialsFromEnv.mockReturnValue({
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    });
    dependencyMocks.ensureNotcmsDependency.mockResolvedValue({
      status: "manual",
      reason: "ambiguous-lockfiles",
      error: "Multiple package-manager lockfiles were found.",
    });
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "Blog",
    });

    await init();

    expect(output()).toContain('nc.query["Blog"].list()');
    expect(lastLog()).toContain(
      "Multiple package-manager lockfiles were found."
    );
    expect(lastLog()).toContain("then install notcms as a direct");
    expect(lastLog()).toContain("project dependency");
  });

  it.each([
    { firstDatabaseName: "Blog", finalGuidance: 'nc.query["Blog"].list()' },
    {
      firstDatabaseName: null,
      finalGuidance: "No databases are available",
    },
  ])(
    "prints $finalGuidance last in a Next.js project",
    async ({ firstDatabaseName, finalGuidance }) => {
      await fs.writeFile(
        path.join(dir, "next.config.ts"),
        "export default {};"
      );
      loginMocks.getCredentialsFromEnv.mockReturnValue({
        secretKey: "ncsec_existing",
        workspaceId: "ws_existing",
      });
      pullMocks.pullSchema.mockResolvedValue({
        status: "written",
        unsupportedProperties: [],
        summary: { status: "missing" },
        schemaPath: "src/notcms/schema.ts",
        firstDatabaseName,
      });

      await init();

      expect(output()).toContain("Next.js project detected");
      expect(output()).toContain(
        "https://docs.notcms.com/en/cli-commands/schema-ci"
      );
      expect(lastLog()).toContain(finalGuidance);
    }
  );

  it.each([
    {
      configFile: "next.config.ts",
      guide: "https://docs.notcms.com/en/examples/nextjs",
    },
    {
      configFile: "astro.config.mjs",
      guide: "https://docs.notcms.com/en/examples/astro",
    },
    { configFile: null, guide: "https://docs.notcms.com/en/quickstart" },
  ])(
    "links to the display guide for $configFile after the first query",
    async ({ configFile, guide }) => {
      if (configFile) {
        await fs.writeFile(path.join(dir, configFile), "export default {};");
      }
      mockPulledSchema("Blog");

      await init();

      expect(lastLog()).toContain(guide);
    }
  );

  it("prints an images setting that fits the detected Next.js config file", async () => {
    await fs.writeFile(path.join(dir, "next.config.ts"), "export default {};");
    mockPulledSchema("Blog");

    await init();

    expect(output()).toContain("next.config.ts");
    expect(output()).toContain('hostname: "api.notcms.com"');
    // next.config.ts and .mjs are ES modules, so CommonJS code would fail there.
    expect(output()).not.toContain("module.exports");
  });

  it("shows how to load .env.local in an Astro project", async () => {
    await fs.writeFile(
      path.join(dir, "astro.config.mjs"),
      "export default defineConfig({});"
    );
    mockPulledSchema("Blog");

    await init();

    // Without this line, `astro dev` fails with "secretKey is required".
    expect(output()).toContain("astro.config.mjs");
    expect(output()).toContain('process.loadEnvFile(".env.local")');
  });

  it.each([
    'process.loadEnvFile(".env.local");',
    'const env = loadEnv("development", process.cwd(), "");',
  ])("stays quiet when the Astro config contains %s", async (line) => {
    await fs.writeFile(
      path.join(dir, "astro.config.mjs"),
      `${line}\nexport default defineConfig({});`
    );
    mockPulledSchema("Blog");

    await init();

    expect(output()).not.toContain("Astro project detected");
  });

  it("links to the dashboard when the workspace has no databases", async () => {
    mockPulledSchema(null);

    await init();

    expect(lastLog()).toContain("https://dash.notcms.com/");
  });

  function lastLog(): string {
    return String(logSpy.mock.calls[logSpy.mock.calls.length - 1]?.[0]);
  }

  function mockPulledSchema(firstDatabaseName: string | null) {
    loginMocks.getCredentialsFromEnv.mockReturnValue({
      secretKey: "ncsec_existing",
      workspaceId: "ws_existing",
    });
    pullMocks.pullSchema.mockResolvedValue({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName,
    });
  }

  function output(): string {
    return logSpy.mock.calls.map(([value]) => String(value)).join("\n");
  }
});
