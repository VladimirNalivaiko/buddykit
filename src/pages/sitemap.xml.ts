import type { APIRoute } from 'astro';
import { allTools, resources, toolHref } from '../data/catalog';

export const GET: APIRoute = ({ site }) => {
  const paths = ['/', ...resources.map((r) => toolHref(r.section, r.slug)), ...allTools.filter((t) => t.status === 'live').map((t) => toolHref(t.section, t.slug))];
  const urls = paths.map((p) => `<url><loc>${new URL(p, site)}</loc></url>`).join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, {
    headers: { 'Content-Type': 'application/xml' },
  });
};
