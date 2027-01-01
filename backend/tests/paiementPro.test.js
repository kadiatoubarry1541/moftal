// Client → établissement : prix de la gestion, jamais ceux de l'écran ; 100 % au pro ;
// jamais crédité deux fois ; un service se paie seulement quand on est déjà client.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('payer un établissement depuis son site', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  let moi = { numeroH: 'TEST-PP-CLIENT', role: 'user', prenom: 'Awa', nomFamille: 'Bah' };
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = { ...moi }; req.userId = moi.numeroH; next(); } } });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js') && !/GameModels/.test(x))) await import(new URL(f, modeles).href);
  const { sequelize } = await import('../src/config/database.js');
  const M = async (n) => (await import(`../src/models/${n}.js`)).default;
  const [User, Compte, Wallet, Payment, Rdv] = await Promise.all(['User', 'ProfessionalAccount', 'ProfessionalWallet', 'Payment', 'Appointment'].map(M));
  for (const m of [User, Compte, Wallet, Payment, Rdv, await M('Notification')]) await m.sync();
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  await creerTablesManquantesSecondaires();
  await initAllTables();
  await sequelize.query('ALTER TABLE payments ADD COLUMN IF NOT EXISTS deblocage_erreur TEXT');
  const paiements = await import('../src/routes/payment.js');
  const { preparerPaiementsPro } = await import('../src/utils/paiementsPro.js');
  await preparerPaiementsPro();
  const app = express();
  app.use(express.json());
  app.use('/p', (await import('../src/routes/paiementPro.js')).default);
  const serveur = app.listen(0);
  const nettoyer = async () => {
    for (const q of ["paiements_pro WHERE tenant_code LIKE 'TEST-PP-%'", "commerce_products WHERE tenant_code LIKE 'TEST-PP-%'", "resto_dishes WHERE tenant_code LIKE 'TEST-PP-%'", "resto_orders WHERE tenant_code LIKE 'TEST-PP-%'",
      "payments WHERE \"payerNumeroH\" LIKE 'TEST-PP-%'"]) await sequelize.query(`DELETE FROM ${q}`).catch(() => {});
    await Payment.destroy({ where: { payerNumeroH: 'TEST-PP-CLIENT' } });
    await Wallet.destroy({ where: { ownerNumeroH: 'TEST-PP-PRO' } });
    await sequelize.query("DELETE FROM appointments WHERE patient_numero_h = 'TEST-PP-CLIENT'");
    await Compte.destroy({ where: { ownerNumeroH: 'TEST-PP-PRO' } });
    await sequelize.query("DELETE FROM management_tenants WHERE tenant_code LIKE 'TEST-PP-%'");
  };
  t.after(async () => { serveur.close(); await new Promise((r) => setTimeout(r, 300)); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  const comptes = {};
  for (const [code, type, planType] of [['COM', 'commerce', 'full'], ['CLI', 'clinic', 'full'], ['RES', 'restaurant', 'full'], ['VIS', 'commerce', 'visibility']]) {
    comptes[code] = await Compte.create({ type, name: `Test ${code}`, ownerNumeroH: 'TEST-PP-PRO', status: 'approved', isActive: true, tenant_code: `TEST-PP-${code}`, planType, subscriptionStatus: 'active', subscriptionValidUntil: new Date(Date.now() + 864e5) });
    await sequelize.query("INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES (:c, :type, :c, 'TEST-PP-PRO', true)", { replacements: { c: `TEST-PP-${code}`, type } });
  }
  const [[riz]] = await sequelize.query("INSERT INTO commerce_products (tenant_code, nom, prix_vente, stock, is_active) VALUES ('TEST-PP-COM', 'Riz', 50000, 5, true) RETURNING id");
  const [[plat]] = await sequelize.query("INSERT INTO resto_dishes (tenant_code, nom, prix, disponible) VALUES ('TEST-PP-RES', 'Poulet', 30000, true) RETURNING id");
  const appel = async (chemin, corps, method = corps ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/p/TEST-PP-${chemin}`, { method, headers: { 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) });
    return { statut: r.status, ...(await r.json()) };
  };
  const tel = { telephone: '620000000' };
  const payer = async (id, ref) => {
    const { amount } = await paiements.computeAmountForPurpose('paiement_pro', id, moi);
    const p = await Payment.create({ txRef: ref, payerNumeroH: moi.numeroH, amount, purpose: 'paiement_pro', relatedId: id, status: 'completed' });
    await sequelize.query('UPDATE payments SET deblocage_erreur = :m WHERE id = :id', { replacements: { m: paiements.DEBLOCAGE_EN_COURS, id: p.id } });
    return p;
  };
  const solde = async (code) => Number((await Wallet.findOne({ where: { proAccountId: comptes[code].id } }))?.solde || 0);

  assert.equal((await appel('COM/options')).genre, 'commande');
  assert.equal((await appel('CLI/options')).genre, 'service');
  assert.equal((await appel('VIS/options')).genre, null); // formule sans Moftal Pay

  // Le montant et le prix envoyés par l'écran sont ignorés
  const c1 = await appel('COM', { ...tel, montant: 1, articles: [{ id: riz.id, quantite: 2, prix: 1 }] });
  assert.equal(c1.montant, 100000);
  assert.equal((await appel('COM', { ...tel, articles: [{ id: riz.id, quantite: 6 }] })).statut, 409); // stock
  assert.equal((await appel('COM', { ...tel, articles: [{ id: riz.id, quantite: -2 }] })).statut, 409);
  assert.equal((await appel('COM', { ...tel, articles: [{ id: plat.id + 100000, quantite: 1 }] })).statut, 409);

  // Une autre personne ne peut pas utiliser ce paiement
  assert.ok((await paiements.computeAmountForPurpose('paiement_pro', c1.id, { numeroH: 'AUTRE' })).error);

  // Rien chez le pro avant la confirmation ; puis 100 % du montant, une seule fois
  assert.equal(await solde('COM'), 0);
  assert.equal((await appel('CLI', { ...tel, montant: 20000, motif: 'Consultation' })).code, 'PAS_CLIENT');
  const a = await payer(c1.id, 'TEST-PP-A'), b = await payer(c1.id, 'TEST-PP-B');
  const c2 = await appel('COM', { ...tel, articles: [{ id: riz.id, quantite: 1 }] });
  const c = await payer(c2.id, 'TEST-PP-C');
  await Promise.all([a, b, a, c].map((p) => paiements.debloquerPaiement(p)));
  assert.equal(await solde('COM'), 150000);
  // Un seul des deux paiements de la même commande est signalé à l'admin, peu importe lequel arrive d'abord
  const [[{ n }]] = await sequelize.query("SELECT COUNT(*)::int AS n FROM payments WHERE deblocage_erreur LIKE 'DOUBLE PAIEMENT%' AND tx_ref LIKE 'TEST-PP-%'");
  assert.equal(n, 1);
  assert.ok((await paiements.computeAmountForPurpose('paiement_pro', c1.id, moi)).error);

  // Service : après un rendez-vous accepté seulement
  const rdv = await Rdv.create({ professionalAccountId: comptes.CLI.id, patientNumeroH: moi.numeroH, patientName: 'Awa', type: 'written', status: 'pending' });
  assert.equal((await appel('CLI', { ...tel, montant: 20000, motif: 'Consultation' })).statut, 403);
  await rdv.update({ status: 'accepted' });
  assert.equal((await appel('CLI', { ...tel, montant: 999, motif: 'x' })).statut, 400);
  assert.equal((await appel('CLI', { ...tel, montant: 20000.5, motif: 'x' })).statut, 400);
  const s = await appel('CLI', { ...tel, montant: 20000, motif: 'Consultation' });
  assert.equal(await paiements.debloquerPaiement(await payer(s.id, 'TEST-PP-D')), true);
  assert.equal(await solde('CLI'), 20000);

  // Restaurant : la commande payée arrive en cuisine
  const m = await appel('RES', { ...tel, articles: [{ id: plat.id, quantite: 2 }] });
  assert.equal(await paiements.debloquerPaiement(await payer(m.id, 'TEST-PP-E')), true);
  const [[cuisine]] = await sequelize.query("SELECT total, type_paiement FROM resto_orders WHERE tenant_code = 'TEST-PP-RES'");
  assert.deepEqual([Number(cuisine.total), cuisine.type_paiement], [60000, 'moftal_pay']);

  // Liste des reçus : le client non, le pro oui ; remise une seule fois
  assert.equal((await appel('COM/recus')).statut, 403);
  moi = { numeroH: 'TEST-PP-PRO', role: 'user' };
  assert.equal((await appel('COM/recus')).paiements.length, 2);
  assert.equal((await appel(`COM/recus/${c1.id}/livre`, undefined, 'PATCH')).statut, 200);
  assert.equal((await appel(`COM/recus/${c1.id}/livre`, undefined, 'PATCH')).statut, 409);
});
