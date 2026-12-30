export type Config = {
  schema: string;
  /**
   * IDs of the databases to generate. IDs, not names, so that renaming a
   * database in Notion keeps it selected. Every database when omitted.
   */
  databases?: string[];
};

export type Credentials = {
  secretKey: string;
  workspaceId: string;
};

export function isDatabaseSelection(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((id) => typeof id === "string")
  );
}
