import { checkbox } from "@inquirer/prompts";
import chalk from "chalk";
import type { Schema } from "../../types.js";
import type { FetchedSchemaResponse } from "./schema.js";
import { isInteractiveTerminal } from "./terminal.js";

/**
 * Ask which databases to generate, and return their IDs, or undefined for
 * every database. Returns `current` when there is nothing to choose or nobody
 * to ask.
 */
export async function promptDatabaseSelection(
  schema: Schema,
  current?: string[]
): Promise<string[] | undefined> {
  const databases = Object.entries(schema);
  const hasChoice = databases.length > 1 || current !== undefined;
  if (databases.length === 0 || !hasChoice || !isInteractiveTerminal()) {
    return current;
  }

  const selected = await checkbox({
    message: "Select databases (all = also include databases added later)",
    choices: databases.map(([name, { id }]) => ({
      name,
      value: id,
      checked: current?.includes(id) ?? true,
    })),
    required: true,
  });
  return selected.length === databases.length ? undefined : selected;
}

/**
 * Keep only the databases with the given IDs. Throws when one of them is not
 * in the workspace schema, so that a removed database or credentials for
 * another workspace never silently drop databases from the generated file.
 */
export function selectDatabases(
  response: FetchedSchemaResponse,
  ids: readonly string[],
  previousSchema: Schema | null
): FetchedSchemaResponse {
  const databases = Object.entries(response.schema);
  const missing = ids.filter((id) => !databases.some(([, db]) => db.id === id));
  if (missing.length > 0) {
    throw missingDatabasesError(missing, databases, previousSchema);
  }

  const selected = databases.filter(([, { id }]) => ids.includes(id));
  const names = new Set(selected.map(([name]) => name));
  const { onboardingDatabaseName, ...rest } = response;
  return {
    ...rest,
    schema: Object.fromEntries(selected),
    unsupportedProperties: response.unsupportedProperties.filter(
      ({ database }) => names.has(database)
    ),
    ...(typeof onboardingDatabaseName === "string" &&
    names.has(onboardingDatabaseName)
      ? { onboardingDatabaseName }
      : {}),
  };
}

function missingDatabasesError(
  missing: string[],
  available: [string, Schema[string]][],
  previousSchema: Schema | null
): Error {
  const previousNames = new Map(
    Object.entries(previousSchema ?? {}).map(([name, { id }]) => [id, name])
  );
  const describe = (id: string, name?: string) =>
    name === undefined ? `  - ${id}` : `  - ${name} (${id})`;
  // Keep each line short: boxen wraps long lines and drops their indentation.
  return new Error(
    [
      "Some databases selected in notcms.config.json are not available:",
      "",
      ...missing.map((id) => describe(id, previousNames.get(id))),
      "",
      chalk.bold("Available databases:"),
      ...(available.length > 0
        ? available.map(([name, { id }]) => describe(id, name))
        : ["  (none)"]),
      "",
      chalk.bold("Suggested action:"),
      "  Check that NOTCMS_WORKSPACE_ID is the workspace you expect.",
      "  A database added just now appears after its first sync.",
      '  If a database was removed, delete its ID from "databases", or',
      "  select the databases again:",
      `    ${chalk.blue("$ npx notcms init")}`,
    ].join("\n")
  );
}
