import { config } from "@dotenvx/dotenvx";
import chalk from "chalk";
import { Command, Option } from "commander";
import {
  importMarkdown,
  importWordPress,
  init,
  login,
  pull,
} from "./commands.js";

const DEFAULT_ENV_FILES = [".env", ".env.local", ".dev.vars"];

const CLI_DOCS_URL = "https://docs.notcms.com/en/cli-commands/init";

const NOTION_TOKEN_HELP = [
  "",
  "Credentials:",
  "  NOTION_TOKEN is read from the environment or the env files. Create a",
  "  personal access token at https://www.notion.so/developers/tokens.",
  "  It is not needed with --dry-run.",
].join("\n");

/**
 * Build the `notcms` command line program without parsing any arguments.
 */
export function createProgram(version: string): Command {
  const program = new Command("notcms");
  program
    .description(
      "Set up NotCMS in a project and generate a typed client for your Notion databases"
    )
    .version(version, "-v, --version")
    .showHelpAfterError()
    // Subcommands copy these settings when they are created, so configure
    // them before adding the commands. `notcms pull --help` then lists --env.
    .configureHelp({ showGlobalOptions: true })
    .configureOutput({
      outputError: (str, write) => write(chalk.red(str)),
    });

  program.addOption(
    new Option("-e, --env <PATH>", "Comma-separated environment file paths")
      .argParser((option) => option.split(","))
      .default(DEFAULT_ENV_FILES, DEFAULT_ENV_FILES.join(","))
  );
  program.addHelpText(
    "after",
    [
      "",
      "Credentials:",
      "  Commands read NOTCMS_SECRET_KEY and NOTCMS_WORKSPACE_ID from the",
      "  environment or the env files. Set both in CI, containers, and remote",
      "  sessions so that no browser login is needed.",
      "",
      `Docs: ${CLI_DOCS_URL}`,
    ].join("\n")
  );

  // Load env before any command action
  program.hook("preAction", (thisCommand) => {
    const options = thisCommand.opts<{ env: string[] }>();
    // Most projects have only some of the default files, so a missing default
    // file is expected and must not look like an error. A file named with
    // --env is expected to exist, so keep reporting it when it is missing.
    const isDefaultEnv = thisCommand.getOptionValueSource("env") === "default";
    config({
      path: options.env,
      logLevel: "error",
      ...(isDefaultEnv ? { ignore: ["MISSING_ENV_FILE"] } : {}),
    });
  });

  program
    .command("init")
    .description(
      "Create notcms.config.json, log in if needed, and pull the schema for the first time"
    )
    .action(init);
  program
    .command("login")
    .description("Log in to NotCMS via browser and save credentials")
    .option(
      "-w, --write <PATH>",
      "Env file to save credentials to",
      ".env.local"
    )
    .action(login);
  program
    .command("pull")
    .description(
      "Generate the TypeScript schema from the databases registered in NotCMS"
    )
    .option(
      "--check",
      "Check if the local schema is up to date without writing (for CI/CD)"
    )
    .action(pull);
  const importCommand = program
    .command("import")
    .description("Import existing content into a new Notion database");
  importCommand
    .command("markdown")
    .description(
      "Import a directory of Markdown files, with front matter and images, into Notion"
    )
    .argument("<directory>", "Directory of Markdown files (.md)")
    .option("--dry-run", "Check the files without writing to Notion")
    .option(
      "--parent <PAGE>",
      "URL or ID of the Notion page to create the database in"
    )
    .option(
      "--database <DATABASE>",
      "URL or ID of the database of an earlier import to continue"
    )
    .option("--title <TITLE>", "Title of the new Notion database", "Blog")
    .option(
      "--assets <DIR>",
      "Directory with the images of URLs such as /images/a.png",
      "public"
    )
    .option(
      "--site-url <URL>",
      "URL of your site, to keep links between posts and to other pages"
    )
    .option(
      "--path <PATTERN>",
      "Path of a post on your site, used with --site-url",
      "/blog/{slug}"
    )
    .option("--out <DIR>", "Directory for report.json", "markdown-import")
    .addHelpText("after", NOTION_TOKEN_HELP)
    .action(importMarkdown);
  importCommand
    .command("wordpress")
    .description(
      "Import the posts of a WordPress export file (Tools > Export) into Notion"
    )
    .argument("<files...>", "WordPress export files (.xml)")
    .option("--dry-run", "Check the export without writing to Notion")
    .option(
      "--parent <PAGE>",
      "URL or ID of the Notion page to create the database in"
    )
    .option(
      "--database <DATABASE>",
      "URL or ID of the database of an earlier import to continue"
    )
    .option("--title <TITLE>", "Title of the new Notion database", "Blog")
    .option(
      "--post-types <TYPES>",
      "Comma-separated WordPress post types to import",
      "post,page"
    )
    .option("--no-images", "Link to the images on WordPress, without copying")
    .option(
      "--path <PATTERN>",
      "URL of a post on the new site, with {slug}, {id}, or {type}",
      "/blog/{slug}"
    )
    .option(
      "--page-path <PATTERN>",
      "URL of a WordPress page on the new site",
      "/{slug}"
    )
    .option(
      "--out <DIR>",
      "Directory for report.json and redirects.json",
      "wordpress-import"
    )
    .addHelpText("after", NOTION_TOKEN_HELP)
    .action(importWordPress);

  return program;
}
