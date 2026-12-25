/** Markdown files are imported as text; see tsup.config.ts and vite.config.ts. */
declare module "*.md" {
  const text: string;
  export default text;
}
