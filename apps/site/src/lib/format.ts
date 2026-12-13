import type { Item } from './api';
export const price = (i: Item) =>
  i.price_xaf > 0 ? `${String(i.price_xaf).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA${i.listing_type === 'location' ? '/mois' : ''}` : 'Sur devis';
export const availability = (i: Item, today = new Date().toISOString().slice(0, 10)) => {
  if (!i.available) return 'Indisponible';
  const d = i.attributes.disponible_le;
  return d && d > today ? `Disponible à partir du ${d.split('-').reverse().join('/')}` : 'Disponible maintenant';
};
export const OPTION_LABEL: Record<string, string> = { parking: 'Parking', eau: 'Eau', electricite: 'Électricité', securite: 'Sécurité' };
export const TYPE_LABEL: Record<string, string> = { studio: 'Studio', appartement: 'Appartement' };
/** WebP redimensionné (480 px sur téléphone, 960 px sinon). */
export const imgAttrs = (src: string) => ({ src: `${src}?f=webp&w=960`, srcset: `${src}?f=webp&w=480 480w, ${src}?f=webp&w=960 960w`, sizes: '(max-width: 600px) 100vw, 480px' });
