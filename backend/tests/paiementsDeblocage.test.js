// Déblocage des paiements encaissés (base PostgreSQL de test) : le temps déjà
// payé n'est jamais perdu, l'argent n'est jamais crédité deux fois ni oublié.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const JOUR = 86400000;

test('déblocage des paiements', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const moi = { numeroH: 'TEST-PAY', pays: 'Guinée', role: 'admin', isAdmin: true, isMasterAdmin: true };
  const passe = (req, _res, next) => { req.user = moi; req.userId = moi.numeroH; next(); };
  const auth = await import('../src/middleware/auth.js');
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { ...auth, authenticate: passe, requireAdmin: (_q, _s, n) => n() },
  });

  await import('../src/models/index.js').catch(() => {});
  const { default: router, handlePostPayment, debloquerPaiement, reprendreDeblocages, DEBLOCAGE_EN_COURS, computeAmountForPurpose } = await import('../src/routes/payment.js');
  const { default: moftalPay } = await import('../src/routes/MoftalPay.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { default: Compte } = await import('../src/models/ProfessionalAccount.js');
  const { default: Portefeuille } = await import('../src/models/ProfessionalWallet.js');
  const { default: Quartier } = await import('../src/models/QuartierFund.js');
  const { sequelize } = await import('../src/config/database.js');
  const { default: User } = await import('../src/models/User.js');
  for (const M of [User, Payment, Compte, Portefeuille, Quartier]) await M.sync();
  await sequelize.query(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS deblocage_erreur TEXT, ADD COLUMN IF NOT EXISTS deblocage_regle TEXT`);
  await sequelize.query(`CREATE TABLE IF NOT EXISTS management_tenants (
    tenant_code VARCHAR(80) PRIMARY KEY, type VARCHAR(40), name VARCHAR(200), is_active BOOLEAN DEFAULT true)`);
  for (const colonne of ['is_active BOOLEAN DEFAULT true', 'owner_numero_h VARCHAR(100)', 'logo_url TEXT']) {
    await sequelize.query(`ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS ${colonne}`);
  }
  await sequelize.query(`CREATE TABLE IF NOT EXISTS platform_commissions (id UUID DEFAULT gen_random_uuid(), source_type VARCHAR(50), source_ref VARCHAR(255),
    montant_brut BIGINT, taux DECIMAL(5,2), commission BIGINT, payeur_numero_h VARCHAR(255), created_at TIMESTAMPTZ DEFAULT NOW())`);

  const nettoyer = async () => {
    await sequelize.query(`DELETE FROM platform_commissions WHERE payeur_numero_h = :n`, { replacements: { n: moi.numeroH } });
    await Payment.destroy({ where: { payerNumeroH: moi.numeroH } });
    await Portefeuille.destroy({ where: { ownerNumeroH: moi.numeroH } });
    await sequelize.query(`DELETE FROM management_tenants WHERE owner_numero_h = :n`, { replacements: { n: moi.numeroH } });
    await Compte.destroy({ where: { ownerNumeroH: moi.numeroH } });
    await Quartier.destroy({ where: { location: 'test-pay' } });
    await sequelize.query(`DELETE FROM users WHERE numero_h = :n`, { replacements: { n: moi.numeroH } });
  };
  await nettoyer();
  await User.create({ numeroH: moi.numeroH, prenom: 'Test', nomFamille: 'Pay', password: 'x'.repeat(20), genre: 'FEMME', type: 'vivant' });
  const app = express();
  app.use(express.json());
  app.use('/pay', router);
  app.use('/mp', moftalPay);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  const appel = async (chemin, options) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, options);
    return { statut: r.status, corps: await r.json() };
  };

  const dans = (jours) => new Date(Date.now() + jours * JOUR);
  const creer = (nom, plus) => Compte.create({
    ownerNumeroH: moi.numeroH, name: nom, type: 'clinic', status: 'approved', isActive: true,
    photo: '/logo.png', subscriptionStatus: 'active', isTrial: true, ...plus,
  });
  let n = 0;
  const payer = (purpose, relatedId, amount = 1000) => Payment.create({
    txRef: `TP-${++n}`, payerNumeroH: moi.numeroH, amount, purpose, relatedId: String(relatedId), status: 'completed',
  });
  const joursRestants = async (c) => (new Date((await c.reload()).subscriptionValidUntil) - Date.now()) / JOUR;

  // 1. Payer en avance s'ajoute au temps restant, quel que soit l'abonnement
  for (const purpose of ['subscription_pro', 'vendeur_mois', 'visibilite_mois', 'gestion_mois']) {
    const c = await creer(`Avance ${purpose}`, { subscriptionValidUntil: dans(60), planType: 'full' });
    await handlePostPayment(await payer(purpose, c.id));
    const j = await joursRestants(c);
    assert.ok(j > 86 && j < 93, `${purpose} : ${j} jours`);
    assert.equal(c.isTrial, false);
  }

  // 2. Visibilité : jamais de gestion interne créée ; la payer donne la formule complète
  const visi = await creer('Visi', { subscriptionValidUntil: dans(-5), planType: 'visibility' });
  await handlePostPayment(await payer('subscription_pro', visi.id));
  assert.equal((await visi.reload()).tenant_code, null);
  await handlePostPayment(await payer('gestion_mois', visi.id));
  assert.equal((await visi.reload()).planType, 'full');
  const complet = await creer('Complet', { subscriptionValidUntil: dans(1), planType: 'full' });
  await handlePostPayment(await payer('subscription_pro', complet.id));
  assert.ok((await complet.reload()).tenant_code);
  const [[etab]] = await sequelize.query(`SELECT logo_url FROM management_tenants WHERE tenant_code = :c`, { replacements: { c: complet.tenant_code } });
  assert.equal(etab.logo_url, '/logo.png');

  // 3. Compte introuvable : erreur (paiement « à traiter »), jamais un faux succès
  await assert.rejects(async () => handlePostPayment(await payer('subscription_pro', '00000000-0000-4000-8000-000000000000')));

  // 4. Dépôts simultanés sur le Compte Solidarité : aucun n'est perdu
  const fonds = await Quartier.create({ scope: 'quartier', location: 'test-pay', locationName: 'Test' });
  const depots = await Promise.all(Array.from({ length: 5 }, () => payer('wallet_depot_quartier_fund', 'quartier:test-pay:1000')));
  await Promise.all(depots.map((p) => handlePostPayment(p)));
  assert.equal(Number((await fonds.reload()).total_depose), 5 * 990);

  // 5. Relancer un paiement déjà débloqué ne crédite pas une deuxième fois
  const depot = await payer('wallet_depot_pro', `1000:${complet.id}`);
  await sequelize.query(`UPDATE payments SET deblocage_erreur = 'panne' WHERE id = :id`, { replacements: { id: depot.id } });
  const relances = await Promise.all([1, 2].map(() => appel(`/pay/admin/relancer/${depot.id}`, { method: 'POST' })));
  assert.deepEqual(relances.map((r) => r.statut).sort(), [200, 409]);
  assert.equal(Number((await Portefeuille.findOne({ where: { proAccountId: complet.id } })).solde), 1000);

  const [[com]] = await sequelize.query(`SELECT commission c FROM platform_commissions WHERE source_ref = :r`, { replacements: { r: depot.txRef } });
  assert.equal(com, undefined, 'aucune commission à l\'entrée : elle est prise au retrait');

  // 5 bis. Le crédit et la marque « débloqué » vont ensemble : une panne au milieu
  // annule tout, et la reprise automatique crédite une seule fois
  const solde = async () => Number((await Portefeuille.findOne({ where: { proAccountId: complet.id } })).solde);
  const marquer = (p, marque) => sequelize.query(`UPDATE payments SET deblocage_erreur = :marque, updated_at = NOW() - INTERVAL '1 hour' WHERE id = :id`, { replacements: { marque, id: p.id } });
  const erreurDe = async (p) => (await sequelize.query(`SELECT deblocage_erreur e FROM payments WHERE id = :id`, { replacements: { id: p.id } }))[0][0].e;
  const coupe = await payer('wallet_depot_pro', `1000:${complet.id}`);
  await marquer(coupe, DEBLOCAGE_EN_COURS);
  // Panne juste après le crédit : la marque « débloqué » ne peut pas s'écrire
  await sequelize.query(`ALTER TABLE payments ADD CONSTRAINT panne_test CHECK (id::text <> '${coupe.id}' OR deblocage_erreur IS NOT NULL)`);
  try { assert.equal(await debloquerPaiement(coupe), false); }
  finally { await sequelize.query('ALTER TABLE payments DROP CONSTRAINT panne_test'); }
  assert.equal(await solde(), 1000, 'panne au milieu : rien de crédité');
  assert.ok(await erreurDe(coupe));
  await marquer(coupe, DEBLOCAGE_EN_COURS);
  await Promise.all([reprendreDeblocages(), reprendreDeblocages()]);
  assert.equal(await solde(), 2000);
  assert.equal(await erreurDe(coupe), null);
  assert.equal(await debloquerPaiement(coupe), 'deja');

  // 5 ter. Réglé à la main : note obligatoire, puis sorti de la liste
  const manuel = await payer('subscription_pro', '00000000-0000-4000-8000-000000000000');
  await marquer(manuel, 'panne');
  const regler = (note) => appel(`/pay/admin/regle/${manuel.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) });
  assert.equal((await regler('')).statut, 400);
  assert.equal((await regler('Remboursé')).statut, 200);
  assert.equal((await regler('Remboursé')).statut, 409);

  // 6. Plusieurs établissements : chacun voit son propre Moftal Pay
  const vue = await appel(`/mp/mon-moftal-pay-pro?compte=${complet.id}`);
  assert.equal(vue.corps.comptePro.solde, 2000);
  assert.ok(vue.corps.comptes.length > 1);
  assert.equal((await computeAmountForPurpose('wallet_depot_pro', `5000:${complet.id}`, moi)).amount, 5000);
  assert.ok((await computeAmountForPurpose('wallet_depot_pro', '5000:autre', moi)).error);

  // 7. Pass payé deux fois : les durées s'ajoutent
  await payer('publication_outil_mois', '');
  await payer('publication_outil_mois', '');
  const acces = (await appel('/pay/acces-outils')).corps;
  assert.ok((new Date(acces.expireAt) - Date.now()) / JOUR > 55);
});
