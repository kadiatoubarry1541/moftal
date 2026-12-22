// Logos donnés par l'admin : vus par les autres utilisateurs, 3 au plus, en une seule demande.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('les autres voient les logos d\'une personne', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const N = `TEST-LOGOS-${Date.now()}`;
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { authenticate: (req, _res, next) => { req.user = { numeroH: `${N} 2` }; next(); }, requireAdmin: (_req, _res, next) => next() },
  });
  const { default: User } = await import('../src/models/User.js');
  const { default: Logo } = await import('../src/models/Logo.js');
  const { default: UserLogo } = await import('../src/models/UserLogo.js');
  const { default: router } = await import('../src/routes/logos.js');
  const { sequelize } = await import('../src/config/database.js');
  await User.sync(); await Logo.sync(); await UserLogo.sync();
  for (const n of [`${N} 1`, `${N} 2`]) {
    await sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, is_active, created_at, updated_at)
      VALUES ('${n}', 'Awa', 'Test', 'x', 'FEMME', 'G95', 'vivant', true, NOW(), NOW())`);
  }
  const creer = (name, isActive = true) => Logo.create({ name, description: name, icon: '🎓', color: '#000', createdBy: N, isActive });
  const [medecin, ancien] = [await creer('Médecin'), await creer('Ancien', false)];
  const app = express(); app.use(express.json()); app.use('/api/logos', router);
  const serveur = app.listen(0);
  t.after(async () => {
    await UserLogo.destroy({ where: { numeroH: [`${N} 1`, `${N} 2`] } });
    await Logo.destroy({ where: { createdBy: N } });
    await sequelize.query(`DELETE FROM users WHERE numero_h LIKE '${N}%'`);
    serveur.close(); await sequelize.close();
  });
  const base = `http://127.0.0.1:${serveur.address().port}/api/logos`;
  // NuméroH écrit en minuscules par l'admin : rattaché au bon compte
  const donner = (id) => fetch(`${base}/${id}/assign`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ numeroH: `${N} 1`.toLowerCase() }) });
  assert.equal((await donner(medecin.id)).status, 201);
  assert.equal((await donner(ancien.id)).status, 201);

  const params = new URLSearchParams([['n', `${N} 1`], ['n', `${N} 2`]]);
  const d = await (await fetch(`${base}/personnes?${params}`)).json();
  assert.equal(d.success, true);
  // Logo désactivé par l'admin : plus montré ; personne sans logo : absente
  assert.deepEqual(d.logos, { [`${N} 1`]: [{ id: medecin.id, icon: '🎓', name: 'Médecin', color: '#000' }] });
  assert.deepEqual((await (await fetch(`${base}/personnes`)).json()).logos, {});
});
