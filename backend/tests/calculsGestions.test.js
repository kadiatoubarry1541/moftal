// Argent des gestions : loyers reçus en plusieurs fois, et prix d'un rendez-vous
// terminé qui ne change plus quand le tarif change.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('calculs des gestions', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const PRO = 'TEST-CALC-PRO';
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  const admin = (req, _res, next) => { req.userId = PRO; req.user = { numeroH: PRO, role: 'admin', isMasterAdmin: true }; next(); };
  mock.module(auth, { namedExports: { ...vrai, authenticate: admin } });
  const { sequelize } = await import('../src/config/database.js');
  for (const n of ['User', 'ProfessionalAccount', 'Notification']) await (await import(`../src/models/${n}.js`)).default.sync();
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  await creerTablesManquantesSecondaires();
  await initAllTables();

  const app = express();
  app.use(express.json());
  for (const s of ['immo', 'beauty', 'juridique']) app.use(`/${s}`, (await import(`../src/routes/${s}-management.js`)).default);
  const serveur = app.listen(0);
  const nettoyer = async () => {
    for (const n of ['gestion_encaissements', 'immo_payments', 'beauty_bookings', 'beauty_services', 'juridique_bookings', 'juridique_services', 'management_tenants']) {
      await sequelize.query(`DELETE FROM ${n} WHERE tenant_code LIKE 'TEST-CALC%'`).catch(() => {});
    }
  };
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  for (const s of ['immo', 'beauty', 'juridique']) await sequelize.query(`INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES ('TEST-CALC-${s}','${s}','Test','${PRO}',true)`);
  const api = async (s, chemin, method = 'GET', body) => {
    const r = await fetch(`http://localhost:${serveur.address().port}/${s}/TEST-CALC-${s}/${chemin}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { code: r.status, ...(await r.json()) };
  };
  const recettes = async (s, mois = '') => (await api(s, `rapport?mois=${mois}`)).totalRecettes;

  await t.test('loyer partiel puis soldé : chaque somme compte à sa date', async () => {
    assert.equal((await api('immo', 'payments', 'POST', { montant: 800000, statut: 'partiel' })).code, 400);
    assert.equal((await api('immo', 'payments', 'POST', { montant: 800000, statut: 'partiel', montant_recu: 300000 })).code, 200);
    await sequelize.query(`UPDATE immo_payments SET date_paiement='2025-03-10' WHERE tenant_code='TEST-CALC-immo'`);
    const [p] = (await api('immo', 'payments')).payments;
    assert.equal(await recettes('immo', '2025-03'), 300000);
    assert.equal((await api('immo', 'dashboard')).loyersNonPayesMontant, 500000);
    const { item } = await api('immo', `payments/${p.id}/encaisser`, 'PUT', { montant: 900000 });
    assert.deepEqual([item.statut, +item.montant_paye], ['paye', 800000]);
    assert.deepEqual([await recettes('immo', '2025-03'), await recettes('immo')], [300000, 500000]);
    assert.equal((await api('immo', `payments/${p.id}/encaisser`, 'PUT', { montant: 1 })).code, 400);
  });

  for (const s of ['beauty', 'juridique']) {
    await t.test(`${s} : changer un prix ne change pas les recettes passées`, async () => {
      await api(s, 'services', 'POST', { nom: 'Essai', prix: 80000 });
      const [service] = (await api(s, 'services')).services;
      await api(s, 'bookings', 'POST', { client_nom: 'Awa', service_id: service.id, date_rdv: '2025-03-10' });
      const [rdv] = (await api(s, 'bookings')).bookings;
      assert.equal(await recettes(s, '2025-03'), 0);
      await api(s, `bookings/${rdv.id}`, 'PATCH', { statut: 'termine' });
      await api(s, `services/${service.id}`, 'PUT', { prix: 200000 });
      assert.equal(await recettes(s, '2025-03'), 80000);
      await api(s, `bookings/${rdv.id}`, 'PATCH', { statut: 'annule' });
      assert.equal(await recettes(s, '2025-03'), 0);
    });
  }
});
