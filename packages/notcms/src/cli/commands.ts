import { existsSync } from "node:fs";
import path from "node:path";
import { confirm, input } from "@inquirer/prompts";
import boxen from "boxen";
import chalk from "chalk";
import dedent from "dedent";
import { dumpConfig } from "./features/config.js";
import type { DependencySetupResult } from "./features/dependency.js";
import type { ImportMarkdownReport } from "./features/markdown/index.js";
import type { PullSchemaOptions, PullSchemaResult } from "./features/pull.js";
import type { ImportWordPressReport } from "./features/wordpress/index.js";
import type { Config, Credentials } from "./types.js";

type LoginResult = {
  credentials: Credentials;
  savedPath: string;
};

/**
 * Initialize NotCMS from project config through the first schema pull.
 */
export async function init() {
  const config: Config = {
    schema: await input({
      message: "Enter the path to save the schema",
      default: "src/notcms/schema.ts",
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

  if (isNextProject()) {
    printNextProjectGuidance();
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

  if (credentials) {
    const { ensureNotcmsDependency } = await import("./features/dependency.js");
    const dependencySetup = await ensureNotcmsDependency();
    console.log(
      "Check for schema drift in pull requests and on a schedule with npx notcms pull --check: https://docs.notcms.com/en/cli-commands/schema-ci"
    );
    await runPull({ credentials });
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
 * Import WordPress export files into a Notion database.
 */
export async function importWordPress(
  files: string[],
  options: {
    dryRun?: boolean;
    parent?: string;
    database?: string;
    title: string;
    postTypes: string;
    images: boolean;
    path: string;
    pagePath: string;
    out: string;
  }
) {
  const { importWordPress: run } = await import(
    "./features/wordpress/index.js"
  );
  const report = await run({
    ...options,
    files,
    postTypes: options.postTypes.split(",").map((type) => type.trim()),
    onProgress: (message) => console.log(message),
  });
  printWordPressReport(report, options.out);
  if (report.failed.length > 0) process.exitCode = 1;
}

/**
 * Import a directory of Markdown files into a Notion database.
 */
export async function importMarkdown(
  directory: string,
  options: {
    dryRun?: boolean;
    parent?: string;
    database?: string;
    title: string;
    assets: string;
    siteUrl?: string;
    path: string;
    out: string;
  }
) {
  const { importMarkdown: run } = await import("./features/markdown/index.js");
  const report = await run({
    ...options,
    directory,
    onProgress: (message) => console.log(message),
  });
  printMarkdownReport(report, options.out);
  if (report.failed.length > 0) process.exitCode = 1;
}

function isNextProject() {
  const ext = [".js", ".ts", ".mjs", ".cjs"];
  return ext.some((extension) =>
    existsSync(path.resolve(process.cwd(), `next.config${extension}`))
  );
}

function printNextProjectGuidance() {
  console.log(
    boxen(
      dedent`
      Next.js project detected.

      In order to use next/image with NotCMS,
      add the following to your next.config.(js|ts):

      ${boxen(
        dedent`
        module.exports = {
          images: {
            remotePatterns: [
              {
                protocol: 'https',
                hostname: 'api.notcms.com',
                port: '',
                pathname: '/v1/**',
              },
            ],
          },
        }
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

function printWordPressReport(report: ImportWordPressReport, out: string) {
  const { comments, postTypes, taxonomies } = report.notImported;
  const skipped = [
    ...Object.entries(postTypes).map(([type, count]) => `${type} (${count})`),
    ...taxonomies.map((taxonomy) => `taxonomy ${taxonomy}`),
    ...(comments > 0 ? [`comments (${comments})`] : []),
  ];
  printImportReport(report, {
    summary: [
      `Posts and pages: ${report.posts} (${report.published} published)`,
      `Images: ${report.images}`,
    ],
    details: [
      `Redirects from old URLs: ${report.redirects}`,
      ...(skipped.length > 0 ? [`Not imported: ${skipped.join(", ")}`] : []),
      "",
      `Details: ${path.join(out, "report.json")}, ${path.join(out, "redirects.json")}`,
    ],
  });
}

function printMarkdownReport(report: ImportMarkdownReport, out: string) {
  const { fields, mdxFiles } = report.notImported;
  const skipped = [
    ...fields.map((field) => `front matter ${field}`),
    ...(mdxFiles.length > 0 ? [`MDX files (${mdxFiles.length})`] : []),
  ];
  printImportReport(report, {
    summary: [
      `Markdown files: ${report.files} (${report.published} published)`,
      `Images: ${report.images}`,
      "Properties:",
      ...Object.entries(report.properties).map(
        ([name, type]) => `  ${name}: ${type}`
      ),
      // A dry run also finds files that cannot be read.
      ...(report.dryRun ? [`Failed: ${report.failed.length}`] : []),
    ],
    details: [
      ...(skipped.length > 0 ? [`Not imported: ${skipped.join(", ")}`] : []),
      "",
      `Details: ${path.join(out, "report.json")}`,
    ],
  });
}

function printImportReport(
  report: Pick<
    ImportWordPressReport,
    "alreadyImported" | "databaseId" | "dryRun" | "imported"
  > & { failed: unknown[]; warnings: unknown[] },
  { details, summary }: { details: string[]; summary: string[] }
) {
  const failed = report.failed.length > 0;
  const lines = [
    ...summary,
    ...(report.dryRun
      ? []
      : [
          `Imported now: ${report.imported}`,
          `Already imported: ${report.alreadyImported}`,
          `Failed: ${report.failed.length}`,
        ]),
    `Items to check: ${report.warnings.length}`,
    ...details,
    "",
  ];
  if (report.dryRun) {
    lines.push("Nothing was written to Notion.");
  } else if (failed) {
    lines.push(
      "Run the command again to retry only the failed posts, with this in place of --parent:",
      `  --database ${report.databaseId}`
    );
  } else {
    lines.push(
      `Next, add the Notion database in ${chalk.blue("https://dash.notcms.com")}, sync it, and run:`,
      "",
      `  ${chalk.blue("$ npx notcms pull")}`
    );
  }
  console.log(
    boxen(lines.join("\n"), {
      padding: 1,
      title: failed
        ? "[ Import incomplete ]"
        : report.dryRun
          ? "[ Dry run ]"
          : "[ Success ]",
      borderColor: failed ? "yellow" : report.dryRun ? "blue" : "green",
      borderStyle: "round",
    })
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

          Add and sync a database in the dashboard, then run:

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
