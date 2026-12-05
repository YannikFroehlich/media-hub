/**
 * Cloudflare Pages Function that proxies Google autocomplete suggestions so Media Hub's
 * browser frontend can query them same-origin without CORS errors or weakening its CSP.
 */
export async function onRequestGet({ request }) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get('q') ?? '').trim().slice(0, 120);
  const rawLang = (searchParams.get('hl') ?? 'de').toLowerCase();
  const hl = /^[a-z]{2}$/.test(rawLang) ? rawLang : 'de';

  if (!query) {
    return jsonResponse([]);
  }

  const upstream =
    'https://suggestqueries.google.com/complete/search?client=chrome&ie=utf-8&oe=utf-8' +
    `&hl=${hl}&q=${encodeURIComponent(query)}`;

  try {
    const response = await fetch(upstream, {
      headers: { 'User-Agent': 'MediaHub/1.0' },
    });
    if (!response.ok) return jsonResponse([]);
    const payload = await response.json();
    const rawList = Array.isArray(payload) && Array.isArray(payload[1]) ? payload[1] : [];
    const suggestions = rawList
      .filter((item) => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 8);
    return jsonResponse(suggestions, 300);
  } catch {
    return jsonResponse([]);
  }
}

function jsonResponse(data, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge > 0 ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}
