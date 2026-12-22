// Ma tribu : une personne dont l'ethnie est enregistrée voit sa communauté (avant : erreur
// du serveur, affichée comme « tu dois renseigner ton ethnie »).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('ma tribu : même ethnie, quelle que soit l\'écriture', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const MOI = `TEST-TRIBU-${Date.now()}`;
  const { default: User } = await import('../src/models/User.js');
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { authenticate: async (req, _res, next) => { req.user = await User.findOne({ where: { numeroH: MOI } }); next(); } },
  });
  const { default: router } = await import('../src/routes/racines.js');
  const { sequelize } = await import('../src/config/database.js');
  await User.sync();
  const ajouter = (n, ethnie) => sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, ethnie, is_active, created_at, updated_at)
    VALUES (:n, 'Awa', 'Test', 'x', 'FEMME', 'G95', 'vivant', :ethnie, true, NOW(), NOW())`, { replacements: { n, ethnie } });
  await ajouter(MOI, 'Peul'); await ajouter(`${MOI}-b`, ' peuls '); await ajouter(`${MOI}-c`, 'Soussou');
  const app = express(); app.use('/api/racines', router);
  const serveur = app.listen(0);
  t.after(async () => { await sequelize.query(`DELETE FROM users WHERE numero_h LIKE '${MOI}%'`); serveur.close(); await sequelize.close(); });
  const r = await fetch(`http://127.0.0.1:${serveur.address().port}/api/racines/ma-communaute`);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.ethnie, 'Peul');
  assert.deepEqual(d.members.map((m) => m.numeroH).filter((n) => n.startsWith(MOI)).sort(), [MOI, `${MOI}-b`]);
});
