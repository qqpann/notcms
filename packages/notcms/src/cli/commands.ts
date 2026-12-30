import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { confirm, input } from "@inquirer/prompts";
import boxen from "boxen";
import chalk from "chalk";
import dedent from "dedent";
import { dumpConfig, loadConfig } from "./features/config.js";
import type { DependencySetupResult } from "./features/dependency.js";
import type { PullSchemaOptions, PullSchemaResult } from "./features/pull.js";
import { DASHBOARD_URL } from "./features/schema.js";
import type { Config, Credentials } from "./types.js";

type LoginResult = {
  credentials: Credentials;
  savedPath: string;
};

/**
 * Initialize NotCMS from project config through the first schema pull.
 */
export async function init() {
  // Running init again starts from the current settings. init rewrites the
  // file, so one that cannot be read is replaced instead of reported.
  const current = await loadConfig("notcms.config.json").catch(() => null);
  const config: Config = {
    ...current,
    schema: await input({
      message: "Enter the path to save the schema",
      default: current?.schema ?? "src/notcms/schema.ts",
    }),
  };
  await dumpConfig("notcms.config.json", config);

  console.log(
    boxen(
      dedent`
      NotCMS Config is initialized and saved to ${chalk.blue("notcms.config.json")}.
      `,
      {
        padding: 1,
        title: "[ Success ]",
        borderColor: "green",
        borderStyle: "round",
      }
    )
  );

  const nextConfig = findFrameworkConfig("next");
  if (nextConfig) {
    printNextProjectGuidance(nextConfig);
  }
  const astroConfig = findFrameworkConfig("astro");
  if (astroConfig && !(await loadsEnvFile(astroConfig))) {
    printAstroProjectGuidance(astroConfig);
  }

  // NOTE: login depends on process.env, so it must be imported after the CLI
  // preAction hook has loaded the configured env files.
  const { getCredentialsFromEnv } = await import("./features/login.js");
  let credentials = getCredentialsFromEnv();
  if (!credentials) {
    const shouldLogin = await confirm({
      message:
        "No NotCMS credentials found. Log in via browser to set them up now?",
      default: true,
    });
    if (shouldLogin) {
      const result = await authenticate();
      credentials = result.credentials;
      printLoginSuccess(result, false);
    } else {
      console.log(
        boxen(
          dedent`
          You can log in later with:

            ${chalk.blue("$ npx notcms login")}

          Or set ${chalk.yellow("NOTCMS_SECRET_KEY")} and ${chalk.yellow("NOTCMS_WORKSPACE_ID")} in your env file manually.
          `,
          {
            padding: 1,
            title: "[ Info ]",
            borderColor: "blue",
            borderStyle: "round",
          }
        )
      );
    }
  }

  const { offerSkills } = await import("./features/skills.js");
  await offerSkills();

  if (credentials) {
    const { ensureNotcmsDependency } = await import("./features/dependency.js");
    const dependencySetup = await ensureNotcmsDependency();
    console.log(
      "Check for schema drift in pull requests and on a schedule with npx notcms pull --check: https://docs.notcms.com/en/cli-commands/schema-ci"
    );
    const { fetchSchemaResponse } = await import("./features/schema.js");
    const { promptDatabaseSelection } = await import(
      "./features/database-selection.js"
    );
    const schemaResponse = await fetchSchemaResponse(credentials);
    await dumpConfig("notcms.config.json", {
      ...config,
      databases: await promptDatabaseSelection(
        schemaResponse.schema,
        config.databases
      ),
    });
    await runPull({ credentials, schemaResponse });
    if (dependencySetup.status === "manual") {
      printManualDependencyGuidance(dependencySetup);
    }
  }
}

/**
 * Log in to NotCMS via browser and save the returned credentials.
 */
export async function login(options: { write?: string } = {}) {
  const result = await authenticate(options.write);
  printLoginSuccess(result, true);
}

/**
 * Pull the current workspace schema, optionally checking without writing.
 */
export async function pull(options: { check?: boolean } = {}) {
  await runPull({ check: options.check });
}

/**
 * Find the file name of a framework config such as `next.config.ts`.
 */
function findFrameworkConfig(framework: "next" | "astro") {
  const ext = [".js", ".ts", ".mjs", ".cjs", ".mts"];
  return ext
    .map((extension) => `${framework}.config${extension}`)
    .find((name) => existsSync(path.resolve(process.cwd(), name)));
}

