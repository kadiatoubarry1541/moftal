// Liens officiels : uniques, stables, et la gestion fermée à qui connaît seulement le nom.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('nom court : minuscules, sans accent, espace ni signe', async () => {
  const { nomCourt } = await import('../src/utils/liensEtablissement.js');
  assert.equal(nomCourt('Clinique Espoir & Santé'), 'cliniqueespoirsante');
  assert.equal(nomCourt("L'École du Cœur"), 'lecoleducoeur');
  assert.equal(nomCourt('مدرسة'), 'etablissement');
});

test('liens des établissements', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  let moi = { numeroH: 'TEST-LIEN-PRO', role: 'user' };
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = { ...moi }; req.userId = moi.numeroH; next(); } } });
  const { sequelize } = await import('../src/config/database.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  await (await import('../src/models/User.js')).default.sync();
  await ProfessionalAccount.sync();
  await creerTablesManquantesSecondaires();
  await initAllTables();
  const { assurerLiens } = await import('../src/utils/liensEtablissement.js');
  const { preparerTableAcces } = await import('../src/utils/accesEmployes.js');
  await preparerTableAcces();
  const app = express();
  app.use('/l', (await import('../src/routes/liens.js')).default);
  const serveur = app.listen(0);
  const nettoyer = async () => {
    await sequelize.query("DELETE FROM etablissement_liens WHERE tenant_code LIKE 'TEST-LIEN-%'").catch(() => {});
    await sequelize.query("DELETE FROM management_tenants WHERE tenant_code LIKE 'TEST-LIEN-%'");
    await ProfessionalAccount.destroy({ where: { ownerNumeroH: 'TEST-LIEN-PRO' } });
  };
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  for (const [code, type, nom] of [['A', 'clinic', 'Test Lien Espoir'], ['B', 'clinic', 'Test Lien ESPOIR'], ['C', 'restaurant', 'Test Lien Espoir'], ['D', 'clinic', 'Test Lien Autre']]) {
    await sequelize.query("INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES (:code, :type, :nom, 'TEST-LIEN-PRO', true)", { replacements: { code: `TEST-LIEN-${code}`, type, nom } });
  }
  const lire = async (chemin) => { const r = await fetch(`http://127.0.0.1:${serveur.address().port}/l${chemin}`); return { statut: r.status, ...(await r.json()) }; };

  // Créés en même temps : tous différents, et jamais changés ensuite
  const [a, b, c, a2] = await Promise.all(['A', 'B', 'C', 'A'].map((x) => assurerLiens(`TEST-LIEN-${x}`)));
  assert.deepEqual(a, a2);
  assert.notEqual(a.vitrine, b.vitrine);
  assert.match(a.vitrine, /^\/clinique\/testlienespoir(-2)?$/);
  assert.equal(c.vitrine, '/restaurant/testlienespoir');
  assert.match(a.gestion, /^\/gestion\/clinique\/testlienespoir(-2)?\/\d{3}-[a-z2-9]{8}$/);
  assert.notEqual(a.gestion.split('/').pop().slice(0, 3), b.gestion.split('/').pop().slice(0, 3));
  await sequelize.query("UPDATE management_tenants SET name = 'Nouveau nom' WHERE tenant_code = 'TEST-LIEN-A'");
  assert.deepEqual(await assurerLiens('TEST-LIEN-A'), a);

  // Lien public
  assert.equal((await lire(`/site${a.vitrine}`)).chemin, '/clinique/TEST-LIEN-A');
  assert.equal((await lire('/site/clinique/inconnu')).statut, 404);

  // Lien privé : le propriétaire entre
  const prive = a.gestion.replace('/gestion', '');
  assert.equal((await lire(`/gestion${prive}`)).chemin, '/gestion-clinique/TEST-LIEN-A');
  // le nom et le numéro sans la clé : refusé
  assert.equal((await lire(`/gestion${prive.slice(0, -9)}`)).statut, 404);
  assert.equal((await lire(`/gestion${prive.slice(0, -8)}aaaaaaaa`)).statut, 404);
  // lien complet, mais un autre compte : même refus, et pas de liens à voir
  moi = { numeroH: 'TEST-LIEN-INTRUS', role: 'user' };
  assert.equal((await lire(`/gestion${prive}`)).statut, 404);
  assert.equal((await lire('/etablissement/TEST-LIEN-A')).statut, 403);
  // employé autorisé : il entre, mais ne voit pas le lien privé à partager
  await sequelize.query("INSERT INTO management_staff_access (tenant_code, numero_h, niveau) VALUES ('TEST-LIEN-A', 'TEST-LIEN-INTRUS', 'limite')");
  assert.equal((await lire(`/gestion${prive}`)).chemin, '/gestion-clinique/TEST-LIEN-A');
  const vu = await lire('/etablissement/TEST-LIEN-A');
  assert.equal(vu.vitrine, a.vitrine);
  assert.equal(vu.gestion, null);

  // Rendez-vous : clinique oui, restaurant non
  const commun = { ownerNumeroH: 'TEST-LIEN-PRO', status: 'approved', isActive: true, subscriptionStatus: 'active' };
  const compte = await ProfessionalAccount.create({ ...commun, type: 'clinic', name: 'Test Lien A', tenant_code: 'TEST-LIEN-A' });
  await ProfessionalAccount.create({ ...commun, type: 'restaurant', name: 'Test Lien C', tenant_code: 'TEST-LIEN-C' });
  assert.equal((await lire('/rendez-vous/TEST-LIEN-A')).compteId, compte.id);
  assert.equal((await lire('/rendez-vous/TEST-LIEN-C')).compteId, null);
});
