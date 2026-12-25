/**
 * Makes the dev server read Notion content again on every page load. Astro
 * otherwise keeps the result of getStaticPaths() until a source file changes.
 *
 * @returns {import("astro").AstroIntegration}
 */
export function freshContent() {
  return {
    name: "fresh-content",
    hooks: {
      "astro:server:setup": ({ server }) => {
        server.middlewares.use((request, _response, next) => {
          if (request.headers.accept?.includes("text/html")) {
            const { ssr, prerender } = server.environments;
            ssr?.moduleGraph.invalidateAll();
            prerender?.moduleGraph.invalidateAll();
          }
          next();
        });
      },
    },
  };
}
