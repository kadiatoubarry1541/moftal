// Adresses du site : la liste utilisée par le relais (404) suit App.tsx, et le
// relais répond 404 pour une page ou un fichier qui n'existe pas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ROUTES, estPageConnue } from '../../frontend/routes-connues.js';
import relais from '../../frontend/worker.js';

test('la liste des adresses est la même que dans App.tsx', async () => {
  const app = await readFile(new URL('../../frontend/src/App.tsx', import.meta.url), 'utf8');
  const duSite = [...app.matchAll(/<Route path="(\/[^"]*)"/g)].map((m) => m[1]).filter((r) => r !== '/');
  assert.ok(duSite.length > 100);
  assert.deepEqual(duSite.filter((r) => !ROUTES.includes(r)), [], 'adresses à ajouter dans frontend/routes-connues.js');
});

test('pages connues et inconnues', () => {
  for (const p of ['/', '/services', '/services/', '/Services', '/vivant', '/vivant/etape/2', '/gestion-ecole/ABC-1', '/famille/moi/arbre', '/ecole/X%20Y']) assert.equal(estPageConnue(p), true, p);
  for (const p of ['/nimporte-quoi', '/services/xyz/abc', '/ecole/A/B/C', '/wp-admin', '/servicesx']) assert.equal(estPageConnue(p), false, p);
});

test('chaque lien court d’établissement est une page connue', async () => {
  const liens = await readFile(new URL('../../frontend/src/utils/liensEtablissement.ts', import.meta.url), 'utf8');
  const mots = [...liens.match(/new Set\(\[([^\]]+)\]/)[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(mots.length > 20);
  for (const mot of mots) assert.equal(estPageConnue(`/${mot}/nom-exemple`), true, mot);
});

test('le relais répond 404 pour une adresse inconnue', async () => {
  const env = { ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }) } };
  const appel = (adresse) => relais.fetch(new Request(adresse), env);
  assert.equal((await appel('https://moftal.com/services')).status, 200);
  const perdue = await appel('https://moftal.com/nimporte-quoi');
  assert.equal(perdue.status, 404);
  assert.match(await perdue.text(), /<html>/, 'la page « introuvable » du site s’affiche');
  const ancien = await appel('https://moftal.com/assets/ancien-123.js');
  assert.equal(ancien.status, 404);
  assert.match(ancien.headers.get('content-type'), /text\/plain/);
  assert.equal((await appel('https://gestions.moftal.com/gestion-ecole/A1')).headers.get('x-robots-tag'), 'noindex');
  const prive = await appel('https://moftal.com/gestion/clinique/espoir/001-abc');
  assert.equal(prive.status, 200);
  assert.equal(prive.headers.get('x-robots-tag'), 'noindex', 'un lien de gestion contient une clé : jamais indexé');
});
