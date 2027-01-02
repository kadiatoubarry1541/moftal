// Chefs de famille, imams et chefs de quartier présentent les personnes à aider ;
// chacun ne gère que les siennes, l'admin garde le contrôle.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('personnes à aider présentées par les responsables', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  let moi = 'AIDE-CHEF';
  const vrai = await import('../src/middleware/auth.js');
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    defaultExport: vrai.default,
    namedExports: {
      ...Object.fromEntries(Object.entries(vrai).filter(([k]) => k !== 'default')),
      authenticate: (q, _r, n) => { q.user = { numeroH: moi, prenom: 'Ali', nomFamille: 'Aidetest', role: moi === 'AIDE-ADMIN' ? 'admin' : 'user' }; q.userId = moi; n(); },
      requireAdmin: (q, r, n) => (q.user.role === 'admin' ? n() : r.status(403).json({ success: false })),
    },
  });
  const { sequelize } = await import('../src/config/database.js');
  const { FamilyTree } = await import('../src/models/additional.js');
  const modeles = await Promise.all(['User', 'FamilyFund', 'QuartierFund', 'ProfessionalAccount', 'ParentChildLink', 'Notification'].map((m) => import(`../src/models/${m}.js`)));
  const [User, FamilyFund, QuartierFund, Compte] = modeles.map((m) => m.default);
  for (const m of modeles) await m.default.sync();
  await FamilyTree.sync();
  const { initAllTables } = await import('../src/db/miseAJourBase.js');
  await initAllTables();
  const { default: zakat } = await import('../src/routes/zakat.js');
  const app = express().use(express.json()).use('/zakat', zakat);
  const srv = await new Promise((ok) => { const x = app.listen(0, () => ok(x)); });
  const appel = async (qui, m, u, b) => { moi = qui; return (await fetch(`http://localhost:${srv.address().port}/zakat${u}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) })).json(); };
  const sql = (q) => sequelize.query(q);
  const nettoyer = async () => {
    // La route prépare cette table au démarrage : elle peut ne pas exister encore
    await sql("DELETE FROM zakat_poor_people WHERE nom_famille = 'Aidetest'").catch(() => {});
    await sql("DELETE FROM imam_network_profiles WHERE numero_h LIKE 'AIDE-%'");
    await sql("DELETE FROM mosque_imams WHERE tenant_code = 'MSQ-AIDE'");
    await sql("DELETE FROM management_tenants WHERE tenant_code = 'MSQ-AIDE'");
    await sql("DELETE FROM notifications WHERE recipient_numero_h LIKE 'AIDE-%'");
    await FamilyFund.destroy({ where: { nomFamille: 'Aidetest' } }); await FamilyTree.destroy({ where: { rootMember: 'AIDE-CHEF' } });
    await QuartierFund.destroy({ where: { location: 'aidetest' } }); await Compte.destroy({ where: { ownerNumeroH: 'AIDE-IMAM' } });
    await sql("DELETE FROM users WHERE numero_h LIKE 'AIDE-%'");
  };
  await nettoyer();
  t.after(async () => { await nettoyer(); srv.close(); await sequelize.close(); });

  for (const n of ['CHEF', 'MEMBRE', 'IMAM', 'IMAM2', 'QUARTIER', 'RESEAU', 'AUTRE', 'ADMIN']) {
    await User.create({ numeroH: `AIDE-${n}`, prenom: n, nomFamille: 'Aidetest', genre: 'HOMME', generation: 'G96', type: 'vivant', password: 'x', dateNaissance: '1990-01-01' });
  }
  const arbre = await FamilyTree.create({ rootMember: 'AIDE-CHEF', familyName: 'Aidetest', members: ['AIDE-CHEF', 'AIDE-MEMBRE'], isActive: true });
  await FamilyFund.create({ nomFamille: 'Aidetest', treeId: arbre.id, gerant1NumeroH: 'AIDE-CHEF' });
  const mosquee = await Compte.create({ type: 'mosque', name: 'Mosquée Aide', ownerNumeroH: 'AIDE-IMAM', status: 'pending', isActive: true, tenant_code: 'MSQ-AIDE' });
  await sql("INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES ('MSQ-AIDE', 'mosque', 'Mosquée Aide', 'AIDE-IMAM', true)");
  await sql("INSERT INTO mosque_imams (tenant_code, rang, nom, numero_h) VALUES ('MSQ-AIDE', 1, 'Imam deux', 'AIDE-IMAM2')");
  await QuartierFund.create({ scope: 'quartier', location: 'aidetest', locationName: 'Koloma', chef1NumeroH: 'AIDE-QUARTIER' });

  const acces = async (qui) => (await appel(qui, 'GET', '/responsable/acces')).responsable;
  assert.deepEqual([await acces('AIDE-CHEF'), await acces('AIDE-QUARTIER')], [true, true]);
  assert.deepEqual([await acces('AIDE-MEMBRE'), await acces('AIDE-AUTRE')], [false, false], 'un simple membre ne présente personne');
  assert.equal(await acces('AIDE-IMAM'), false, 'mosquée pas encore approuvée');
  await mosquee.update({ status: 'approved' });
  assert.deepEqual([await acces('AIDE-IMAM'), await acces('AIDE-IMAM2')], [true, true]);

  // Imam du réseau : seulement après l'accord de l'admin
  await sql("INSERT INTO imam_network_profiles (numero_h, nom_mosquee, ville, pays) VALUES ('AIDE-RESEAU', 'Mosquée Centre', 'Labé', 'Guinée')");
  assert.equal(await acces('AIDE-RESEAU'), false);
  await sql("UPDATE imam_network_profiles SET statut = 'approved' WHERE numero_h = 'AIDE-RESEAU'");
  assert.equal(await acces('AIDE-RESEAU'), true);

  const fiche = { prenom: 'Awa', nomFamille: 'Aidetest', location: 'Labé', situation: 'Veuve', phone: '622003344', contactPartage: true };
  assert.equal((await appel('AIDE-AUTRE', 'POST', '/responsable/pauvre', fiche)).success, false);
  assert.equal((await appel('AIDE-CHEF', 'POST', '/responsable/pauvre', { ...fiche, numeroH: 'AIDE-AUTRE' })).success, false, "pas dans l'arbre");
  const a = await appel('AIDE-CHEF', 'POST', '/responsable/pauvre', { ...fiche, numeroH: 'AIDE-MEMBRE' });
  assert.equal(a.success, true, a.message);
  assert.equal((await appel('AIDE-IMAM', 'POST', '/responsable/pauvre', { ...fiche, numeroH: 'AIDE-MEMBRE' })).success, false, 'déjà dans la liste');
  const b = await appel('AIDE-IMAM2', 'POST', '/responsable/pauvre', fiche);
  const c = await appel('AIDE-QUARTIER', 'POST', '/responsable/pauvre', fiche);
  assert.deepEqual([b.success, c.success], [true, true]);

  // La liste publique dit qui présente la personne, jamais son téléphone
  const vue = await appel('AIDE-AUTRE', 'GET', '/poor-people');
  const par = (id) => vue.poorPeople.find((p) => p.id === id).presentePar;
  assert.deepEqual([par(a.id), par(b.id), par(c.id)], ['Famille Aidetest', 'Mosquée Aide', 'Quartier Koloma']);
  assert.ok(!JSON.stringify(vue).includes('622003344'));

  // Chacun ne voit et ne change que les siennes
  const liste = async (qui) => (await appel(qui, 'GET', '/responsable/pauvres')).personnes.map((p) => p.id);
  assert.deepEqual(await liste('AIDE-CHEF'), [a.id]);
  assert.deepEqual(await liste('AIDE-IMAM'), [b.id], 'les imams de la même mosquée partagent la liste');
  assert.equal((await appel('AIDE-CHEF', 'PUT', `/responsable/pauvre/${b.id}`, fiche)).success, false);
  assert.equal((await appel('AIDE-CHEF', 'DELETE', `/responsable/pauvre/${c.id}`)).success, false);
  assert.equal((await appel('AIDE-CHEF', 'DELETE', `/responsable/pauvre/${a.id}`)).success, true);
  assert.equal((await appel('AIDE-CHEF', 'PUT', `/responsable/pauvre/${a.id}`, { ...fiche, numeroH: 'AIDE-MEMBRE' })).success, true, 'peut la remettre');

  // L'admin ajoute aussi, et sa décision de retirer reste
  assert.equal((await appel('AIDE-ADMIN', 'POST', '/admin/pauvre', fiche)).success, true);
  assert.equal((await appel('AIDE-ADMIN', 'DELETE', `/admin/pauvre/${a.id}`)).success, true);
  assert.equal((await appel('AIDE-CHEF', 'PUT', `/responsable/pauvre/${a.id}`, fiche)).success, false);
  assert.equal((await appel('AIDE-CHEF', 'DELETE', `/admin/pauvre/${b.id}`)).success, false);
});
