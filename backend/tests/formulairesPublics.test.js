// Formulaires ouverts à tous : réponse vide, fausse ou trop longue, et robots.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
process.env.JWT_SECRET ||= 'secret-de-test-uniquement';
const { texteCourt, telephoneValide, dateValide } = await import('../src/utils/champsFormulaire.js');
const { FORMULAIRES_PUBLICS, limiteParEtablissement, limiteTotale } = await import('../src/middleware/limiteFormulaires.js');

test('réponses vides, fausses ou trop longues', () => {
  assert.equal(texteCourt('  Awa ', 10), 'Awa');
  assert.equal(texteCourt('a'.repeat(5000), 150).length, 150);
  for (const v of [null, undefined, {}, ['x'], true]) assert.equal(texteCourt(v, 10), '');
  for (const v of ['622 12 34 56', '+224 622-12-34-56', '00224622123456']) assert.equal(telephoneValide(v), true, v);
  for (const v of ['', 'abc@@@', '1234', '622123456abc', '1'.repeat(30)]) assert.equal(telephoneValide(v), false, v);
  assert.equal(dateValide('2026-12-31'), true);
  for (const v of ['2026-02-31', '31/12/2026', 'demain']) assert.equal(dateValide(v), false, v);
});

test('un robot est arrêté, sans bloquer les autres établissements', async (t) => {
  const app = express();
  app.post(FORMULAIRES_PUBLICS, limiteTotale, limiteParEtablissement);
  app.use((req, res) => res.json({ success: true }));
  const serveur = app.listen(0);
  t.after(() => serveur.close());
  const envoyer = async (chemin, method = 'POST') => (await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, { method })).status;
  for (let i = 0; i < 10; i++) assert.equal(await envoyer('/api/clinic-public/CLI-1/quick-request'), 200);
  assert.equal(await envoyer('/api/clinic-public/CLI-1/quick-request'), 429);
  assert.equal(await envoyer('/api/clinic-public/cli-1/quick-request'), 429, 'même établissement écrit autrement');
  assert.equal(await envoyer('/api/clinic-public/CLI-2/quick-request'), 200);
  assert.equal(await envoyer('/api/clinic-public/CLI-1', 'GET'), 200, 'la page reste lisible');
  let bloque = false;
  for (let i = 0; i < 45 && !bloque; i++) bloque = (await envoyer(`/api/pro-public/demande/PRO-${i}`)) === 429;
  assert.equal(bloque, true, 'total limité aussi en changeant d’établissement');
});
