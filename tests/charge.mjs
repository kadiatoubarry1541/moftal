#!/usr/bin/env node
// Test de charge sur un serveur de TEST (lecture seulement, rien n'est créé).
//   node tests/charge.mjs http://localhost:5002 100 30     → 100 visiteurs, 30 secondes
// Jamais moftal.com : cela gênerait les vrais visiteurs et userait la base.
const [base = 'http://localhost:5002', visiteurs = '100', secondes = '30'] = process.argv.slice(2);
if (/(^|\.)moftal\.com$/.test(new URL(base).hostname)) { console.error('❌ Pas sur le site en ligne : utilisez un serveur de test.'); process.exit(2); }

const PAGES = ['/api/health', '/api/professionals/approved', '/api/publicites/actives', '/api/sitemap.xml'];
// JETON=… (compte de test) : ajoute une page réservée aux membres
if (process.env.JETON) PAGES.push('/api/exchange/primaire/products');
const durees = []; const statuts = {}; const fin = Date.now() + Number(secondes) * 1000;

async function visiteur(n) {
  // Une adresse par visiteur, comme en vrai (la limite de requêtes compte par adresse)
  const headers = { 'X-Forwarded-For': `41.223.${n >> 8}.${n & 255}` };
  const membre = { ...headers, Authorization: `Bearer ${process.env.JETON}` };
  for (let i = n; Date.now() < fin; i++) {
    const debut = performance.now();
    const page = PAGES[i % PAGES.length];
    const statut = await fetch(base + page, { headers: page.startsWith('/api/exchange') ? membre : headers, signal: AbortSignal.timeout(20000) })
      .then(async (r) => { await r.arrayBuffer(); return r.status; }, () => 'coupé');
    durees.push(performance.now() - debut); statuts[statut] = (statuts[statut] || 0) + 1;
    await new Promise((r) => setTimeout(r, 500 + Math.random() * 1000)); // la personne lit
  }
}
await Promise.all(Array.from({ length: Number(visiteurs) }, (_, n) => visiteur(n)));
durees.sort((a, b) => a - b);
const p = (x) => Math.round(durees[Math.floor((durees.length - 1) * x)]);
const pannes = Object.entries(statuts).filter(([s]) => s !== '200').reduce((t, [, n]) => t + n, 0);
console.log(`${durees.length} requêtes, ${(durees.length / secondes).toFixed(0)}/s — moitié < ${p(0.5)} ms, 95 % < ${p(0.95)} ms, max ${p(1)} ms`);
console.log('Réponses :', statuts);
if (pannes / durees.length > 0.01 || p(0.95) > 3000) { console.error('❌ Le serveur ne tient pas cette charge.'); process.exitCode = 1; } else console.log('✅ Charge tenue.');
