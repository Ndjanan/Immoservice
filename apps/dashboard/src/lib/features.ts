/** Fonctions activées pour ce déploiement (variable de build VITE_COMMERCE_ENABLED, issue de wrangler.toml). */
export const COMMERCE: boolean = import.meta.env.VITE_COMMERCE_ENABLED !== "false";
export const IMMO: boolean = import.meta.env.VITE_CATALOG_MODE === "immobilier";
