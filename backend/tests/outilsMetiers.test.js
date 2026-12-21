// Outils de travail : une seule liste, les métiers de la personne d'abord, puis tous les autres.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { lireOutil, metierDuGroupe, trierOutils } from '../src/utils/outilsMetiers.js';

test('mes métiers d\'abord, dans l\'ordre du profil, puis les autres', () => {
  const o = (id, metier, jour) => ({ id, metier, createdAt: `2026-01-0${jour}` });
  const tri = trierOutils([o('a', 'Droit', 9), o('b', 'Commerce', 5), o('c', 'santé', 1), o('d', 'Santé', 2)], ['Santé', 'Commerce']);
  assert.deepEqual(tri.map((x) => x.id), ['d', 'c', 'b', 'a']);
  assert.deepEqual(tri.map((x) => x.monMetier), [true, true, true, false]);
  assert.equal(trierOutils([o('a', 'Droit', 1)], []).length, 1); // sans métier : tout reste visible
});

test('lecture des outils, ancien et nouveau format', () => {
  assert.deepEqual(lireOutil('Caisse — Cahier simple — https://ex.org/a-b'), { nom: 'Caisse', description: 'Cahier simple', lien: 'https://ex.org/a-b' });
  assert.deepEqual(lireOutil('Caisse — https://ex.org'), { nom: 'Caisse', description: '', lien: 'https://ex.org' });
  assert.deepEqual(lireOutil('https://www.ex.org/x — Cahier'), { nom: 'ex.org', description: 'Cahier', lien: 'https://www.ex.org/x' });
  assert.deepEqual(lireOutil('Calculatrice — Pour compter'), { nom: 'Calculatrice', description: 'Pour compter', lien: null });
});

test('métier d\'un ancien groupe', () => {
  assert.equal(metierDuGroupe({ activity: 'Activité1', name: 'Santé' }), 'Santé');
  assert.equal(metierDuGroupe({ activity: 'Santé', name: 'Santé — Guinée' }), 'Santé');
});

test('GET /outils : la personne voit les outils de tous les groupes', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { authenticate: (req, _res, next) => { req.user = { numeroH: 'A' }; next(); }, isProvisionalNumeroH: () => false },
  });
  mock.module(new URL('../src/models/User.js', import.meta.url).href, { defaultExport: {
    findOne: async () => ({ prenom: 'Awa', nomFamille: 'Test', activite1: 'Santé' }),
    findAll: async () => [{ numeroH: 'A', prenom: 'Awa', nomFamille: 'Test' }],
  } });
  mock.module(new URL('../src/services/notificationMessages.js', import.meta.url).href, { namedExports: { notifierNouveauMessage: () => {} } });
  const { default: router } = await import('../src/routes/activities.js');
  const { default: Groupe } = await import('../src/models/ActivityGroup.js');
  const { default: Message } = await import('../src/models/ActivityMessage.js');
  const { sequelize } = await import('../src/config/database.js');
  await sequelize.query('CREATE TABLE IF NOT EXISTS users (numero_h VARCHAR(255) PRIMARY KEY)');
  await sequelize.query("INSERT INTO users (numero_h) VALUES ('A') ON CONFLICT DO NOTHING").catch(() => {});
  await Groupe.sync(); await Message.sync();
  const sante = await Groupe.create({ name: 'Santé', activity: 'Santé', members: [], createdBy: 'A' });
  const droit = await Groupe.create({ name: 'Droit', activity: 'Droit', members: [], createdBy: 'B' });
  const app = express(); app.use(express.json()); app.use('/api/activities', router);
  const serveur = app.listen(0);
  t.after(async () => {
    await Message.destroy({ where: { groupId: [sante.id, droit.id] } });
    await sante.destroy(); await droit.destroy(); serveur.close(); await sequelize.close();
  });
  const base = `http://127.0.0.1:${serveur.address().port}/api/activities`;
  const publier = (g, content, category = 'outil') => fetch(`${base}/groups/${g.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, category }) });
  assert.equal((await publier(sante, 'Vaccins — https://ex.org/v')).status, 201);
  assert.equal((await publier(droit, 'Contrats — https://ex.org/c')).status, 201);
  assert.equal((await publier(droit, 'Bonjour à tous', 'information')).status, 201);
  assert.equal((await publier(droit, 'Appelez le 622 12 34 56 — https://ex.org')).status, 400);

  const { outils } = await (await fetch(`${base}/outils`)).json();
  const vus = outils.filter((o) => ['Vaccins', 'Contrats', 'Bonjour à tous'].includes(o.nom));
  assert.deepEqual(vus.map((o) => [o.nom, o.metier, o.monMetier]), [['Vaccins', 'Santé', true], ['Contrats', 'Droit', false]]);
  assert.equal(vus[0].authorName, 'Awa Test');
});
