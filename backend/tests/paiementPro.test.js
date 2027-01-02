// Client → établissement : prix de la gestion, jamais ceux de l'écran ; une commande
// n'est versée au pro qu'après la vidéo du client, une seule fois ; un service se paie seulement
// quand on est déjà client ; un retrait ne fait jamais perdre d'argent à Moftal.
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
  for (const m of [User, Compte, Wallet, Payment, Rdv, await M('Supplier'), await M('Notification'), await M('ExchangeProduct')]) await m.sync();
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
    for (const q of ["paiements_pro WHERE tenant_code LIKE 'TEST-PP-%'", "commerce_products WHERE tenant_code LIKE 'TEST-PP-%'", "resto_dishes WHERE tenant_code LIKE 'TEST-PP-%'", "resto_orders WHERE tenant_code LIKE 'TEST-PP-%'", "gestion_liens WHERE tenant_code LIKE 'TEST-PP-%'", "commerce_sales WHERE tenant_code LIKE 'TEST-PP-%'", "supplier_orders WHERE tenant_code LIKE 'TEST-PP-%'", "supplier_products WHERE tenant_code LIKE 'TEST-PP-%'", "producer_orders WHERE tenant_code LIKE 'TEST-PP-%'", "producer_products WHERE tenant_code LIKE 'TEST-PP-%'", "retailer_sale_items WHERE tenant_code LIKE 'TEST-PP-%'", "retailer_sales WHERE tenant_code LIKE 'TEST-PP-%'", "retailer_products WHERE tenant_code LIKE 'TEST-PP-%'",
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
  assert.equal(await solde('COM'), 0); // gardé par Moftal jusqu'à la livraison
  // Commande payée : sortie du stock une seule fois, même payée deux fois
  const stock = async () => Number((await sequelize.query('SELECT stock FROM commerce_products WHERE id = :id', { replacements: { id: riz.id }, type: sequelize.QueryTypes.SELECT }))[0].stock);
  assert.equal(await stock(), 2); // 5 − 2 − 1
  assert.equal((await appel('COM', { ...tel, articles: [{ id: riz.id, quantite: 3 }] })).statut, 409);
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

  // La vente s'écrit toute seule dans la gestion, et le pro ne peut pas l'annuler à la main
  const ventes = () => sequelize.query("SELECT id, total, montant_recu, type_paiement, annulee, items FROM commerce_sales WHERE tenant_code = 'TEST-PP-COM' ORDER BY id", { type: sequelize.QueryTypes.SELECT });
  const v1 = await ventes();
  assert.deepEqual(v1.map((v) => [Number(v.total), Number(v.montant_recu), v.type_paiement]).sort((x, y) => x[0] - y[0]), [[50000, 50000, 'moftal_pay'], [100000, 100000, 'moftal_pay']]);
  assert.equal(v1[0].items[0].product_id, riz.id);
  app.use('/g', (await import('../src/routes/commerce-management.js')).default);
  const gestion = async (chemin, method = 'GET') => { const r = await fetch(`http://127.0.0.1:${serveur.address().port}/g/TEST-PP-${chemin}`, { method }); return { statut: r.status, ...(await r.json()) }; };
  moi = { numeroH: 'TEST-PP-PRO', role: 'user' };
  assert.equal((await gestion(`COM/sales/${v1[0].id}`, 'DELETE')).statut, 409);
  assert.equal((await gestion('COM/rapport')).totalRecettes, 150000);
  moi = { numeroH: 'TEST-PP-CLIENT', role: 'user', prenom: 'Awa', nomFamille: 'Bah' };

  // Restaurant : la commande payée arrive en cuisine
  const m = await appel('RES', { ...tel, articles: [{ id: plat.id, quantite: 2 }] });
  assert.equal(await paiements.debloquerPaiement(await payer(m.id, 'TEST-PP-E')), true);
  const [[cuisine]] = await sequelize.query("SELECT total, type_paiement FROM resto_orders WHERE tenant_code = 'TEST-PP-RES'");
  assert.deepEqual([Number(cuisine.total), cuisine.type_paiement], [60000, 'moftal_pay']);

  // Le pro voit la commande, jamais les contacts ni le code du client
  const client = moi, pro = { numeroH: 'TEST-PP-PRO', role: 'user' }, chef = { numeroH: 'TEST-PP-ADMIN', role: 'admin' };
  const codeDe = async (id) => (await sequelize.query('SELECT code FROM paiements_pro WHERE id = :id', { replacements: { id }, type: sequelize.QueryTypes.SELECT }))[0].code;
  assert.equal((await appel('COM/recus')).statut, 403);
  moi = pro;
  const vues = (await appel('COM/recus')).paiements;
  assert.equal(vues.length, 2);
  for (const v of vues) assert.deepEqual([v.nom, v.telephone, v.adresse, v.code], [null, null, undefined, undefined]);

  // Mauvais code refusé ; bon code : payé une seule fois, même avec deux clics
  const code = await codeDe(c1.id);
  assert.equal((await appel(`COM/recus/${c1.id}/remise`, { code: code === '000000' ? '111111' : '000000' })).statut, 409);
  const deux = await Promise.all([1, 2].map(() => appel(`COM/recus/${c1.id}/remise`, { code })));
  assert.deepEqual(deux.map((x) => x.statut).sort(), [200, 409]);
  assert.equal(await solde('COM'), 0); // remise, mais pas encore confirmée par le client

  // Le client confirme par une vraie vidéo ; ni un texte, ni un autre compte, ni deux fois
  const filmer = async (id, contenu = Buffer.concat([Buffer.from([0x1A, 0x45, 0xDF, 0xA3]), Buffer.alloc(2000)]), type = 'video/webm') => {
    const f = new FormData(); f.append('video', new Blob([contenu], { type }), 'v.webm');
    return (await fetch(`http://127.0.0.1:${serveur.address().port}/p/moi/achats/${id}/valider`, { method: 'POST', body: f })).status;
  };
  moi = pro; assert.equal(await filmer(c1.id), 404);
  moi = client;
  assert.equal(await filmer(c1.id, Buffer.alloc(3000, 65)), 400);
  assert.equal(await filmer(c1.id, undefined, 'text/html'), 400);
  assert.deepEqual((await Promise.all([filmer(c1.id), filmer(c1.id)])).sort(), [200, 409]);
  assert.equal(await solde('COM'), 100000);
  const [[{ video }]] = await sequelize.query('SELECT video FROM paiements_pro WHERE id = :id', { replacements: { id: c1.id } });
  assert.match(video, /^prive:/);
  moi = pro; assert.ok(!('video' in (await appel('COM/recus')).paiements[0]));

  // Livraison : 5 essais au plus, pas de code possible côté pro, seul Moftal valide
  moi = client;
  const preparer = async (corps, ref) => { moi = client; const x = await appel('COM', { ...tel, ...corps }); assert.equal(await paiements.debloquerPaiement(await payer(x.id, ref)), true); return x.id; };
  const l1 = await preparer({ articles: [{ id: riz.id, quantite: 1 }], mode: 'livraison', adresse: 'Kaloum' }, 'TEST-PP-F');
  moi = pro;
  assert.equal((await appel(`COM/recus/${l1}/remise`, { code: await codeDe(l1) })).statut, 409);
  assert.equal((await appel(`COM/recus/${l1}/prete`, {})).statut, 200);
  const admin = async (id, action, corps = {}, qui = chef) => { moi = qui; const r = await fetch(`http://127.0.0.1:${serveur.address().port}/p/admin/commandes/${id}/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }); return r.status; };
  assert.equal(await admin(l1, 'livree', {}, pro), 403);
  assert.equal(await admin(l1, 'recuperee'), 200);
  assert.equal(await admin(l1, 'livree'), 200);
  // Livraison : 10 000 GNF payés par le client, gardés par Moftal ; gratuite dès 3 produits
  const [[fiche]] = await sequelize.query('SELECT montant, frais_livraison FROM paiements_pro WHERE id = :id', { replacements: { id: l1 } });
  assert.deepEqual([Number(fiche.montant), Number(fiche.frais_livraison)], [60000, 10000]);
  assert.equal(await solde('COM'), 100000);
  assert.equal(await admin(l1, 'debloquer', {}), 400);
  assert.equal(await admin(l1, 'debloquer', { raison: 'Client injoignable' }), 200);
  assert.equal(await admin(l1, 'annuler', { raison: 'x' }), 409);
  assert.equal(await solde('COM'), 150000);
  moi = client;
  // Annulée par Moftal avant l'enlèvement : l'article retourne en stock ; déjà partie : non
  const avant = await stock();
  const l0 = await preparer({ articles: [{ id: riz.id, quantite: 1 }] }, 'TEST-PP-J');
  assert.equal(await stock(), avant - 1);
  assert.equal(await admin(l0, 'annuler', { raison: 'Client injoignable' }), 200);
  assert.equal(await stock(), avant);
  await sequelize.query('UPDATE commerce_products SET stock = 10 WHERE id = :id', { replacements: { id: riz.id } });
  moi = client;
  const trois = await appel('COM', { ...tel, mode: 'livraison', adresse: 'Ratoma', articles: [{ id: riz.id, quantite: 3 }] });
  assert.deepEqual([trois.montant, trois.fraisLivraison], [150000, 0]);

  // Pas disponible : rien pour le pro, remboursement à faire par l'admin
  moi = pro;
  assert.equal((await appel(`COM/recus/${c2.id}/indisponible`, {})).statut, 200);
  assert.equal(await stock(), 10); // l'article n'existe pas chez le pro : rien n'est remis en stock
  assert.equal(await admin(c2.id, 'livree'), 409);
  assert.equal(await admin(c2.id, 'remboursee'), 200);
  assert.equal(await solde('COM'), 150000);
  // La vente refusée est annulée dans la gestion ; celle annulée par Moftal aussi ; les autres restent
  assert.equal((await ventes()).filter((v) => v.annulee).length, 2);

  // Producteur, fournisseur, vendeur, restaurant : la fiche suit la commande jusqu'au bout
  await sequelize.query("UPDATE resto_dishes SET disponible = true WHERE tenant_code = 'TEST-PP-RES'");
  const metiers = { PRO: ['producer', 'producer_products', 'prix_unitaire', 'producer_orders', ['en_attente', 'pret', 'livre']], FOU: ['supplier', 'supplier_products', 'prix_detail', 'supplier_orders', ['en_attente', 'en_cours', 'livree']], VEN: ['vendor', 'retailer_products', 'prix_vente', 'retailer_sales', [undefined, undefined, undefined]], RES: ['restaurant', null, null, 'resto_orders', ['nouvelle', 'pret', 'servi']] };
  for (const [c, [type, table, prix, fiches, [avantF, preteF, finF]]] of Object.entries(metiers)) {
    let article = plat.id;
    if (table) {
      comptes[c] = await Compte.create({ type, name: `Test ${c}`, ownerNumeroH: 'TEST-PP-PRO', status: 'approved', isActive: true, tenant_code: `TEST-PP-${c}`, planType: 'full', subscriptionStatus: 'active', subscriptionValidUntil: new Date(Date.now() + 864e5) });
      await sequelize.query("INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES (:c, :type, :c, 'TEST-PP-PRO', true)", { replacements: { c: `TEST-PP-${c}`, type } });
      [[{ id: article }]] = await sequelize.query(`INSERT INTO ${table} (tenant_code, nom, ${prix}, stock, is_active) VALUES (:c, 'Mil', 20000, 9, true) RETURNING id`, { replacements: { c: `TEST-PP-${c}` } });
    }
    const derniere = async () => (await sequelize.query(`SELECT * FROM ${fiches} WHERE tenant_code = :c ORDER BY id DESC LIMIT 1`, { replacements: { c: `TEST-PP-${c}` }, type: sequelize.QueryTypes.SELECT }))[0];
    const restant = async () => table && Number((await sequelize.query(`SELECT stock FROM ${table} WHERE id = :article`, { replacements: { article }, type: sequelize.QueryTypes.SELECT }))[0].stock);
    moi = client;
    const o = await appel(c, { ...tel, articles: [{ id: article, quantite: 2 }], mode: 'livraison', adresse: 'Dixinn' });
    assert.equal(o.fraisLivraison, 10000);
    assert.equal(await paiements.debloquerPaiement(await payer(o.id, `TEST-PP-${c}1`)), true);
    const f = await derniere();
    assert.equal(Number(f.montant_total ?? f.total), o.montant - 10000); // la livraison reste à Moftal
    assert.equal(f.statut, avantF);
    if (table) assert.equal(await restant(), 7);
    moi = pro; assert.equal((await appel(`${c}/recus/${o.id}/prete`, {})).statut, 200);
    assert.equal((await derniere()).statut, preteF);
    assert.equal(await admin(o.id, 'recuperee'), 200);
    assert.equal((await derniere()).statut, finF);
    if (table) assert.equal(await restant(), 7); // jamais sorti deux fois
    moi = client;
    const o2 = await appel(c, { ...tel, articles: [{ id: article, quantite: 1 }] });
    assert.equal(await paiements.debloquerPaiement(await payer(o2.id, `TEST-PP-${c}2`)), true);
    const f2 = await derniere();
    assert.equal(await admin(o2.id, 'annuler', { raison: 'x' }), 200);
    if (table) assert.equal(await restant(), 7);
    if (fiches === 'retailer_sales') assert.equal((await derniere()).id, f.id); else assert.match((await derniere()).statut, /^annule/);
    assert.notEqual(f2.id, f.id);
  }

  // « Prêt » dit depuis la gestion du producteur prévient aussi Moftal ; « livré » à la main est refusé
  app.use('/gp', (await import('../src/routes/producer-management.js')).default);
  moi = client;
  const [[mil]] = await sequelize.query("SELECT id FROM producer_products WHERE tenant_code = 'TEST-PP-PRO'");
  const o3 = await appel('PRO', { ...tel, articles: [{ id: mil.id, quantite: 1 }] });
  await paiements.debloquerPaiement(await payer(o3.id, 'TEST-PP-PRO3'));
  moi = pro;
  const [[f3]] = await sequelize.query("SELECT id FROM producer_orders WHERE tenant_code = 'TEST-PP-PRO' ORDER BY id DESC LIMIT 1");
  const dire = async (statut) => (await fetch(`http://127.0.0.1:${serveur.address().port}/gp/TEST-PP-PRO/orders/${f3.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ statut }) })).status;
  assert.deepEqual([await dire('livre'), await dire('en_production'), await dire('pret'), await dire('annule')], [409, 200, 200, 409]);
  const [[s3]] = await sequelize.query('SELECT statut FROM paiements_pro WHERE id = :id', { replacements: { id: o3.id } });
  assert.equal(s3.statut, 'prete');

  // 5 essais de code, puis même le bon est refusé
  const l2 = await preparer({ articles: [{ id: riz.id, quantite: 1 }] }, 'TEST-PP-G');
  const bon = await codeDe(l2);
  moi = pro;
  for (let i = 0; i < 5; i += 1) await appel(`COM/recus/${l2}/remise`, { code: 'faux' });
  assert.equal((await appel(`COM/recus/${l2}/remise`, { code: bon })).statut, 409);

  {
  const outils = await import('../src/utils/paiementsPro.js');
  const [[{ stock: gardeStock }]] = await sequelize.query('SELECT stock FROM commerce_products WHERE id = :id', { replacements: { id: riz.id } });
  await sequelize.query('UPDATE commerce_products SET stock = 50 WHERE id = :id', { replacements: { id: riz.id } });
  // Minimum pour la livraison offerte : écrit par l'admin seulement ; vide = 3 produits suffisent
  const regler = async (qui, minimum) => { moi = qui; return fetch(`http://127.0.0.1:${serveur.address().port}/p/admin/livraison`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minimum }) }).then((x) => x.status); };
  const fraisPour3 = async () => { moi = client; return (await appel('COM', { ...tel, mode: 'livraison', adresse: 'Ratoma', articles: [{ id: riz.id, quantite: 3 }] })).fraisLivraison; };
  assert.equal(await regler(client, '200000'), 403);
  for (const faux of ['', '-5', 'abc', '99999999']) assert.equal(await regler(chef, faux), 400);
  assert.equal(await regler(chef, '150 001'), 200);
  assert.equal(await fraisPour3(), 10000);
  assert.equal(await regler(chef, '150000'), 200);
  assert.equal(await fraisPour3(), 0);
  assert.equal(await regler(chef, '0'), 200);

  // 3 jours sans réponse : payé une seule fois ; jamais avant, ni quand un problème est signalé
  const soldeAvant = await solde('COM');
  const livrer = async (ref) => { const id = await preparer({ articles: [{ id: riz.id, quantite: 1 }], mode: 'livraison', adresse: 'Kaloum' }, ref); assert.equal(await admin(id, 'livree'), 200); return id; };
  const silence = await livrer('TEST-PP-S1'), litige = await livrer('TEST-PP-S2'), recente = await livrer('TEST-PP-S3');
  const enRoute = await preparer({ articles: [{ id: riz.id, quantite: 1 }], mode: 'livraison', adresse: 'Kaloum' }, 'TEST-PP-S4');
  await sequelize.query("UPDATE paiements_pro SET livre_le = NOW() - INTERVAL '73 hours' WHERE id IN (:ids)", { replacements: { ids: [silence, litige] } });
  await sequelize.query("UPDATE paiements_pro SET livre_le = NOW() - INTERVAL '71 hours' WHERE id = :recente", { replacements: { recente } });
  assert.equal(await outils.signalerProbleme(litige, 'Produit cassé'), true);
  const payees = await Promise.all([outils.payerCommandesSansReponse(), outils.payerCommandesSansReponse()]);
  assert.equal(payees[0] + payees[1], 1);
  assert.equal(await solde('COM'), soldeAvant + 50000);
  const etats = await sequelize.query('SELECT id, statut, debloque_par FROM paiements_pro WHERE id IN (:ids)', { replacements: { ids: [silence, litige, recente, enRoute] }, type: sequelize.QueryTypes.SELECT });
  const etat = (id) => etats.find((x) => x.id === id);
  assert.deepEqual([silence, litige, recente, enRoute].map((id) => etat(id).statut), ['validee', 'livree', 'livree', 'paye']);
  assert.equal(etat(silence).debloque_par, 'auto');
  for (const id of [litige, recente, enRoute]) assert.equal(await admin(id, 'annuler', { raison: 'fin du test' }), 200);
  await sequelize.query('UPDATE commerce_products SET stock = :s WHERE id = :id', { replacements: { id: riz.id, s: gardeStock } });
  }

  // Échange : le vendeur sans établissement est payé sur son compte, par le même chemin
  const vendeur = { numeroH: 'TEST-PP-VEND', role: 'user' };
  await Compte.destroy({ where: { ownerNumeroH: vendeur.numeroH } });
  await sequelize.query("DELETE FROM exchange_products WHERE title = 'Test PP miel'");
  await User.findOrCreate({ where: { numeroH: vendeur.numeroH }, defaults: { password: 'x12345', prenom: 'T', nomFamille: 'T', genre: 'FEMME', generation: 'G96', type: 'vivant', isActive: true } });
  const compteV = await Compte.create({ type: 'moftal_vendor', name: 'Test Vendeur', ownerNumeroH: vendeur.numeroH, status: 'approved', isActive: true, subSector: 'primaire', subscriptionStatus: 'active', subscriptionValidUntil: new Date(Date.now() + 864e5) });
  const { randomUUID } = await import('node:crypto');
  const miel = randomUUID();
  await (await M('ExchangeProduct')).create({ id: miel, title: 'Test PP miel', description: 'x', category: 'primaire', price: 40000, currency: 'GNF', numeroH: vendeur.numeroH, createdBy: vendeur.numeroH, isActive: true });
  moi = client;
  const pe = async (chemin, corps) => { const r = await fetch(`http://127.0.0.1:${serveur.address().port}/p/${chemin}`, { method: corps ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) }); return { statut: r.status, ...(await r.json()) }; };
  assert.equal((await pe(`echange/${miel}/options`)).genre, 'commande');
  const e1 = await pe(`echange/${miel}`, { ...tel, quantite: 2, mode: 'livraison', adresse: 'Matam' });
  assert.equal(e1.montant, 90000);
  assert.equal(await paiements.debloquerPaiement(await payer(e1.id, 'TEST-PP-H')), true);
  moi = vendeur;
  const [vu] = (await pe('vendeur/recus')).paiements;
  assert.deepEqual([vu.montant, vu.nom, vu.telephone], [80000, null, null]);
  moi = pro; assert.equal((await pe(`vendeur/recus/${e1.id}/prete`, {})).statut, 404);
  moi = client; assert.equal(await filmer(e1.id), 409); // pas encore en route
  assert.equal(await admin(e1.id, 'recuperee'), 200);
  moi = client; assert.equal(await filmer(e1.id), 200);
  assert.equal(Number((await Wallet.findOne({ where: { proAccountId: compteV.id } })).solde), 80000);
  // abonnement fini : il sait qu'une commande attend, sans la voir
  const e2 = await pe(`echange/${miel}`, { ...tel, quantite: 1 });
  assert.equal(await paiements.debloquerPaiement(await payer(e2.id, 'TEST-PP-I')), true);
  await compteV.update({ subscriptionValidUntil: new Date(Date.now() - 864e5) });
  moi = vendeur;
  const ferme = await pe('vendeur/recus');
  assert.deepEqual([ferme.paiements.length, ferme.verrouillees], [0, 1]);
  await sequelize.query("DELETE FROM paiements_pro WHERE tenant_code LIKE 'ECHANGE-%'");
  await sequelize.query('DELETE FROM exchange_products WHERE id = :miel', { replacements: { miel } });
  await Wallet.destroy({ where: { proAccountId: compteV.id } });
  await compteV.destroy();
  await User.destroy({ where: { numeroH: vendeur.numeroH } });

  // Plafond de 20 millions, commandes en attente comprises
  await Wallet.update({ solde: 19_960_000 }, { where: { proAccountId: comptes.COM.id } });
  moi = client;
  assert.equal((await appel('COM', { ...tel, articles: [{ id: riz.id, quantite: 1 }] })).statut, 409);

  // Retraits : 1 mois, 100 000 GNF, un par semaine, frais connus avant de payer
  const retraits = (await import('../src/routes/withdrawalRequests.js')).default;
  const Retrait = await M('ProWithdrawalRequest');
  await sequelize.query("DELETE FROM moftal_pay_reglages WHERE cle = 'frais_paiement_pct'").catch(() => {});
  await Retrait.destroy({ where: { ownerNumeroH: 'TEST-PP-PRO' } });
  app.use('/r', retraits);
  const r2 = async (chemin, method, corps) => { const r = await fetch(`http://127.0.0.1:${serveur.address().port}/r${chemin}`, { method, headers: { 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) }); return { statut: r.status, ...(await r.json()) }; };
  const demander = (montant) => { moi = pro; return r2('/', 'POST', { proAccountId: comptes.COM.id, montant, coordonneesPaiement: '620000000' }); };
  assert.equal((await demander(100000)).statut, 403); // compte créé aujourd'hui
  await sequelize.query("UPDATE professional_accounts SET created_at = NOW() - INTERVAL '40 days' WHERE id = :id", { replacements: { id: comptes.COM.id } });
  assert.equal((await demander(99999)).statut, 400);
  const d = await demander(100000);
  assert.equal(d.statut, 200);
  moi = chef;
  assert.equal((await r2(`/admin/${d.demandeId}/valider`, 'PUT')).statut, 409); // frais pas encore écrits
  assert.equal((await r2('/admin/frais', 'PUT', { fraisPct: '' })).statut, 400);
  moi = pro;
  assert.equal((await r2('/admin/frais', 'PUT', { fraisPct: 0 })).statut, 403);
  moi = chef;
  assert.equal((await r2('/admin/frais', 'PUT', { fraisPct: '2,5' })).fraisPct, 2.5);
  const valide = await r2(`/admin/${d.demandeId}/valider`, 'PUT');
  assert.deepEqual([valide['reçu'].frais, valide['reçu'].commission, valide['reçu'].montantNet], [2500, 1000, 96500]);
  assert.match((await demander(100000)).message, /semaine/);
  await sequelize.query("DELETE FROM moftal_pay_reglages WHERE cle = 'frais_paiement_pct'");
  await Retrait.destroy({ where: { ownerNumeroH: 'TEST-PP-PRO' } });

  // Annonces : la réponse d'un pro reste privée
  const annonces = (await import('../src/routes/annoncesPro.js')).default;
  app.use('/a', annonces);
  const a2 = async (chemin, corps) => { const r = await fetch(`http://127.0.0.1:${serveur.address().port}/a${chemin}`, { method: corps ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) }); return { statut: r.status, ...(await r.json()) }; };
  await Compte.create({ type: 'clinic', name: 'Test Autre', ownerNumeroH: 'TEST-PP-PRO2', status: 'approved', isActive: true });
  moi = client; assert.equal((await a2('/')).statut, 403);
  moi = pro; assert.equal((await a2('/', { titre: 'x', message: 'y' })).statut, 403);
  moi = chef; assert.equal((await a2('/', { titre: 'Test PP', message: 'Maintenance dimanche' })).statut, 201);
  const ida = (await a2('/')).annonces.find((x) => x.titre === 'Test PP').id;
  moi = pro; assert.equal((await a2(`/${ida}/reponses`, { texte: 'Bien reçu' })).statut, 201);
  moi = { numeroH: 'TEST-PP-PRO2', role: 'user' };
  assert.equal((await a2('/')).annonces.find((x) => x.id === ida).reponses.length, 0);
  moi = chef; assert.equal((await a2('/')).annonces.find((x) => x.id === ida).reponses[0].texte, 'Bien reçu');
  await sequelize.query("DELETE FROM annonces_pro WHERE titre = 'Test PP'");
  await Compte.destroy({ where: { ownerNumeroH: 'TEST-PP-PRO2' } });

  // Le dernier article payé par deux clients au même instant : le pro et l'admin sont prévenus,
  // et un troisième client ne peut plus payer
  await sequelize.query('UPDATE commerce_products SET stock = 1 WHERE id = :id', { replacements: { id: riz.id } });
  moi = client;
  const derniers = [];
  for (let n = 0; n < 3; n++) derniers.push((await appel('COM', { ...tel, articles: [{ id: riz.id, quantite: 1 }] })).id);
  const payes = [await payer(derniers[0], 'TEST-PP-D1'), await payer(derniers[1], 'TEST-PP-D2')];
  for (const p of payes) await paiements.debloquerPaiement(p);
  assert.match((await paiements.computeAmountForPurpose('paiement_pro', derniers[2], moi)).error || '', /il n'en reste plus/);
  const manques = (await sequelize.query('SELECT articles FROM paiements_pro WHERE id IN (:ids)', { replacements: { ids: derniers }, type: sequelize.QueryTypes.SELECT })).map((x) => x.articles[0].manque || 0);
  assert.deepEqual(manques.sort(), [0, 0, 1]);
  let alerte;
  for (let n = 0; n < 30 && !alerte; n++) { await new Promise((r) => setTimeout(r, 100)); [alerte] = await sequelize.query("SELECT message FROM notifications WHERE recipient_numero_h = 'TEST-PP-PRO' AND message LIKE '%dans votre stock%'", { type: sequelize.QueryTypes.SELECT }); }
  assert.match(alerte?.message || '', /il manque 1 × Riz/);
});
