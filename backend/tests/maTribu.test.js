// Ma tribu : une personne dont l'ethnie est enregistrée voit sa communauté (avant : erreur
// du serveur, affichée comme « tu dois renseigner ton ethnie »).
// L'histoire de la tribu : écrite par un membre, visible par tous seulement après
// validation de l'admin.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('ma tribu : communauté et histoire validée par l\'admin', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const MOI = `TEST-TRIBU-${Date.now()}`;
  const { default: User } = await import('../src/models/User.js');
  // Qui appelle : en-tête x-test-user (sinon MOI)
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: {
      authenticate: async (req, _res, next) => { req.user = await User.findOne({ where: { numeroH: req.headers['x-test-user'] || MOI } }); next(); },
      requireAdmin: (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ success: false })),
    },
  });
  const { default: router } = await import('../src/routes/racines.js');
  const { sequelize } = await import('../src/config/database.js');
  await User.sync();
  const ajouter = (n, ethnie, role = 'user') => sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, ethnie, role, is_active, created_at, updated_at)
    VALUES (:n, 'Awa', 'Test', 'x', 'FEMME', 'G95', 'vivant', :ethnie, :role, true, NOW(), NOW())`, { replacements: { n, ethnie, role } });
  await ajouter(MOI, 'Peul'); await ajouter(`${MOI}-b`, ' peuls '); await ajouter(`${MOI}-c`, 'Soussou'); await ajouter(`${MOI}-admin`, 'Malinké', 'admin');
  const app = express(); app.use(express.json()); app.use('/api/racines', router);
  const serveur = app.listen(0);
  t.after(async () => {
    await sequelize.query(`DELETE FROM tribu_histoires WHERE auteur_numero_h LIKE '${MOI}%'`).catch(() => {});
    await sequelize.query(`DELETE FROM users WHERE numero_h LIKE '${MOI}%'`);
    serveur.close(); await sequelize.close();
  });
  const appel = async (chemin, qui = MOI, corps) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/api/racines${chemin}`, {
      method: corps ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-test-user': qui },
      body: corps ? JSON.stringify(corps) : undefined,
    });
    return { status: r.status, d: await r.json() };
  };

  // Communauté : même ethnie, quelle que soit l'écriture
  const r = await appel('/ma-communaute');
  assert.equal(r.status, 200);
  assert.equal(r.d.ethnie, 'Peul');
  assert.deepEqual(r.d.members.map((m) => m.numeroH).filter((n) => n.startsWith(MOI)).sort(), [MOI, `${MOI}-b`]);

  // Une histoire proposée est en attente : son auteur la voit, pas les autres membres
  const texte = 'Les Peuls sont un peuple de pasteurs présents dans toute l\'Afrique de l\'Ouest.';
  const ajout = await appel('/histoires', MOI, { titre: 'Nos origines', contenu: texte });
  assert.equal(ajout.status, 201, JSON.stringify(ajout.d));
  assert.equal(ajout.d.histoire.statut, 'en_attente');
  const id = ajout.d.histoire.id;
  assert.ok((await appel('/histoires')).d.histoires.some((h) => h.id === id));
  assert.ok(!(await appel('/histoires', `${MOI}-b`)).d.histoires.some((h) => h.id === id));

  // Seul l'admin valide
  assert.equal((await appel(`/histoires/${id}/decision`, `${MOI}-b`, { decision: 'valider' })).status, 403);
  assert.ok((await appel('/histoires/a-valider', `${MOI}-admin`)).d.histoires.some((h) => h.id === id));
  assert.equal((await appel(`/histoires/${id}/decision`, `${MOI}-admin`, { decision: 'valider' })).status, 200);

  // Validée : toute la tribu la voit, une autre tribu non
  assert.ok((await appel('/histoires', `${MOI}-b`)).d.histoires.some((h) => h.id === id && h.statut === 'validee'));
  assert.ok(!(await appel('/histoires', `${MOI}-c`)).d.histoires.some((h) => h.id === id));

  // Texte trop court : refusé
  assert.equal((await appel('/histoires', MOI, { titre: 'Court', contenu: 'trop court' })).status, 400);
});
