export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Proxy /api/* → api.moftal.com
    // Permet de servir le manifest PWA en same-origin → Chrome déclenche beforeinstallprompt
    if (url.pathname.startsWith('/api/')) {
      const apiUrl = `https://api.moftal.com${url.pathname}${url.search}`;
      try {
        const apiResponse = await fetch(apiUrl, {
          method: request.method,
          headers: request.headers,
          body: ['GET', 'HEAD'].includes(request.method) ? null : request.body,
          redirect: 'follow',
        });
        return apiResponse;
      } catch (err) {
        return new Response(
          JSON.stringify({ success: false, message: 'Serveur temporairement indisponible. Réessayez dans quelques secondes.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } }
        );
      }
    }

    // Plan du site à son adresse habituelle (écrit par le serveur, toujours à jour)
    if (url.pathname === '/sitemap.xml') {
      return fetch('https://api.moftal.com/api/sitemap.xml').catch(() => new Response('Plan du site indisponible.', { status: 503 }));
    }

    // Tout le reste → assets statiques (SPA React/Vite dans dist/)
    try {
      const assetResponse = await env.ASSETS.fetch(request);
      const page = applyCacheHeaders(assetResponse, url.pathname);
      return request.method === 'GET' ? await nommerVitrine(page, url.pathname) : page;
    } catch (err) {
      return new Response('Page non trouvée', { status: 404 });
    }
  },
};

// Site vitrine d'un établissement (/clinique/CODE…) : son nom est écrit dans la page
// dès l'envoi, pour les moteurs de recherche et l'aperçu d'un lien partagé (qui ne
// lancent pas le site). Mêmes chemins que src/utils/gestionVitrines.ts.
const VITRINE = /^\/(clinique|ecole|mosquee|reseau-vitrine|madrasa|commerce|entreprise|ngo|journaliste|scientifique|fournisseur|securite|immobilier|restaurant|transport|mairie|vendeur|producteur|beaute-vitrine|artisan|juridique-vitrine|imam)\/([A-Za-z0-9_-]{3,80})\/?$/;

async function nommerVitrine(page, pathname) {
  const vitrine = pathname.match(VITRINE);
  if (!vitrine || !page.headers.get('content-type')?.includes('text/html')) return page;
  let nom;
  try {
    // 1,5 s au plus : la page s'affiche toujours, même si le serveur est lent
    const r = await fetch(`https://api.moftal.com/api/professionals/pro-manifest/by-tenant/${vitrine[2]}`, {
      signal: AbortSignal.timeout(1500), cf: { cacheTtl: 3600, cacheEverything: true },
    });
    nom = r.ok ? (await r.json()).name : null;
  } catch { return page; }
  if (!nom || nom === vitrine[2]) return page;
  const titre = `${nom} — Moftal`;
  const description = `${nom} sur Moftal : informations, services et prise de contact.`;
  const adresse = `https://moftal.com/${vitrine[1]}/${vitrine[2]}`;
  const contenu = (valeur) => ({ element: (e) => { e.setAttribute('content', valeur); } });
  return new HTMLRewriter()
    .on('title', { element: (e) => { e.setInnerContent(titre); } })
    .on('meta[name="description"]', contenu(description))
    .on('meta[property="og:title"]', contenu(titre))
    .on('meta[property="og:description"]', contenu(description))
    .on('head', { element: (e) => { e.append(`<link rel="canonical" href="${adresse}" />`, { html: true }); } })
    .transform(page);
}

// Le fichier public/_headers (convention Cloudflare Pages) n'est pas forcément
// respecté par le binding [assets] de Cloudflare Workers utilisé ici — donc on
// fixe les en-têtes de cache nous-mêmes, dans le code, pour être sûr que
// index.html et le service worker ne restent jamais bloqués en cache (sinon un
// visiteur peut voir une ancienne version du site même après un déploiement
// réussi). Les fichiers avec un hash dans leur nom (assets/*) restent
// immuables : leur contenu ne change jamais sans que le nom change aussi.
function applyCacheHeaders(response, pathname) {
  const isHtml = response.headers.get('content-type')?.includes('text/html');
  const isServiceWorker = pathname === '/sw.js';
  const isManifest = pathname.endsWith('.webmanifest');

  if (!isHtml && !isServiceWorker && !isManifest) return response;

  const headers = new Headers(response.headers);
  if (isHtml || isServiceWorker) {
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  } else if (isManifest) {
    headers.set('Cache-Control', 'public, max-age=3600');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
