// Mon budget personnel : partage du revenu en parts, argent mis et retiré, chacun le sien.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const avecBase = { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' };

test('budget personnel : parts, répartition, retraits et confidentialité', avecBase, async (t) => {
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { authenticate: (req, _res, next) => { req.user = { numeroH: req.headers['x-test-user'] }; next(); }, isProvisionalNumeroH: () => false },
  });
  const { default: router, repartir, nettoyerParts, PARTS_PAR_DEFAUT } = await import('../src/routes/budgetPersonnel.js');
  const { sequelize } = await import('../src/config/database.js');

  // Calculs sans base
  assert.equal(PARTS_PAR_DEFAUT.reduce((s, p) => s + p.pourcentage, 0), 100);
  const lignes = repartir(1_000_003, PARTS_PAR_DEFAUT);
  assert.equal(lignes.reduce((s, l) => s + l.montant, 0), 1_000_003); // rien ne se perd dans les arrondis
  assert.equal(lignes.find((l) => l.cle === 'construire').montant, 150_000);
  assert.match(nettoyerParts([{ cle: 'a', nom: 'A', pourcentage: 90 }]).erreur, /100 %/);

  const app = express(); app.use(express.json()); app.use('/api/budget-personnel', router);
  const serveur = app.listen(0);
  const qui = `TEST-BUDGET-${Date.now()}`;
  const autre = `${qui}-AUTRE`;
  t.after(async () => {
    await sequelize.query(`DELETE FROM budget_mouvements WHERE numero_h IN (:n)`, { replacements: { n: [qui, autre] } }).catch(() => {});
    await sequelize.query(`DELETE FROM budget_personnel WHERE numero_h IN (:n)`, { replacements: { n: [qui, autre] } }).catch(() => {});
    serveur.close(); await sequelize.close();
  });
  const base = `http://127.0.0.1:${serveur.address().port}/api/budget-personnel`;
  const appel = async (personne, methode, chemin, corps) => {
    const r = await fetch(base + chemin, { method: methode, headers: { 'x-test-user': personne, 'Content-Type': 'application/json' }, body: corps ? JSON.stringify(corps) : undefined });
    return { status: r.status, data: await r.json() };
  };

  // Première ouverture : le modèle proposé, rien d'enregistré
  let r = await appel(qui, 'GET', '/');
  assert.equal(r.status, 200);
  assert.equal(r.data.plan.enregistre, false);
  assert.equal(r.data.plan.parts.length, PARTS_PAR_DEFAUT.length);

  // Répartir avant d'avoir enregistré ses parts : refusé
  r = await appel(qui, 'POST', '/repartir', { montant: 1000 });
  assert.equal(r.status, 400);

  // Total différent de 100 % : refusé
  r = await appel(qui, 'PUT', '/', { revenu: 2_000_000, devise: 'GNF', parts: PARTS_PAR_DEFAUT.map((p) => ({ ...p, pourcentage: 10 })) });
  assert.equal(r.status, 400);

  r = await appel(qui, 'PUT', '/', { revenu: 2_000_000, devise: 'GNF', parts: PARTS_PAR_DEFAUT });
  assert.equal(r.status, 200);
  assert.equal(r.data.plan.enregistre, true);
  assert.equal(r.data.plan.revenu, 2_000_000);

  // « J'ai reçu 2 000 000 » : chaque part reçoit sa part
  r = await appel(qui, 'POST', '/repartir', { montant: 2_000_000, libelle: 'Salaire' });
  assert.equal(r.status, 201);
  assert.equal(r.data.soldes.quotidien, 1_000_000);
  assert.equal(r.data.soldes.construire, 300_000);

  // Retrait plus grand que la part : refusé
  r = await appel(qui, 'POST', '/mouvements', { part: 'sante', type: 'retrait', montant: 999_999 });
  assert.equal(r.status, 400);

  // Part à ne jamais toucher : retrait refusé sans confirmation, accepté avec
  r = await appel(qui, 'POST', '/mouvements', { part: 'construire', type: 'retrait', montant: 50_000 });
  assert.equal(r.status, 400);
  r = await appel(qui, 'POST', '/mouvements', { part: 'construire', type: 'retrait', montant: 50_000, confirmeIntouchable: true });
  assert.equal(r.status, 201);
  assert.equal(r.data.soldes.construire, 250_000);

  // Une part qui contient de l'argent ne peut pas être supprimée
  r = await appel(qui, 'PUT', '/', {
    revenu: 2_000_000, devise: 'GNF',
    parts: [{ ...PARTS_PAR_DEFAUT[0], pourcentage: 85 }, ...PARTS_PAR_DEFAUT.slice(2).map((p) => (p.cle === 'construire' ? { ...p, pourcentage: 15 } : { ...p, pourcentage: 0 }))],
  });
  assert.equal(r.status, 400);
  assert.match(r.data.message, /Réserve/);

  // Personne d'autre ne voit ni ne touche mon budget
  r = await appel(autre, 'GET', '/');
  assert.equal(r.data.plan.enregistre, false);
  assert.deepEqual(r.data.soldes, {});
  const [{ id }] = (await appel(qui, 'GET', '/')).data.mouvements;
  r = await appel(autre, 'DELETE', `/mouvements/${id}`);
  assert.equal(r.status, 404);

  // J'annule le retrait saisi : la part retrouve son argent
  r = await appel(qui, 'DELETE', `/mouvements/${id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.soldes.construire, 300_000);
});
