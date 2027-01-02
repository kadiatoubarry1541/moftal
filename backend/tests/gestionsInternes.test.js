// Gestions internes : montants, stocks, places et rapport du mois restent justes.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { lireNombre, normaliserNombres } from '../src/middleware/nombresGestion.js';

test('montants : « 5 000 GNF » est lu, un texte ou un négatif est refusé', () => {
  assert.equal(lireNombre('5 000 GNF'), 5000);
  assert.equal(lireNombre('12,5'), 12.5);
  const corps = { montant: '5 000', notes: 'dix', items: [{ prix_unitaire: '1 500', quantite: '2' }], delta: -3 };
  assert.equal(normaliserNombres(corps), null);
  assert.deepEqual(corps, { montant: 5000, notes: 'dix', items: [{ prix_unitaire: 1500, quantite: 2 }], delta: -3 });
  assert.match(normaliserNombres({ montant: 'abc' }), /écrivez un nombre/);
  assert.match(normaliserNombres({ items: [{ quantite: -2 }] }), /négatif/);
  assert.equal(normaliserNombres({ montant: '', prix: null }), null);
});

test('gestions internes sur une vraie base', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const moi = { numeroH: 'TEST-GEST-ADMIN', role: 'admin' };
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, {
    namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = moi; req.userId = moi.numeroH; next(); } },
  });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js'))) await import(new URL(f, modeles).href);
  const { sequelize } = await import('../src/config/database.js');
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  // Les comptes existent toujours avant les gestions : ce test marche aussi tout seul
  await (await import('../src/models/User.js')).default.sync();
  await (await import('../src/models/ProfessionalAccount.js')).default.sync();
  await creerTablesManquantesSecondaires();
  await initAllTables();
  // Un autre test a pu créer cette table avec seulement quelques colonnes
  for (const c of ['type', 'name', 'owner_numero_h', 'phone', 'email', 'logo_url', 'address', 'city', 'description']) {
    await sequelize.query(`ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS ${c} TEXT`);
  }
  await sequelize.query('ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true');

  const { nombresGestion } = await import('../src/middleware/nombresGestion.js');
  const app = express();
  app.use(express.json());
  app.use(/^\/api\/[a-z]+-mgmt(?=\/|$)/, nombresGestion);
  for (const [chemin, fichier] of [['transport-mgmt', 'transport-management'], ['restaurant-mgmt', 'restaurant-management'], ['commerce-mgmt', 'commerce-management'],
    ['retailer-mgmt', 'retailer-management'], ['producer-mgmt', 'producer-management'], ['immo-mgmt', 'immo-management'], ['juridique-mgmt', 'juridique-management'],
    ['clinic-mgmt', 'clinic-management'], ['school-mgmt', 'school-management'], ['madrasa-mgmt', 'madrasa-management'], ['mosque-mgmt', 'mosque-management'], ['reseau-mgmt', 'reseau-management'], ['commerce-public', 'commerce-public'], ['mairie-public', 'mairie-public'], ['artisan-mgmt', 'artisan-management'], ['beauty-mgmt', 'beauty-management'], ['mairie-mgmt', 'mairie-management'], ['ngo-mgmt', 'ngo-management']]) {
    app.use(`/api/${chemin}`, (await import(`../src/routes/${fichier}.js`)).default);
  }
  const serveur = app.listen(0);
  const C = 'TEST-GEST';
  const sql = async (q) => (await sequelize.query(q))[0];
  const tables = (await sql(`SELECT DISTINCT table_name AS n FROM information_schema.columns WHERE table_schema='public' AND column_name='tenant_code' AND table_name <> 'management_tenants'`)).map((x) => x.n);
  const nettoyer = async () => {
    for (let tour = 0; tour < 2; tour++) for (const n of tables) await sequelize.query(`DELETE FROM "${n}" WHERE tenant_code='${C}'`).catch(() => {});
    await sequelize.query(`DELETE FROM management_tenants WHERE tenant_code='${C}'`);
  };
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  await sql(`INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, phone, email, is_active) VALUES ('${C}', 'commerce', 'Test', 'TEST-GEST-PRO', '622000000', 'a@b.gn', true)`);
  const appel = async (methode, chemin, corps) => {
    const [module, ...reste] = chemin.split('/');
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/api/${module}/${C}/${reste.join('/')}`, { method: methode, headers: { 'Content-Type': 'application/json' }, body: corps ? JSON.stringify(corps) : undefined });
    return { code: r.status, ...(await r.json()) };
  };
  const ok = async (...a) => { const r = await appel(...a); assert.equal(r.success, true, `${a[0]} ${a[1]} : ${r.message}`); return r; };
  const rapport = async (m, mois = '') => (await ok('GET', `${m}/rapport?mois=${mois}`)).totalRecettes;

  await t.test('transport : jamais plus de places que le véhicule, rendues si annulé', async () => {
    await ok('POST', 'transport-mgmt/trips', { lieu_depart: 'Conakry', lieu_arrivee: 'Kindia', date_depart: '2030-01-01', prix: '50 000', places_total: 4 });
    const trajet = async () => (await ok('GET', 'transport-mgmt/trips')).trips[0];
    const id = (await trajet()).id;
    await ok('POST', 'transport-mgmt/bookings', { trip_id: id, client_nom: 'Awa', places: 3, montant: 150000 });
    assert.equal((await appel('POST', 'transport-mgmt/bookings', { trip_id: id, client_nom: 'Binta', places: 2 })).code, 409);
    assert.equal((await trajet()).places_restantes, 1);
    const resa = (await ok('GET', 'transport-mgmt/bookings')).bookings;
    assert.equal(resa.length, 1);
    for (let i = 0; i < 2; i++) await ok('PATCH', `transport-mgmt/bookings/${resa[0].id}`, { statut: 'annule' });
    assert.equal((await trajet()).places_restantes, 4);
    await ok('PATCH', `transport-mgmt/bookings/${resa[0].id}`, { statut: 'confirme' });
    assert.equal((await trajet()).places_restantes, 1);
    assert.equal(await rapport('transport-mgmt'), 150000);
  });

  await t.test('restaurant : la table se libère quand la commande est annulée', async () => {
    await ok('POST', 'restaurant-mgmt/tables', { numero: '1' });
    const table = async () => (await ok('GET', 'restaurant-mgmt/tables')).tables[0];
    const id = (await table()).id;
    for (let i = 0; i < 2; i++) await ok('POST', 'restaurant-mgmt/orders', { table_id: id, table_num: '1', items: [{ nom: 'Riz', prix: 20000, quantite: 1 }] });
    const [a, b] = (await ok('GET', 'restaurant-mgmt/orders')).orders;
    await ok('PATCH', `restaurant-mgmt/orders/${a.id}`, { statut: 'annule' });
    assert.equal((await table()).statut, 'occupee');
    await ok('PATCH', `restaurant-mgmt/orders/${b.id}`, { statut: 'servi' });
    assert.equal((await table()).statut, 'libre');
    assert.equal(await rapport('restaurant-mgmt'), 20000);
  });

  await t.test('commerce : dette visible, achat complet, quantité négative refusée', async () => {
    const p = (await ok('POST', 'commerce-mgmt/products', { nom: 'Savon', prix_vente: 1000, stock: 2, stock_min: 0 })).product;
    assert.equal(+p.stock_min, 0);
    assert.equal((await appel('POST', 'commerce-mgmt/sales', { items: [{ product_id: p.id, nom: 'Savon', prix_unitaire: 1000, quantite: -5 }] })).code, 400);
    await ok('PUT', `commerce-mgmt/products/${p.id}/stock`, { delta: -5 });
    await ok('PUT', `commerce-mgmt/products/${p.id}`, { nom: 'Savon noir' });
    const mv = (await ok('GET', `commerce-mgmt/products/${p.id}/movements`)).movements;
    assert.equal(mv.find((m) => m.reason === 'ajustement_manuel').delta, -2);
    const c = (await ok('POST', 'commerce-mgmt/clients', { nom: 'Mory' })).client;
    await ok('DELETE', `commerce-mgmt/clients/${c.id}`);
    await ok('POST', 'commerce-mgmt/sales', { client_nom: 'mory', est_credit: true, items: [{ nom: 'Riz', prix_unitaire: 7000, quantite: 1 }] });
    const clients = (await ok('GET', 'commerce-mgmt/clients')).clients;
    assert.equal(clients.length, 1);
    assert.equal(+clients[0].credit_total, 7000);
    assert.equal((await appel('POST', 'commerce-mgmt/purchases', { product_id: 999999999, quantite: 1 })).code, 404);
    await ok('POST', 'commerce-mgmt/purchases', { product_id: p.id, quantite: 3, prix_unitaire: 500 });
    const [q] = (await ok('GET', 'commerce-mgmt/products')).products;
    assert.deepEqual([q.nom, +q.stock, +q.prix_vente], ['Savon noir', 3, 1000]);
  });

  await t.test('vendeur : une vente à crédit compte quand elle est remboursée', async () => {
    await ok('POST', 'retailer-mgmt/sales', { client_nom: 'Sira', est_credit: true, items: [{ nom: 'Pagne', prix_unitaire: 90000, quantite: 1 }] });
    assert.equal(await rapport('retailer-mgmt'), 0);
    const [c] = (await ok('GET', 'retailer-mgmt/clients')).clients;
    await ok('PUT', `retailer-mgmt/clients/${c.id}/pay-credit`, { montant: 40000 });
    assert.equal(await rapport('retailer-mgmt'), 40000);
  });

  await t.test('producteur : livraison annulée, le stock revient', async () => {
    const p = (await ok('POST', 'producer-mgmt/products', { nom: 'Mangues', prix_unitaire: 100, stock: 10 })).product;
    const o = (await ok('POST', 'producer-mgmt/orders', { client_nom: 'Aly', product_id: p.id, quantite: 4, montant_total: 400 })).order;
    const stock = async () => +(await ok('GET', 'producer-mgmt/products')).products[0].stock;
    for (let i = 0; i < 2; i++) await ok('PATCH', `producer-mgmt/orders/${o.id}`, { statut: 'livre' });
    assert.equal(await stock(), 6);
    await ok('PATCH', `producer-mgmt/orders/${o.id}`, { statut: 'annule' });
    assert.equal(await stock(), 10);
  });

  await t.test('immobilier : le bien reste occupé tant qu\'il a un locataire', async () => {
    const [bien] = await sql(`INSERT INTO immo_properties (tenant_code, nom, statut) VALUES ('${C}', 'Villa', 'vacant') RETURNING id`);
    for (const nom of ['A', 'B']) await ok('POST', 'immo-mgmt/tenants', { nom, property_id: bien.id });
    const [l1, l2] = (await ok('GET', 'immo-mgmt/tenants')).tenants;
    const statut = async () => (await ok('GET', 'immo-mgmt/properties')).properties[0].statut;
    await ok('DELETE', `immo-mgmt/tenants/${l1.id}`);
    assert.equal(await statut(), 'occupe');
    await ok('DELETE', `immo-mgmt/tenants/${l2.id}`);
    assert.equal(await statut(), 'vacant');
  });

  await t.test('honoraires : chaque versement reste dans son mois', async () => {
    const d = (await ok('POST', 'juridique-mgmt/dossiers', { titre: 'Vente', honoraires: 900000 })).dossier;
    await sql(`UPDATE juridique_dossiers SET montant_paye=300000, updated_at='2025-03-10' WHERE id=${d.id}`);
    assert.equal(await rapport('juridique-mgmt', '2025-03'), 300000);
    await ok('PATCH', `juridique-mgmt/dossiers/${d.id}`, { prochaine_etape: 'Signature' });
    assert.equal(await rapport('juridique-mgmt', '2025-03'), 300000);
    assert.equal(await rapport('juridique-mgmt'), 0);
    await ok('PATCH', `juridique-mgmt/dossiers/${d.id}`, { montant_paye: 500000 });
    assert.equal(await rapport('juridique-mgmt', '2025-03'), 300000);
    assert.equal(await rapport('juridique-mgmt'), 200000);
  });

  await t.test('clinique : facture recalculée, payée dès la création, lit donné une seule fois', async () => {
    const f = (await ok('POST', 'clinic-mgmt/invoices', { lignes: [{ description: 'Soin', prix_unitaire: 10000, quantite: 2 }], remise: 5000, total: 1, statut: 'paye' })).invoice;
    assert.deepEqual([+f.total, +f.montant_paye, f.statut], [15000, 15000, 'paye']);
    const g = (await ok('POST', 'clinic-mgmt/invoices', { lignes: [{ prix_unitaire: 8000, quantite: 1 }] })).invoice;
    await ok('PUT', `clinic-mgmt/invoices/${g.id}`, { montant_paye: 3000 });
    assert.equal(await rapport('clinic-mgmt'), 18000);
    await ok('PUT', `clinic-mgmt/invoices/${g.id}`, { statut: 'paye' });
    assert.equal(await rapport('clinic-mgmt'), 23000);
    const pat = (await ok('POST', 'clinic-mgmt/patients', { nom: 'Bah', prenom: 'Awa', sexe: 'F', telephone: '', adresse: '', groupe_sanguin: '', allergies: '' })).patient;
    const lit = (await ok('POST', 'clinic-mgmt/beds', { numero: '1' })).bed;
    const envois = await Promise.all([1, 2].map(() => appel('POST', 'clinic-mgmt/admissions', { patient_id: pat.id, bed_id: lit.id })));
    assert.deepEqual(envois.map((r) => r.code).sort(), [200, 409]);
    assert.equal((await appel('DELETE', `clinic-mgmt/beds/${lit.id}`)).code, 400);
    const adm = envois.find((r) => r.success).admission;
    await ok('PUT', `clinic-mgmt/admissions/${adm.id}/discharge`, {});
    assert.equal((await appel('PUT', `clinic-mgmt/admissions/${adm.id}/discharge`, {})).code, 400);
  });

  await t.test('école : versements datés, note vérifiée, pas de bulletin vide', async () => {
    const e = (await ok('POST', 'school-mgmt/students', { nom: 'Diallo', prenom: 'Issa', matricule_automatique: true })).student;
    await ok('POST', 'school-mgmt/students', { nom: 'Sow', prenom: 'Sans note', matricule_automatique: true });
    const f = (await ok('POST', 'school-mgmt/fees', { student_id: e.id, montant: 100000 })).fee;
    await sql(`UPDATE school_fees SET montant_paye=40000, date_paiement='2025-02-05' WHERE id=${f.id}`);
    await ok('PUT', `school-mgmt/fees/${f.id}/pay`, { versement: 60000 });
    await ok('PUT', `school-mgmt/fees/${f.id}/pay`, {});
    assert.equal(await rapport('school-mgmt', '2025-02'), 40000);
    assert.equal(await rapport('school-mgmt'), 60000);
    assert.equal((await ok('GET', 'school-mgmt/dashboard')).feesCollected, 60000);
    assert.equal((await appel('POST', 'school-mgmt/grades', { student_id: e.id, matiere: 'Maths', note: 25, periode: 'Trim 1' })).code, 400);
    await ok('POST', 'school-mgmt/grades', { student_id: e.id, matiere: 'Maths', note: 15, periode: 'Trim 1' });
    assert.equal((await ok('POST', 'school-mgmt/bulletins/generate', { periode: 'Trim 1' })).generated, 1);
  });

  await t.test('madrasa : un bulletin par année, jamais dépublié', async () => {
    const e = (await ok('POST', 'madrasa-mgmt/students', { nom: 'Barry', prenom: 'Ali' })).student;
    await ok('POST', 'madrasa-mgmt/grades', { student_id: e.id, note: 10, periode: 'Trim 1', annee_scolaire: '2024-2025' });
    await ok('POST', 'madrasa-mgmt/grades', { student_id: e.id, note: 18, periode: 'Trim 1', annee_scolaire: '2025-2026' });
    await ok('POST', 'madrasa-mgmt/bulletins/generate', { periode: 'Trim 1', annee: '2024-2025', publish: true });
    await ok('POST', 'madrasa-mgmt/bulletins/generate', { periode: 'Trim 1', annee: '2025-2026' });
    await ok('POST', 'madrasa-mgmt/bulletins/generate', { periode: 'Trim 1', annee: '2024-2025' });
    const b = (await ok('GET', 'madrasa-mgmt/bulletins')).bulletins.map((x) => [x.annee_scolaire, +x.moyenne_generale, x.is_published]).sort();
    assert.deepEqual(b, [['2024-2025', 10, true], ['2025-2026', 18, false]]);
  });

  await t.test('madrasa : un enseignant n\'est jamais enregistré deux fois', async () => {
    const a = (await ok('POST', 'madrasa-mgmt/staff', { prenom: 'Awa', nom: 'Sow', telephone: '620 11 22 33' })).staff;
    assert.equal((await appel('POST', 'madrasa-mgmt/staff', { prenom: 'Awa', nom: 'Sow', telephone: '+224620112233' })).code, 409);
    await ok('PUT', `madrasa-mgmt/staff/${a.id}`, { prenom: 'Awa', nom: 'Sow', telephone: '620112233' });
  });

  await t.test('mosquée et réseau : enseignant et montant vérifiés aussi à la modification', async () => {
    const e = (await ok('POST', 'mosque-mgmt/quran-students', { nom: 'Barry' })).student;
    const id = e?.id ?? (await ok('GET', 'mosque-mgmt/quran-students')).students[0].id;
    assert.equal((await appel('PUT', `mosque-mgmt/quran-students/${id}`, { enseignant_id: 999999 })).code, 400);
    await ok('PUT', `mosque-mgmt/quran-students/${id}`, { niveau_coran: 'Avancé', enseignant_id: '' });
    await ok('POST', 'reseau-mgmt/cotisations', { membre_nom: 'Ali', montant: 5000 });
    const c = (await ok('GET', 'reseau-mgmt/cotisations')).cotisations[0];
    assert.equal((await appel('PUT', `reseau-mgmt/cotisations/${c.id}`, { montant: 0 })).code, 400);
  });

  await t.test('modifier et supprimer une fiche : clients, vente, réservation, champ obligatoire', async () => {
    const dernier = async (chemin, cle) => (await ok('GET', chemin))[cle][0];
    // Artisan : un nom ne peut pas être vidé, un prix vidé vaut 0, un client retiré disparaît
    await ok('POST', 'artisan-mgmt/services', { nom: 'Pose', prix_base: 5000 });
    const service = await dernier('artisan-mgmt/services', 'services');
    const vide = await appel('PUT', `artisan-mgmt/services/${service.id}`, { nom: '' });
    assert.deepEqual([vide.code, vide.message], [400, 'Remplissez le nom.']);
    await ok('PUT', `artisan-mgmt/services/${service.id}`, { nom: 'Pose porte', prix_base: '' });
    const apres = await dernier('artisan-mgmt/services', 'services');
    assert.deepEqual([apres.nom, +apres.prix_base], ['Pose porte', 0]);
    await ok('POST', 'beauty-mgmt/clients', { nom: 'Fanta' });
    const cliente = await dernier('beauty-mgmt/clients', 'clients');
    await ok('DELETE', `beauty-mgmt/clients/${cliente.id}`);
    assert.equal((await ok('GET', 'beauty-mgmt/clients')).clients.some((c) => c.id === cliente.id), false);
    // Vendeur : la vente supprimée rend le stock et le crédit, une seule fois
    await ok('POST', 'retailer-mgmt/products', { nom: 'Riz supprimé', prix_vente: 100, stock: 10 });
    const produit = async () => (await ok('GET', 'retailer-mgmt/products')).products.find((p) => p.nom === 'Riz supprimé');
    await ok('POST', 'retailer-mgmt/clients', { nom: 'Client crédit' });
    const client = async () => (await ok('GET', 'retailer-mgmt/clients')).clients.find((c) => c.nom === 'Client crédit');
    await ok('POST', 'retailer-mgmt/sales', { client_nom: 'Client crédit', est_credit: true, items: [{ product_id: (await produit()).id, nom: 'Riz supprimé', prix_unitaire: 100, quantite: 3 }] });
    assert.equal((await appel('DELETE', `retailer-mgmt/clients/${(await client()).id}`)).code, 400); // crédit à rembourser
    const vente = (await ok('GET', 'retailer-mgmt/sales')).sales.find((v) => v.client_nom === 'Client crédit');
    await ok('DELETE', `retailer-mgmt/sales/${vente.id}`);
    assert.equal((await appel('DELETE', `retailer-mgmt/sales/${vente.id}`)).code, 404);
    assert.deepEqual([+(await produit()).stock, +(await client()).credit_total], [10, 0]);
    // Transport : les places reviennent ; on ne descend pas sous les places réservées
    await ok('POST', 'transport-mgmt/trips', { lieu_depart: 'Boké', lieu_arrivee: 'Labé', date_depart: '2027-01-01', places_total: 10, prix: 5 });
    const trajet = async () => (await ok('GET', 'transport-mgmt/trips')).trips.find((x) => x.lieu_depart === 'Boké');
    await ok('POST', 'transport-mgmt/bookings', { trip_id: (await trajet()).id, client_nom: 'Bah Boké', places: 4 });
    assert.equal((await appel('PUT', `transport-mgmt/trips/${(await trajet()).id}`, { places_total: 3 })).code, 400);
    await ok('PUT', `transport-mgmt/trips/${(await trajet()).id}`, { places_total: 12 });
    assert.equal((await trajet()).places_restantes, 8);
    const resa = (await ok('GET', 'transport-mgmt/bookings')).bookings.find((b) => b.client_nom === 'Bah Boké');
    await ok('DELETE', `transport-mgmt/bookings/${resa.id}`);
    assert.equal((await trajet()).places_restantes, 12);
    // Mairie : numéro de dossier court
    const { naissance } = await ok('POST', 'mairie-mgmt/naissances', { enfant_nom: 'Bah', enfant_prenom: 'Awa', date_naissance: '2026-12-01' });
    assert.match(naissance.numero_dossier, /^NAI-[0-9A-F]{6}-0001$/);
  });

  await t.test('erreur de saisie : achat, loyer, table, frais et paiement se corrigent', async () => {
    // Commerce : l'achat supprimé ressort du stock, une seule fois
    await ok('POST', 'commerce-mgmt/products', { nom: 'Sucre', prix_vente: 10, stock: 5 });
    const sucre = async () => (await ok('GET', 'commerce-mgmt/products')).products.find((p) => p.nom === 'Sucre');
    const { purchase } = await ok('POST', 'commerce-mgmt/purchases', { product_id: (await sucre()).id, quantite: 20, prix_unitaire: 5 });
    assert.equal(+(await sucre()).stock, 25);
    await ok('DELETE', `commerce-mgmt/purchases/${purchase.id}`);
    assert.equal((await appel('DELETE', `commerce-mgmt/purchases/${purchase.id}`)).code, 404);
    assert.equal(+(await sucre()).stock, 5);
    // Immobilier
    await ok('POST', 'immo-mgmt/payments', { montant: 777 });
    const loyer = (await ok('GET', 'immo-mgmt/payments')).payments.find((p) => +p.montant === 777);
    await ok('DELETE', `immo-mgmt/payments/${loyer.id}`);
    // Restaurant : pas de table supprimée avec une commande en cours
    await ok('POST', 'restaurant-mgmt/tables', { numero: 'S9', capacite: 4 });
    const table = (await ok('GET', 'restaurant-mgmt/tables')).tables.find((x) => x.numero === 'S9');
    await ok('POST', 'restaurant-mgmt/orders', { table_id: table.id, items: [{ nom: 'Riz', prix: 5, quantite: 1 }] });
    assert.equal((await appel('DELETE', `restaurant-mgmt/tables/${table.id}`)).code, 400);
    const commande = (await ok('GET', 'restaurant-mgmt/orders')).orders.find((o) => o.table_id === table.id);
    await ok('PATCH', `restaurant-mgmt/orders/${commande.id}`, { statut: 'annule' });
    await ok('DELETE', `restaurant-mgmt/tables/${table.id}`);
    // Madrasa : un frais se corrige ; payé, son montant ne change plus
    const { student } = await ok('POST', 'madrasa-mgmt/students', { nom: 'Bah', prenom: 'Issa' });
    const { fee } = await ok('POST', 'madrasa-mgmt/fees', { student_id: student.id, montant: 1000 });
    assert.equal((await ok('PUT', `madrasa-mgmt/fees/${fee.id}`, { montant: 2000 })).fee.montant, 2000);
    await ok('PUT', `madrasa-mgmt/fees/${fee.id}/pay`, {});
    assert.equal((await appel('PUT', `madrasa-mgmt/fees/${fee.id}`, { montant: 3000 })).code, 400);
    await ok('DELETE', `madrasa-mgmt/fees/${fee.id}`);
    // Clinique
    const { payment } = await ok('POST', 'clinic-mgmt/payments', { montant: 500, motif: 'Erreur' });
    await ok('DELETE', `clinic-mgmt/payments/${payment.id}`);
    // Partout : le nom ne peut pas être vidé, et le message le dit
    await ok('POST', 'ngo-mgmt/members', { nom: 'Bah' });
    const membre = (await ok('GET', 'ngo-mgmt/members')).members[0];
    assert.equal((await appel('PUT', `ngo-mgmt/members/${membre.id}`, { nom: ' ' })).message, 'Remplissez le nom.');
  });

  await t.test('vendre plus que le stock puis annuler ne crée pas de stock', async () => {
    for (const [m, annuler] of [['commerce-mgmt', 'sales'], ['retailer-mgmt', 'sales']]) {
      await ok('POST', `${m}/products`, { nom: 'Riz court', prix_vente: 10, stock: 3 });
      const produit = async () => (await ok('GET', `${m}/products`)).products.find((p) => p.nom === 'Riz court');
      const { sale } = await ok('POST', `${m}/sales`, { client_nom: 'Awa', items: [{ product_id: (await produit()).id, nom: 'Riz court', prix_unitaire: 10, quantite: 8 }] });
      assert.equal(+(await produit()).stock, 0);
      await ok('DELETE', `${m}/${annuler}/${sale.id}`);
      assert.equal(+(await produit()).stock, 3, m);
    }
    const { product } = await ok('POST', 'producer-mgmt/products', { nom: 'Savon court', prix_unitaire: 5, stock: 3 });
    const { order } = await ok('POST', 'producer-mgmt/orders', { client_nom: 'Awa', product_id: product.id, quantite: 8 });
    const stock = async () => +(await ok('GET', 'producer-mgmt/products')).products.find((p) => p.id === product.id).stock;
    await ok('PATCH', `producer-mgmt/orders/${order.id}`, { statut: 'livre' });
    assert.equal(await stock(), 0);
    await ok('PATCH', `producer-mgmt/orders/${order.id}`, { statut: 'pret' });
    assert.equal(await stock(), 3);
  });

  await t.test('la monnaie rendue au client ne compte pas dans les recettes', async () => {
    const recettes = async () => (await ok('GET', 'commerce-mgmt/rapport')).totalRecettes;
    const avant = await recettes();
    await ok('POST', 'commerce-mgmt/sales', { montant_recu: 10000, items: [{ nom: 'Huile', prix_unitaire: 8000, quantite: 1 }] });
    assert.equal(await recettes() - avant, 8000);
  });

  await t.test('immobilier : un locataire change de bien, les deux biens suivent', async () => {
    const ids = [];
    for (const nom of ['Bien 1', 'Bien 2']) {
      await sql(`INSERT INTO immo_properties (tenant_code, nom, statut) VALUES ('${C}', '${nom}', 'vacant')`);
      ids.push((await ok('GET', 'immo-mgmt/properties')).properties.find((p) => p.nom === nom).id);
    }
    await ok('POST', 'immo-mgmt/tenants', { nom: 'Mobile', property_id: ids[0] });
    const loc = (await ok('GET', 'immo-mgmt/tenants')).tenants.find((l) => l.nom === 'Mobile');
    const statuts = async () => { const { properties } = await ok('GET', 'immo-mgmt/properties'); return ids.map((id) => properties.find((p) => p.id === id).statut); };
    await ok('PUT', `immo-mgmt/tenants/${loc.id}/bien`, { property_id: ids[1] });
    assert.deepEqual(await statuts(), ['vacant', 'occupe']);
    await ok('PUT', `immo-mgmt/tenants/${loc.id}/bien`, { property_id: null });
    assert.deepEqual(await statuts(), ['vacant', 'vacant']);
  });

  await t.test('clinique : le tableau de bord compte les factures encaissées, un lit se corrige', async () => {
    const recettes = async () => (await ok('GET', 'clinic-mgmt/dashboard')).stats.revenueToday;
    const avant = await recettes();
    await ok('POST', 'clinic-mgmt/invoices', { lignes: [{ description: 'Soin', prix_unitaire: 7000, quantite: 1 }], statut: 'paye' });
    assert.equal(await recettes() - avant, 7000);
    const { bed } = await ok('POST', 'clinic-mgmt/beds', { numero: 'Lit 1' });
    assert.equal((await ok('PUT', `clinic-mgmt/beds/${bed.id}`, { numero: 'Lit 2', type_chambre: 'VIP' })).bed.numero, 'Lit 2');
  });

  await t.test('pages publiques : ni téléphone ni e-mail', async () => {
    const { store } = await ok('GET', 'commerce-public/');
    await sql(`UPDATE management_tenants SET type='mairie' WHERE tenant_code='${C}'`); // seule une mairie s'ouvre ici
    const { mairie } = await ok('GET', 'mairie-public/');
    for (const x of [store, mairie]) assert.deepEqual([x.name, x.phone, x.email, x.owner_numero_h], ['Test', undefined, undefined, undefined]);
  });
});
