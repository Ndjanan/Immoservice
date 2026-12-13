import type { APIRoute } from 'astro';
import { listItems } from '../lib/api';
import { abs } from '../lib/utils';
export const GET: APIRoute = async ({ locals }) => {
  const res = await listItems(locals, { listing_type: 'bien', limit: '50' });
  const urls = ['/', '/biens', '/services-techniques', '/contact', '/confidentialite', ...(res.data ?? []).map((i) => `/biens/${i.slug}`)];
  const body = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${abs(u)}</loc></url>`).join('')}</urlset>`;
  return new Response(body, { status: res.data ? 200 : 503, headers: { 'Content-Type': 'application/xml' } });
};