function printNextProjectGuidance(configFile: string) {
  console.log(
    boxen(
      dedent`
      Next.js project detected.

      If you use next/image with images from NotCMS,
      add this to the config object in ${chalk.blue(configFile)}:

      ${boxen(
        dedent`
        images: {
          remotePatterns: [
            {
              protocol: "https",
              hostname: "api.notcms.com",
              pathname: "/v1/**",
            },
          ],
        },
        `,
        { padding: 1, borderColor: "gray", borderStyle: "round" }
      )}
      `,
      {
        padding: 1,
        title: "[ Info ]",
        borderColor: "blue",
        borderStyle: "round",
      }
    )
  );
}

/**
 * Tell whether an Astro config already loads an env file into process.env.
 */
async function loadsEnvFile(configFile: string) {
  const source = await readFile(
    path.resolve(process.cwd(), configFile),
    "utf8"
  );
  return /\bloadEnv(File)?\(/.test(source);
}

function printAstroProjectGuidance(configFile: string) {
  console.log(
    boxen(
      dedent`
      Astro project detected.

      ${chalk.blue("astro dev")} does not pass .env.local to the NotCMS client.
      Add these lines to ${chalk.blue(configFile)}:

      ${boxen(
        dedent`
        import { existsSync } from "node:fs";

        if (existsSync(".env.local")) process.loadEnvFile(".env.local");
        `,
        { padding: 1, borderColor: "gray", borderStyle: "round" }
      )}
      `,
      {
        padding: 1,
        title: "[ Info ]",
        borderColor: "blue",
        borderStyle: "round",
      }
    )
  );
}

async function authenticate(write?: string): Promise<LoginResult> {
  // NOTE: login depends on process.env, so it must be imported after the CLI
  // preAction hook has loaded the configured env files.
  const { loginViaBrowser, saveCredentials } = await import(
    "./features/login.js"
  );
  const credentials = await loginViaBrowser();
  const savedPath = await saveCredentials(credentials, write);

  return { credentials, savedPath };
}

function printLoginSuccess(result: LoginResult, showPullHint: boolean) {
  const message = showPullHint
    ? dedent`
      Logged in to NotCMS.

      ${chalk.yellow("NOTCMS_SECRET_KEY")} and ${chalk.yellow("NOTCMS_WORKSPACE_ID")} are saved to ${chalk.blue(result.savedPath)}.

      Next, pull your schema:

        ${chalk.blue("$ npx notcms pull")}
    `
    : dedent`
      Logged in to NotCMS.

      ${chalk.yellow("NOTCMS_SECRET_KEY")} and ${chalk.yellow("NOTCMS_WORKSPACE_ID")} are saved to ${chalk.blue(result.savedPath)}.
    `;
  console.log(
    boxen(message, {
      padding: 1,
      title: "[ Success ]",
      borderColor: "green",
      borderStyle: "round",
    })
  );
}

function printManualDependencyGuidance(
  result: Extract<DependencySetupResult, { status: "manual" }>
) {
  if (!("command" in result)) {
    console.log(
      boxen(
        dedent`
          The schema was generated, but NotCMS could not safely choose a package manager.

          ${result.error}

          Fix the package manager configuration, then install ${chalk.yellow("notcms")} as a direct project dependency.
        `,
        {
          padding: 1,
          title: "[ Action required ]",
          borderColor: "yellow",
          borderStyle: "round",
        }
      )
    );
    return;
  }

  const reason =
    result.reason === "failed"
      ? dedent`
          Automatic installation failed:
          ${result.error ?? "Unknown package manager error"}
        `
      : result.reason === "declined"
        ? "Automatic installation was declined."
        : "Automatic installation was skipped in this non-interactive session.";
  const dependencyState =
    result.verificationRequired === "target-pnp"
      ? `The schema was generated, but this Yarn PnP project's ${chalk.yellow("notcms")} resolution has not been verified.`
      : `The schema was generated, but the project still needs the ${chalk.yellow("notcms")} package before it can run the first query.`;
  console.log(
    boxen(
      dedent`
        ${dependencyState}

        ${reason}

        Install it manually with:

          ${chalk.blue(`$ ${result.command}`)}
      `,
      {
        padding: 1,
        title: "[ Action required ]",
        borderColor: "yellow",
        borderStyle: "round",
      }
    )
  );
}

async function runPull(options: PullSchemaOptions = {}) {
  // NOTE: pullSchema depends on process.env for both the API host and optional
  // credentials, so it must be imported after the preAction hook has run.
  const { pullSchema } = await import("./features/pull.js");
  const result = await pullSchema(options);
  printPullResult(result);
}

function printPullResult(result: PullSchemaResult) {
  printUnsupportedProperties(result.unsupportedProperties);
  if (result.status !== "up-to-date") {
    const summary = result.summary;
    if (summary.status === "compared") {
      console.log(
        summary.changes.length > 0
          ? summary.changes.join("\n")
          : "No schema changes detected."
      );
    } else if (summary.status === "missing") {
      console.log("No previous schema file; this is the first pull.");
    } else {
      console.log(
        "Schema change summary unavailable: the previous file is not a supported schema literal. Review the file diff."
      );
    }
  }
  if (result.status === "stale") {
    const reason = result.reason === "missing" ? "missing" : "out of date";
    console.log(
      boxen(
        dedent`
          Schema at ${chalk.blue(result.schemaPath)} is ${reason}.

          Run the following to update it:

            ${chalk.blue("$ npx notcms pull")}

          Review the changes and commit the updated schema file.
        `,
        {
          padding: 1,
          title: "[ Check Failed ]",
          borderColor: "red",
          borderStyle: "round",
        }
      )
    );
    process.exitCode = 1;
    return;
  }

  if (result.status === "up-to-date") {
    console.log(
      boxen(dedent`Schema at ${chalk.blue(result.schemaPath)} is up to date.`, {
        padding: 1,
        title: "[ Success ]",
        borderColor: "green",
        borderStyle: "round",
      })
    );
    return;
  }

  console.log(
    boxen(
      dedent`
      Schema pulled successfully and saved to ${chalk.blue(result.schemaPath)}.
      `,
      {
        padding: 1,
        title: "[ Success ]",
        borderColor: "green",
        borderStyle: "round",
      }
    )
  );

  printFirstQuery(result);
}

function printUnsupportedProperties(
  properties: PullSchemaResult["unsupportedProperties"]
) {
  if (properties.length === 0) return;
  const format = ({
    database,
    property,
    type,
  }: PullSchemaResult["unsupportedProperties"][number]) =>
    `  - ${database}.${property} (${chalk.yellow(type)})`;
  const undelivered = properties.filter((p) => p.reason === "undelivered");
  const unknown = properties.filter((p) => p.reason === "unknown");
  const sections: string[] = [];
  if (undelivered.length > 0) {
    sections.push(
      [
        "NotCMS does not deliver values for these Notion property types,",
        "so they were left out of the generated schema:",
        "",
        ...undelivered.map(format),
      ].join("\n")
    );
  }
  if (unknown.length > 0) {
    sections.push(
      [
        "These properties use types this notcms version does not know,",
        "so they were left out of the generated schema:",
        "",
        ...unknown.map(format),
        "",
        "Update notcms to pick up support for newer property types.",
      ].join("\n")
    );
  }
  sections.push("Other databases and properties are available as usual.");
  console.warn(
    boxen(sections.join("\n\n"), {
      padding: 1,
      title: "[ Unsupported properties ]",
      borderColor: "yellow",
      borderStyle: "round",
    })
  );
}

function printFirstQuery(
  result: Extract<PullSchemaResult, { status: "written" }>
) {
  if (result.firstDatabaseName === null) {
    console.log(
      boxen(
        dedent`
          No databases are available in this workspace yet.

          Add a database in the dashboard and wait for its first sync:

            ${chalk.blue(DASHBOARD_URL)}

          Then run:

            ${chalk.blue("$ npx notcms pull")}
        `,
        {
          padding: 1,
          title: "[ Next step ]",
          borderColor: "blue",
          borderStyle: "round",
        }
      )
    );
    return;
  }

  const databaseName = JSON.stringify(result.firstDatabaseName);
  console.log(
    boxen(
      dedent`
        Try your first query using the ${chalk.blue("nc")} exported from ${chalk.blue(result.schemaPath)}:

          ${chalk.blue(`const [pages, error] = await nc.query[${databaseName}].list();`)}
          ${chalk.blue("if (error) throw error;")}
          ${chalk.blue("console.log(pages);")}

        Then show your pages on a site:

          ${chalk.blue(getDisplayGuideUrl())}
      `,
      {
        padding: 1,
        title: "[ Next step ]",
        borderColor: "blue",
        borderStyle: "round",
      }
    )
  );
}

/**
 * Link to the guide that builds list and article pages for this project.
 */
function getDisplayGuideUrl() {
  if (findFrameworkConfig("next")) {
    return "https://docs.notcms.com/en/examples/nextjs";
  }
  if (findFrameworkConfig("astro")) {
    return "https://docs.notcms.com/en/examples/astro";
  }
  return "https://docs.notcms.com/en/quickstart";
}
