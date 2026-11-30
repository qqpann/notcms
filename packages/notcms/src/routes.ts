import { host } from "./variables";

// IDs come from callers, often from a route parameter such as a slug, so each
// one is encoded as a single path segment. Without this, an ID that contains
// "/", "?" or "#" requests a different path or adds query parameters.
const segment = encodeURIComponent;

export const routes = {
  pages: (wsId: string, dbId: string): string =>
    host + `/ws/${segment(wsId)}/db/${segment(dbId)}/pages`,
  page: (wsId: string, dbId: string, pageId: string): string =>
    host + `/ws/${segment(wsId)}/db/${segment(dbId)}/pages/${segment(pageId)}`,
};
