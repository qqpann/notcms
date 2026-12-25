import { en } from "./en";
import { ja } from "./ja";

/**
 * The site's name, language, and labels. Edit en.ts or ja.ts, then keep the
 * one you need: `export const site = ja;`
 */
export const site = import.meta.env.PUBLIC_SITE_LANG === "ja" ? ja : en;
