// Mon emploi du temps : la semaine de chacun, jour par jour, visible par lui seul.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('emploi du temps : ajout sur plusieurs jours, ordre, modification et confidentialité', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { authenticate: (req, _res, next) => { req.user = { numeroH: req.headers['x-test-user'] }; next(); }, isProvisionalNumeroH: () => false },
  });
  const { default: router, verifierActivite } = await import('../src/routes/emploiDuTemps.js');
  const { sequelize } = await import('../src/config/database.js');

  assert.match(verifierActivite({ heureDebut: '10:00', heureFin: '09:00', texte: 'x' }).erreur, /après/);
  assert.match(verifierActivite({ heureDebut: '25:00', texte: 'x' }).erreur, /début/);

  const app = express(); app.use(express.json()); app.use('/api/emploi-du-temps', router);
  const serveur = app.listen(0);
  const qui = `TEST-EDT-${Date.now()}`;
  const autre = `${qui}-AUTRE`;
  t.after(async () => {
    await sequelize.query(`DELETE FROM emploi_du_temps WHERE numero_h IN (:n)`, { replacements: { n: [qui, autre] } }).catch(() => {});
    serveur.close(); await sequelize.close();
  });
  const base = `http://127.0.0.1:${serveur.address().port}/api/emploi-du-temps`;
  const appel = async (personne, methode, chemin, corps) => {
    const r = await fetch(base + chemin, { method: methode, headers: { 'x-test-user': personne, 'Content-Type': 'application/json' }, body: corps ? JSON.stringify(corps) : undefined });
    return { status: r.status, data: await r.json() };
  };

  let r = await appel(qui, 'POST', '/', { jours: [], heureDebut: '08:00', texte: 'Travail' });
  assert.equal(r.status, 400);

  // Travail du lundi au vendredi, puis une activité plus tôt le lundi
  r = await appel(qui, 'POST', '/', { jours: [0, 1, 2, 3, 4], heureDebut: '08:00', heureFin: '17:00', texte: 'Travail' });
  assert.equal(r.status, 201);
  assert.equal(r.data.activites.length, 5);
  r = await appel(qui, 'POST', '/', { jours: [0], heureDebut: '06:00', texte: 'Sport' });
  const lundi = r.data.activites.filter((a) => a.jour === 0);
  assert.deepEqual(lundi.map((a) => a.texte), ['Sport', 'Travail']); // rangées par heure

  // Modifier
  const sport = lundi[0];
  r = await appel(qui, 'PUT', `/${sport.id}`, { heureDebut: '06:30', heureFin: '07:00', texte: 'Marche' });
  assert.equal(r.status, 200);
  assert.equal(r.data.activites.find((a) => a.id === sport.id).heureFin, '07:00');

  // Personne d'autre ne voit ni ne touche ma semaine
  r = await appel(autre, 'GET', '/');
  assert.deepEqual(r.data.activites, []);
  r = await appel(autre, 'DELETE', `/${sport.id}`);
  assert.equal(r.status, 404);

  r = await appel(qui, 'DELETE', `/${sport.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.activites.length, 5);
});
