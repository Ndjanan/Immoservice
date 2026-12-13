// CONFIG CLIENT — valeurs par défaut ; surchargées par clients/<slug>/site.config.ts
export type ClientSiteConfig = {
  businessName: string; slug: string; tagline: string; description: string;
  primaryColor: string; secondaryColor: string;
  /** Couleur du texte posé sur la couleur principale. Vide = choisi selon la luminance. */
  onPrimary: string;
  fontFamily: string;
  websiteUrl: string; whatsappNumber: string; phoneDisplay: string; email: string; city: string; address: string;
  hours: string; logo: string; demoNotice: boolean;
};
const defaultClient: ClientSiteConfig = {
  businessName: 'Immoservice', slug: 'immoservice',
  tagline: 'Logement et services techniques à Douala',
  description: 'Location de studios et appartements à Logpom et Logbessou. Électricité bâtiment, photovoltaïque et maintenance à Douala.',
  primaryColor: '#0F5C4A', secondaryColor: '#0B4437', onPrimary: '#FFFFFF', fontFamily: 'Plus Jakarta Sans Variable',
  websiteUrl: process.env.SITE_URL || 'http://localhost:4321',
  whatsappNumber: '237600000000', phoneDisplay: '+237 6 00 00 00 00',
  email: '', city: 'Douala', address: 'Douala, Cameroun', hours: 'Horaires à confirmer', logo: '', demoNotice: true,
};

/**
 * Un client = un dossier `clients/<slug>/` (site.config.ts, theme.css, public/). Le site est construit pour UN client :
 *   CLIENT_SLUG=mon-client npm run build      (npm run deploy-client le fait pour vous)
 * Sans CLIENT_SLUG : configuration de démonstration ci-dessus.
 */
const overrides = import.meta.glob('../../../../clients/*/site.config.ts', { eager: true }) as Record<string, { default: Partial<ClientSiteConfig> }>;
export const clientSlug = process.env.CLIENT_SLUG || '';
function resolve(): ClientSiteConfig {
  if (!clientSlug) return defaultClient;
  const key = Object.keys(overrides).find((k) => k.includes(`/clients/${clientSlug}/site.config.ts`));
  if (!key) throw new Error(`[site] CLIENT_SLUG="${clientSlug}" mais clients/${clientSlug}/site.config.ts est introuvable (npm run new-client le crée).`);
  return { ...defaultClient, ...overrides[key]!.default };
}
export const client: ClientSiteConfig = resolve();

/** CSS propre au client (clients/<slug>/theme.css), injecté après la feuille de style du modèle. */
const themes = import.meta.glob('../../../../clients/*/theme.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const clientThemeCss: string = (clientSlug && Object.entries(themes).find(([k]) => k.includes(`/clients/${clientSlug}/theme.css`))?.[1]) || '';

/** Couleur de texte lisible (noir ou blanc) sur une couleur de fond donnée, selon sa luminance (WCAG). */
export function onColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#14110F';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.3 ? '#14110F' : '#FFFFFF';
}
