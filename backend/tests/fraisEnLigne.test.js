// Frais scolaires payés en ligne : l'argent arrive sur le Moftal Pay de
// l'établissement, une seule fois, et seul le reste dû est demandé au parent.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('frais payés en ligne', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const PRO = 'TEST-FEL-PRO', PARENT = 'TEST-FEL-PARENT';
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = { numeroH: PRO }; next(); } } });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js'))) await import(new URL(f, modeles).href);
  const { sequelize } = await import('../src/config/database.js');
  for (const n of ['User', 'ProfessionalAccount', 'Notification']) await (await import(`../src/models/${n}.js`)).default.sync();
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  await creerTablesManquantesSecondaires();
  await initAllTables();
  const { debloquerPaiement, computeAmountForPurpose, DEBLOCAGE_EN_COURS } = await import('../src/routes/payment.js');
  const { default: moftalPay } = await import('../src/routes/MoftalPay.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { default: Compte } = await import('../src/models/ProfessionalAccount.js');
  const { default: Portefeuille } = await import('../src/models/ProfessionalWallet.js');
  for (const M of [Payment, Compte, Portefeuille]) await M.sync();
  await sequelize.query(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS deblocage_erreur TEXT, ADD COLUMN IF NOT EXISTS deblocage_regle TEXT`);

  const un = async (q) => (await sequelize.query(q))[0][0];
  const nettoyer = async () => {
    for (const n of ['gestion_encaissements', 'school_fees', 'school_members', 'school_students', 'madrasa_fees', 'madrasa_students']) {
      await sequelize.query(`DELETE FROM ${n} WHERE tenant_code LIKE 'TEST-FEL%'`).catch(() => {});
    }
    await Payment.destroy({ where: { payerNumeroH: PARENT } });
    await Portefeuille.destroy({ where: { ownerNumeroH: PRO } });
    await Compte.destroy({ where: { ownerNumeroH: PRO } });
    await sequelize.query(`DELETE FROM management_tenants WHERE tenant_code LIKE 'TEST-FEL%'`);
  };
  await nettoyer();
  const app = express();
  app.use('/mp', moftalPay);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });

  for (const [code, type] of [['TEST-FEL-E', 'school'], ['TEST-FEL-M', 'madrasa'], ['TEST-FEL-X', 'school']]) {
    await sequelize.query(`INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES ('${code}','${type}','Test','${PRO}',true)`);
  }
  const creer = (type, code) => Compte.create({ ownerNumeroH: PRO, name: code, type, status: 'approved', isActive: true, photo: '/l.png', planType: 'full', tenant_code: code });
  const ecole = await creer('school', 'TEST-FEL-E');
  const madrasa = await creer('madrasa', 'TEST-FEL-M');
  let n = 0;
  const payer = async (purpose, id, amount) => {
    const p = await Payment.create({ txRef: `FEL-${++n}`, payerNumeroH: PARENT, amount, purpose, relatedId: String(id), status: 'completed' });
    await sequelize.query(`UPDATE payments SET deblocage_erreur = :m WHERE id = :id`, { replacements: { m: DEBLOCAGE_EN_COURS, id: p.id } });
    return p;
  };
  const solde = async (c) => Number((await Portefeuille.findOne({ where: { proAccountId: c.id } }))?.solde || 0);

  await t.test('école : reste dû seulement, argent crédité en entier, une seule fois', async () => {
    const eleve = await un(`INSERT INTO school_students (tenant_code, nom, prenom, parent_numero_h) VALUES ('TEST-FEL-E','Bah','Awa','${PARENT}') RETURNING id`);
    await sequelize.query(`INSERT INTO school_members (tenant_code, numero_h, is_active) VALUES ('TEST-FEL-E','${PARENT}',true)`);
    const f = await un(`INSERT INTO school_fees (tenant_code, student_id, montant, montant_paye, date_paiement) VALUES ('TEST-FEL-E',${eleve.id},500000,200000,'2025-02-05') RETURNING id`);
    assert.equal((await computeAmountForPurpose('school_fee', String(f.id), { numeroH: PARENT })).amount, 300000);

    const p = await payer('school_fee', f.id, 300000);
    const double = await payer('school_fee', f.id, 300000);
    assert.equal(await debloquerPaiement(p), true);
    assert.equal(await debloquerPaiement(p), 'deja');
    assert.equal(await solde(ecole), 300000);
    const apres = await un(`SELECT est_paye, montant_paye FROM school_fees WHERE id=${f.id}`);
    assert.deepEqual([apres.est_paye, +apres.montant_paye], [true, 500000]);
    // Rapport du mois : l'ancien versement garde sa date, le nouveau compte aujourd'hui
    const { s } = await un(`SELECT SUM(montant) s FROM gestion_encaissements WHERE tenant_code='TEST-FEL-E' AND created_at >= CURRENT_DATE`);
    assert.equal(+s, 300000);
    // Deuxième parent : rien de crédité, l'admin est prévenu pour rembourser
    assert.equal(await debloquerPaiement(double), false);
    assert.equal(await solde(ecole), 300000);

    const r = await (await fetch(`http://127.0.0.1:${serveur.address().port}/mp/mes-transactions?compte=${ecole.id}`)).json();
    assert.deepEqual(r.transactions.map((x) => x.montant), [300000]);
  });

  await t.test('madrasa : argent crédité', async () => {
    const e = await un(`INSERT INTO madrasa_students (tenant_code, nom, prenom) VALUES ('TEST-FEL-M','Sow','Ali') RETURNING id`);
    const f = await un(`INSERT INTO madrasa_fees (tenant_code, student_id, montant) VALUES ('TEST-FEL-M',${e.id},50000) RETURNING id`);
    assert.equal(await debloquerPaiement(await payer('madrasa_fee', f.id, 50000)), true);
    assert.equal(await solde(madrasa), 50000);
    const r = await (await fetch(`http://127.0.0.1:${serveur.address().port}/mp/mes-transactions?compte=${madrasa.id}`)).json();
    assert.deepEqual(r.transactions?.map((x) => x.montant), [50000]);
  });

  await t.test('établissement sans compte : rien n\'est marqué payé, le paiement reste à traiter', async () => {
    const f = await un(`INSERT INTO school_fees (tenant_code, montant) VALUES ('TEST-FEL-X',1000) RETURNING id`);
    assert.equal(await debloquerPaiement(await payer('school_fee', f.id, 1000)), false);
    assert.equal((await un(`SELECT est_paye FROM school_fees WHERE id=${f.id}`)).est_paye, false);
  });
});
