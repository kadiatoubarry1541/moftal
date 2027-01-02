// Un rendez-vous ou une commande acceptés arrivent seuls dans la gestion, et
// seuls les vrais clients peuvent donner un avis.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('rendez-vous, commandes et avis', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const client = { numeroH: 'TEST-VG-CLIENT', prenom: 'Awa', nomFamille: 'Test' };
  const pro = { numeroH: 'TEST-VG-PRO', prenom: 'Patron', nomFamille: 'Test' };
  const admin = { numeroH: 'TEST-VG-ADMIN', prenom: 'Chef', nomFamille: 'Test', role: 'admin' };
  const autre = { numeroH: 'TEST-VG-AUTRE', prenom: 'Curieux', nomFamille: 'Test' };
  let moi = client;
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = moi; req.userId = moi.numeroH; next(); } } });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js'))) await import(new URL(f, modeles).href);
  const { sequelize } = await import('../src/config/database.js');
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  for (const m of ['User', 'Supplier', 'ProfessionalAccount', 'Appointment', 'Notification', 'ExchangeProduct', 'Payment']) await (await import(new URL(`${m}.js`, modeles).href)).default.sync();
  await creerTablesManquantesSecondaires();
  await initAllTables();
  const { default: User } = await import('../src/models/User.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: ExchangeProduct } = await import('../src/models/ExchangeProduct.js');
  const app = express();
  app.use(express.json());
  for (const [chemin, f] of [['/rdv', 'appointments'], ['/echange', 'exchange'], ['/avis', 'avis']]) app.use(chemin, (await import(`../src/routes/${f}.js`)).default);
  const serveur = app.listen(0);

  const sql = (q, replacements = {}) => sequelize.query(q, { replacements, type: sequelize.QueryTypes.SELECT });
  const nettoyer = async () => {
    for (const q of [
      ...['beauty_bookings', 'beauty_clients', 'commerce_sales', 'commerce_clients', 'commerce_stock_movements', 'commerce_products', 'gestion_liens', 'paiements_pro'].map((x) => `DELETE FROM ${x} WHERE tenant_code LIKE 'TEST-VG-%'`),
      "DELETE FROM avis_verifies WHERE numero_h LIKE 'TEST-VG-%'", "DELETE FROM exchange_orders WHERE buyer_numero_h LIKE 'TEST-VG-%'", "DELETE FROM exchange_products WHERE numero_h LIKE 'TEST-VG-%'",
      "DELETE FROM notifications WHERE recipient_numero_h LIKE 'TEST-VG-%'", "DELETE FROM appointments WHERE patient_numero_h LIKE 'TEST-VG-%'",
      "DELETE FROM management_tenants WHERE tenant_code LIKE 'TEST-VG-%'", "DELETE FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-VG-%'", "DELETE FROM users WHERE numero_h LIKE 'TEST-VG-%'",
    ]) await sequelize.query(q).catch(() => {});
  };
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  for (const u of [client, pro, autre]) await User.create({ ...u, type: 'vivant', password: 'x', genre: 'FEMME', isActive: true });
  const compte = (type, code, planType = 'full') => ProfessionalAccount.create({
    type, name: `TEST ${code}`, status: 'approved', isActive: true, subscriptionStatus: 'active', subscriptionValidUntil: new Date(Date.now() + 9e8), planType, tenant_code: code, ownerNumeroH: pro.numeroH,
  });
  for (const c of ['SALON', 'SIMPLE', 'BOUTIQUE']) await sequelize.query(`INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h) VALUES ('TEST-VG-${c}', 'commerce', 'TEST', 'TEST-VG-PRO')`);
  const salon = await compte('beauty', 'TEST-VG-SALON');
  const simple = await compte('beauty', 'TEST-VG-SIMPLE', 'visibility');
  const boutique = await compte('commerce', 'TEST-VG-BOUTIQUE');

  const appel = async (qui, methode, chemin, corps) => {
    moi = qui;
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, { method: methode, headers: { 'Content-Type': 'application/json' }, body: corps ? JSON.stringify(corps) : undefined });
    return { code: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const reserver = async (c, date, heure) => {
    const r = await appel(client, 'POST', '/rdv/book', { professionalAccountId: c.id, type: 'written', appointmentDate: date, appointmentTime: heure, service: 'Tresses' });
    assert.ok(r.appointment?.id, r.message);
    return r.appointment.id;
  };

  await t.test('rendez-vous accepté : dans la gestion, un seul client, annulé si refusé', async () => {
    const a = await reserver(salon, jour(3), '10:00');
    assert.equal((await sql("SELECT 1 FROM beauty_bookings WHERE tenant_code='TEST-VG-SALON'")).length, 0, 'rien avant la réponse du pro');
    assert.equal((await appel(pro, 'POST', `/rdv/accept/${a}`, {})).dansGestion, true);
    const b = await reserver(salon, jour(4), '11:00');
    await appel(pro, 'POST', `/rdv/accept/${b}`, {});
    const lignes = await sql("SELECT client_nom, heure_rdv, statut FROM beauty_bookings WHERE tenant_code='TEST-VG-SALON' ORDER BY id");
    assert.deepEqual(lignes.map((l) => [l.client_nom, l.heure_rdv, l.statut]), [['Awa Test', '10:00', 'confirme'], ['Awa Test', '11:00', 'confirme']]);
    assert.equal((await sql("SELECT 1 FROM beauty_clients WHERE tenant_code='TEST-VG-SALON'")).length, 1);
    await appel(pro, 'POST', `/rdv/reject/${b}`, {});
    assert.equal((await sql("SELECT statut FROM beauty_bookings WHERE tenant_code='TEST-VG-SALON' ORDER BY id DESC LIMIT 1"))[0].statut, 'annule');
    assert.equal((await appel(client, 'POST', '/avis', { source: 'rendez_vous', sourceId: a, note: 5 })).code, 409, 'pas d’avis avant le jour du rendez-vous');
  });

  await t.test('formule Visibilité : accepté, rien dans une gestion qu’il n’a pas', async () => {
    const r = await appel(pro, 'POST', `/rdv/accept/${await reserver(simple, jour(2), '09:00')}`, {});
    assert.equal(r.success, true, r.message);
    assert.equal(r.dansGestion, null);
    assert.equal((await sql("SELECT 1 FROM beauty_bookings WHERE tenant_code='TEST-VG-SIMPLE'")).length, 0);
  });

  await t.test('commande livrée : vente et stock, sans les contacts du client ; annulée : pas de vente', async () => {
    const [p] = await sql("INSERT INTO commerce_products (tenant_code, nom, prix_vente, stock) VALUES ('TEST-VG-BOUTIQUE', 'Riz', 1000, 10) RETURNING id");
    await sequelize.query('ALTER TABLE exchange_products ADD COLUMN IF NOT EXISTS source_gestion VARCHAR(80)');
    const annonce = await ExchangeProduct.create({ title: 'Riz', description: 'Riz', price: 1000, currency: 'FG', category: 'primaire', numeroH: pro.numeroH, isActive: true, isAvailable: true, createdBy: pro.numeroH });
    await sequelize.query('UPDATE exchange_products SET source_gestion = :s WHERE id = :id', { replacements: { s: `commerce_products:${p.id}`, id: annonce.id } });
    const commander = async () => {
      const r = await appel(client, 'POST', `/echange/products/${annonce.id}/commander`, { quantite: 3, telephone: '621 33 44 55', adresse: 'Kaloum', message: 'sonnette cassée' });
      assert.equal(r.success, true, r.message);
      return (await sql("SELECT MAX(id) AS id FROM exchange_orders WHERE buyer_numero_h='TEST-VG-CLIENT'"))[0].id;
    };
    const suivre = (id, statut, qui = pro) => appel(qui, 'PATCH', `/echange/orders/${id}`, { statut });
    const etat = async () => ({
      stock: (await sql('SELECT stock FROM commerce_products WHERE id=:id', { id: p.id }))[0].stock,
      ventes: (await sql("SELECT total::int AS total FROM commerce_sales WHERE tenant_code='TEST-VG-BOUTIQUE'")).map((v) => v.total),
      clients: (await sql("SELECT telephone FROM commerce_clients WHERE tenant_code='TEST-VG-BOUTIQUE'")).length,
    });
    const un = await commander();
    assert.equal((await suivre(un, 'acceptee')).success, true);
    assert.deepEqual(await etat(), { stock: 10, ventes: [], clients: 0 });
    assert.equal((await appel(client, 'POST', '/avis', { source: 'commande', sourceId: un, note: 4 })).code, 409, 'pas d’avis avant la livraison');
    assert.equal((await suivre(un, 'livree')).code, 403, 'Moftal confirme la livraison');
    assert.equal((await suivre(un, 'livree', admin)).dansGestion, true);
    await suivre(un, 'livree', admin);
    const [vente] = await sql("SELECT client_nom, notes, items::text AS items FROM commerce_sales WHERE tenant_code='TEST-VG-BOUTIQUE'");
    assert.equal(vente.client_nom, 'Client Moftal');
    assert.doesNotMatch(JSON.stringify(vente), /Awa|621|Kaloum|sonnette/, 'aucun contact du client dans la gestion');
    assert.deepEqual(await etat(), { stock: 7, ventes: [3000], clients: 0 });
    const deux = await commander();
    await suivre(deux, 'acceptee');
    await suivre(deux, 'annulee');
    assert.deepEqual(await etat(), { stock: 7, ventes: [3000], clients: 0 });

    assert.equal((await appel(autre, 'POST', '/avis', { source: 'commande', sourceId: un, note: 1 })).code, 404, 'seulement l’acheteur');
    assert.equal((await appel(client, 'POST', '/avis', { source: 'commande', sourceId: un, note: 5, commentaire: 'Appelez le 621 33 44 55' })).code, 400);
    assert.equal((await appel(client, 'POST', '/avis', { source: 'commande', sourceId: un, note: 4, commentaire: 'Bon riz' })).code, 201);
    assert.equal((await appel(client, 'POST', '/avis', { source: 'commande', sourceId: un, note: 1 })).code, 409, 'un seul avis');
    const site = await appel(autre, 'GET', '/avis/site/TEST-VG-BOUTIQUE');
    assert.deepEqual([site.total, site.moyenne, site.avis[0].auteur], [1, 4, 'Awa T.']);
    assert.equal(JSON.stringify(site).includes('TEST-VG-CLIENT'), false, 'le numéro du client reste privé');
    const { preparerPaiementsPro } = await import('../src/utils/paiementsPro.js');
    await preparerPaiementsPro();
    const [achat] = await sql("INSERT INTO paiements_pro (tenant_code, pro_account_id, payeur, nom, genre, montant, statut) VALUES ('TEST-VG-BOUTIQUE', :c, 'TEST-VG-CLIENT', 'Awa', 'commande', 5000, 'livree') RETURNING id", { c: boutique.id });
    const noter = () => appel(client, 'POST', '/avis', { source: 'achat', sourceId: achat.id, note: 5 });
    assert.equal((await noter()).code, 409, 'achat payé : avis seulement après la confirmation du client');
    await sequelize.query("UPDATE paiements_pro SET statut = 'validee' WHERE id = :id", { replacements: { id: achat.id } });
    assert.equal((await noter()).code, 201);
    assert.equal((await appel(pro, 'DELETE', `/avis/${site.avis[0].id}`)).code, 404, 'le pro ne retire pas un avis');
    assert.equal((await appel(pro, 'GET', '/avis/admin')).code, 403);
    const liste = await appel(admin, 'GET', '/avis/admin?q=bon%20RIZ');
    assert.deepEqual(liste.avis.map((a) => a.id), [site.avis.find((a) => a.commentaire).id]);
    const injure = liste.avis[0].id;
    assert.equal((await appel(admin, 'DELETE', `/avis/${injure}`)).code, 200);
    const apres = await appel(autre, 'GET', '/avis/site/TEST-VG-BOUTIQUE');
    assert.deepEqual([apres.total, apres.moyenne], [1, 5], 'retiré : plus affiché, plus compté dans la note');
    assert.equal((await appel(client, 'DELETE', `/avis/${injure}`)).code, 404);
    assert.equal((await appel(client, 'POST', '/avis', { source: 'commande', sourceId: un, note: 1 })).code, 409, 'un avis retiré ne se republie pas');
  });

  await t.test('école : rendez-vous lus dans la gestion ; patient et parent peuvent donner un avis', async () => {
    for (const [c, type] of [['ECOLE', 'school'], ['CLINIQUE', 'clinic']]) {
      await sequelize.query(`INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h) VALUES ('TEST-VG-${c}', '${type}', 'TEST', 'TEST-VG-PRO')`);
    }
    const ecole = await compte('school', 'TEST-VG-ECOLE');
    await compte('clinic', 'TEST-VG-CLINIQUE');
    const a = await reserver(ecole, jour(5), '09:00');
    assert.deepEqual((await appel(pro, 'GET', '/rdv/gestion/TEST-VG-ECOLE')).rendezVous, [], 'rien avant la réponse');
    await appel(pro, 'POST', `/rdv/accept/${a}`, {});
    const lus = (await appel(pro, 'GET', '/rdv/gestion/TEST-VG-ECOLE')).rendezVous;
    assert.deepEqual(lus.map((r) => [r.patientName, r.appointmentTime, r.service]), [['Awa Test', '09:00', 'Tresses']]);
    assert.equal((await appel(autre, 'GET', '/rdv/gestion/TEST-VG-ECOLE')).code, 403);

    const [p] = await sql("INSERT INTO clinic_patients (tenant_code, nom, prenom, numero_h) VALUES ('TEST-VG-CLINIQUE', 'Test', 'Awa', 'TEST-VG-CLIENT') RETURNING id");
    const [e] = await sql("INSERT INTO school_students (tenant_code, nom, prenom, parent_numero_h) VALUES ('TEST-VG-ECOLE', 'Test', 'Petit', 'TEST-VG-CLIENT') RETURNING id");
    await sequelize.query("INSERT INTO school_members (tenant_code, numero_h, role, is_active) VALUES ('TEST-VG-ECOLE', 'TEST-VG-CLIENT', 'parent', true)");
    assert.equal((await appel(client, 'POST', '/avis', { source: 'patient', sourceId: p.id, note: 5 })).code, 409, 'jamais venue');
    await sequelize.query("INSERT INTO clinic_appointments_mgmt (tenant_code, patient_id, date_rdv, statut) VALUES ('TEST-VG-CLINIQUE', :id, CURRENT_DATE, 'confirmed')", { replacements: { id: p.id } });
    for (const [source, sourceId, code] of [['patient', p.id, 'CLINIQUE'], ['eleve', e.id, 'ECOLE']]) {
      assert.equal((await appel(autre, 'POST', '/avis', { source, sourceId, note: 1 })).code, 404, 'pas une inconnue');
      const ok = await appel(client, 'POST', '/avis', { source, sourceId, note: 4 });
      assert.ok(ok.success, ok.message);
      assert.equal((await appel(client, 'GET', `/avis/site/TEST-VG-${code}`)).total, 1);
    }
    await sequelize.query('DELETE FROM clinic_appointments_mgmt WHERE patient_id = :id', { replacements: { id: p.id } });
    await sequelize.query("DELETE FROM clinic_patients WHERE tenant_code = 'TEST-VG-CLINIQUE'"); await sequelize.query("DELETE FROM school_students WHERE tenant_code = 'TEST-VG-ECOLE'"); await sequelize.query("DELETE FROM school_members WHERE tenant_code = 'TEST-VG-ECOLE'");
  });
});
