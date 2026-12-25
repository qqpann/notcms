// Runs the site with the sample pages in demo/content, without an account:
//
//   npm run demo          start the dev server
//   npm run demo:build    write the static site to dist/
//
// DEMO_LANG=ja uses the Japanese pages and labels. Delete demo/, public/demo/,
// and the two scripts in package.json when you no longer need the samples.
import { fileURLToPath } from "node:url";
import { startDemoApi } from "./server.mjs";

const command = process.argv[2] === "build" ? "build" : "dev";
const lang = process.env.DEMO_LANG === "ja" ? "ja" : "en";

// Set before the site's schema is imported, because it creates the client.
process.env.NOTCMS_SECRET_KEY = "demo";
process.env.NOTCMS_WORKSPACE_ID = "demo";
process.env.PUBLIC_SITE_LANG = lang;
const { schema } = await import("../src/notcms/schema.ts");

const api = await startDemoApi({
  schema,
  contentDir: fileURLToPath(new URL(`./content/${lang}/`, import.meta.url)),
});
process.env.NOTCMS_API_HOST = api.host;

const astro = await import("astro");
const root = fileURLToPath(new URL("..", import.meta.url));
if (command === "build") {
  try {
    await astro.build({ root });
  } finally {
    await api.close();
  }
} else {
  await astro.dev({ root });
}
