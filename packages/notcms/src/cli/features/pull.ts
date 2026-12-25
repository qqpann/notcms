import { promises as fs } from "node:fs";
import path from "node:path";
import type { Schema } from "../../types.js";
import type { Credentials } from "../types.js";
import { loadConfig } from "./config.js";
import { selectDatabases } from "./database-selection.js";
import {
  type FetchedSchemaResponse,
  fetchSchemaResponse,
  type UnsupportedProperty,
} from "./schema.js";
import {
  diffSchemas,
  parseGeneratedSchema,
  type SchemaChange,
  type SchemaSummary,
  summarizeSchema,
} from "./schema-diff.js";

export type PullSchemaOptions = {
  check?: boolean;
  credentials?: Credentials;
  /** A response that was already fetched, to use instead of a new request. */
  schemaResponse?: FetchedSchemaResponse;
};

type WrittenSchemaResult = {
  unsupportedProperties: UnsupportedProperty[];
  status: "written";
  schemaPath: string;
  firstDatabaseName: string | null;
  summary: SchemaSummary;
  schemaChanges: SchemaChange[] | null;
};

type UpToDateSchemaResult = {
  unsupportedProperties: UnsupportedProperty[];
  status: "up-to-date";
  schemaPath: string;
  firstDatabaseName: string | null;
};

type StaleSchemaResult = {
  unsupportedProperties: UnsupportedProperty[];
  status: "stale";
  schemaPath: string;
  reason: "missing" | "out-of-date";
  summary: SchemaSummary;
};

export type PullSchemaResult =
  | WrittenSchemaResult
  | UpToDateSchemaResult
  | StaleSchemaResult;

/**
 * Fetch the workspace schema, keep the databases selected in the config, and
 * either write it locally or compare it with the existing file. Newly minted
 * credentials can be passed directly; normal
 * `pull` calls continue to use credentials loaded into the environment.
 */
export async function pullSchema(
  options: PullSchemaOptions = {}
): Promise<PullSchemaResult> {
  const config = await loadConfig("notcms.config.json");
  const schemaPath = config.schema;
  const absoluteSchemaPath = path.resolve(schemaPath);
  const existing = await fs
    .readFile(absoluteSchemaPath, "utf-8")
    .catch((error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return null;
      throw error;
    });
  const previous = existing === null ? null : parseGeneratedSchema(existing);
  const workspaceSchema =
    options.schemaResponse ?? (await fetchSchemaResponse(options.credentials));
  const schemaResponse = config.databases
    ? selectDatabases(workspaceSchema, config.databases, previous)
    : workspaceSchema;
  const schema = schemaResponse.schema;
  const unsupportedProperties = schemaResponse.unsupportedProperties;
  const content = createSchemaModule(schema);
  const firstDatabaseName =
    schemaResponse.onboardingDatabaseName === undefined
      ? (Object.keys(schema)[0] ?? null)
      : schemaResponse.onboardingDatabaseName;
  const summary = summarizeSchema(existing, schema);

  if (options.check) {
    if (summary.status === "compared" && summary.changes.length === 0) {
      return {
        status: "up-to-date",
        schemaPath,
        firstDatabaseName,
        unsupportedProperties,
      };
    }
    return {
      status: "stale",
      schemaPath,
      reason: existing === null ? "missing" : "out-of-date",
      summary,
      unsupportedProperties,
    };
  }

  await fs.mkdir(path.dirname(absoluteSchemaPath), { recursive: true });
  await fs.writeFile(absoluteSchemaPath, content);

  const schemaChanges =
    previous === null ? null : diffSchemas(previous, schema);
  return {
    status: "written",
    schemaPath,
    firstDatabaseName,
    summary,
    schemaChanges,
    unsupportedProperties,
  };
}

function createSchemaModule(schema: Schema): string {
  // The schema JSON has a different indentation level from the imports, so a
  // template literal is clearer than dedenting the generated module.
  return `
import { Client } from "notcms";
import type { Schema } from "notcms";

export const schema = ${serializeSchemaAsObjectLiteral(schema)} as const satisfies Schema;
export const nc = new Client({ schema });
  `.trim();
}

/**
 * JSON is almost a valid TypeScript object literal, except that a `__proto__`
 * property followed by `:` changes an object's prototype instead of defining
 * an own property. Computed syntax preserves the exact database/property name
 * while retaining the generated schema's literal types.
 */
function serializeSchemaAsObjectLiteral(schema: Schema): string {
  return JSON.stringify(schema, null, 2).replace(
    /^(\s*)"__proto__":/gm,
    '$1["__proto__"]:'
  );
}
