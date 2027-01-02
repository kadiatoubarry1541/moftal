// Commandes entre confrères : catalogue privé, stock et vente dans la gestion du vendeur,
// achat et stock chez l'acheteur, argent noté par le vendeur — base de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('commandes entre confrères', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { config } = await import('../config.js');
  const { default: jwt } = await import('jsonwebtoken');
  const { sequelize } = await import('../src/config/database.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { default: confreres } = await import('../src/routes/confreres.js');
  const { default: fournisseur } = await import('../src/routes/supplier-management.js');
  const { default: commerce } = await import('../src/routes/commerce-management.js');
  const { ensureConfreres } = await import('../src/services/confreres.js');
  const { ensureCommandesConfreres } = await import('../src/services/commandesConfreres.js');
  for (const m of [User, ProfessionalAccount, Payment, Notification]) await m.sync();
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS management_tenants (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) UNIQUE NOT NULL, type VARCHAR(50), name VARCHAR(255), owner_numero_h VARCHAR(255), is_active BOOLEAN DEFAULT true);
    ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS professional_account_id VARCHAR(64);
    CREATE TABLE IF NOT EXISTS supplier_products (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) NOT NULL, nom VARCHAR(255) NOT NULL, categorie VARCHAR(100), prix_gros DECIMAL(15,0) DEFAULT 0, prix_detail DECIMAL(15,0) DEFAULT 0, stock INTEGER DEFAULT 0, unite VARCHAR(50), is_active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS supplier_clients (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) NOT NULL, nom VARCHAR(255) NOT NULL, telephone VARCHAR(50), adresse VARCHAR(255), type_client VARCHAR(50), is_active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS supplier_orders (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) NOT NULL, client_nom VARCHAR(255), client_id INTEGER, montant_total DECIMAL(15,0) DEFAULT 0, statut VARCHAR(50) DEFAULT 'en_attente', date_commande DATE DEFAULT CURRENT_DATE, notes TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS commerce_products (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) NOT NULL, nom VARCHAR(255) NOT NULL, categorie VARCHAR(100), prix_vente DECIMAL(15,0) NOT NULL DEFAULT 0, prix_achat DECIMAL(15,0) DEFAULT 0, stock INTEGER DEFAULT 0, stock_min INTEGER DEFAULT 5, unite VARCHAR(50), is_active BOOLEAN DEFAULT true, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS commerce_sales (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) NOT NULL, client_nom VARCHAR(255), total DECIMAL(15,0) DEFAULT 0, montant_recu DECIMAL(15,0) DEFAULT 0, type_paiement VARCHAR(50) DEFAULT 'especes', notes TEXT, items JSONB, created_at TIMESTAMPTZ DEFAULT NOW());
  `);
  await ensureConfreres(); await ensureCommandesConfreres();
  const CODES = "('TEST-CC-V','TEST-CC-A')";
  const nettoyer = async () => {
    for (const table of ['supplier_orders', 'supplier_clients', 'supplier_products', 'commerce_sales', 'commerce_purchases', 'commerce_suppliers', 'commerce_stock_movements', 'commerce_products', 'gestion_liens', 'management_tenants']) {
      await sequelize.query(`DELETE FROM ${table} WHERE tenant_code IN ${CODES}`).catch(() => {});
    }
    const miens = "(SELECT id FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-CC-%')";
    for (const q of [`DELETE FROM commandes_confreres WHERE vendeur IN ${miens}`, `DELETE FROM confreres_catalogues WHERE professional_account_id IN ${miens}`, `DELETE FROM confreres_pro WHERE de_compte IN ${miens}`,
      "DELETE FROM notifications WHERE recipient_numero_h LIKE 'TEST-CC-%'", "DELETE FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-CC-%'", "DELETE FROM users WHERE numero_h LIKE 'TEST-CC-%'"]) await sequelize.query(q).catch(() => {});
  };
  await nettoyer();
  const creer = async (cle, plus) => {
    const numeroH = `TEST-CC-${cle}`;
    await User.create({ numeroH, prenom: 'X', nomFamille: cle, type: 'vivant', password: 'x', genre: 'FEMME', isActive: true });
    const c = await ProfessionalAccount.create({ name: `Etab ${cle}`, status: 'approved', isActive: true, subscriptionStatus: 'active', ownerNumeroH: numeroH, planType: 'full', ...plus });
    if (c.tenant_code) await sequelize.query('INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h) VALUES (:code, :type, :name, :o)', { replacements: { code: c.tenant_code, type: c.type, name: c.name, o: numeroH } });
    return c;
  };
  const v = await creer('V', { type: 'supplier', tenant_code: 'TEST-CC-V' });
  const a = await creer('A', { type: 'commerce', tenant_code: 'TEST-CC-A' });
  const r = await creer('R', { type: 'restaurant', planType: 'visibility' });
  const un = async (sql) => (await sequelize.query(sql, { type: 'SELECT' }))[0];
  const ajouter = (table, cols) => un(`INSERT INTO ${table} (${Object.keys(cols)}) VALUES (${Object.values(cols).map((x) => sequelize.escape(x))}) RETURNING id`).then((x) => x.id);
  const riz = await ajouter('supplier_products', { tenant_code: 'TEST-CC-V', nom: 'Riz', prix_gros: 300000, prix_detail: 350000, stock: 50, unite: 'sac' });
  const huile = await ajouter('supplier_products', { tenant_code: 'TEST-CC-V', nom: 'Huile', prix_gros: 0, prix_detail: 100001, stock: 5, unite: 'carton' });
  await ajouter('supplier_products', { tenant_code: 'TEST-CC-V', nom: 'Sans prix', stock: 5 });
  const autrui = await ajouter('supplier_products', { tenant_code: 'AUTRE', nom: 'Autrui', prix_gros: 5, stock: 5 });
  const monRiz = await ajouter('commerce_products', { tenant_code: 'TEST-CC-A', nom: 'riz ', prix_vente: 350000, stock: 2 });
  const monHuile = await ajouter('commerce_products', { tenant_code: 'TEST-CC-A', nom: 'Bidon huile', prix_vente: 10000, stock: 0 });
  const { id: lienId } = await un(`INSERT INTO confreres_pro (de_compte, vers_compte, statut) VALUES ('${a.id}', '${v.id}', 'accepted') RETURNING id`);

  const app = express(); app.use(express.json()); app.use('/r', confreres); app.use('/f', fournisseur); app.use('/m', commerce);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.query("DELETE FROM supplier_products WHERE tenant_code = 'AUTRE'"); await sequelize.close(); });
  const appel = async (c, methode, chemin, corps) => {
    const x = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin.replace(':c', `/r/${c.id}/commandes`)}`, {
      method: methode, body: corps ? JSON.stringify(corps) : undefined,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ numeroH: c.ownerNumeroH }, config.JWT_SECRET)}` },
    });
    const d = await x.json().catch(() => ({}));
    return { status: x.status, d, texte: JSON.stringify(d) };
  };
  const ok = async (...args) => { const x = await appel(...args); assert.equal(x.status, 200, x.texte); return x.d; };
  const stock = async (table, id) => Number((await un(`SELECT stock FROM ${table} WHERE id = ${id}`)).stock);

  // Catalogue fermé au départ ; seul qui a une gestion peut l'ouvrir
  assert.equal((await appel(a, 'GET', `:c/catalogue/${lienId}`)).status, 404);
  assert.equal((await appel(r, 'PUT', ':c/catalogue', { ouvert: true })).status, 403);
  assert.equal((await appel(v, 'PUT', ':c/catalogue', { ouvert: true, minimum: -1 })).status, 400);
  await ok(v, 'PUT', ':c/catalogue', { ouvert: true, minimum: 500000 });
  assert.equal((await ok(a, 'GET', `/r/${a.id}`)).confreres[0].catalogue, true);
  assert.equal((await ok(v, 'GET', `/r/${v.id}`)).confreres[0].catalogue, false);
  // Un non-confrère ne voit rien ; le confrère ne voit jamais le stock
  assert.equal((await appel(r, 'GET', `:c/catalogue/${lienId}`)).status, 404);
  const cat = await ok(a, 'GET', `:c/catalogue/${lienId}`);
  assert.deepEqual(cat.produits.map((p) => [p.nom, p.prix]), [['Huile', 100001], ['Riz', 300000]]);
  assert.ok(!JSON.stringify(cat).includes('stock'));

  // Commande : prix du serveur, minimum, produits du vendeur seulement
  const cmd = (articles, total) => appel(a, 'POST', ':c', { lienId, articles, total, note: 'Merci' });
  assert.equal((await cmd([{ id: riz, quantite: 10 }], 10)).status, 409);
  assert.equal((await cmd([{ id: riz, quantite: 1 }], 300000)).status, 400);
  assert.equal((await cmd([{ id: riz, quantite: -5 }], -1500000)).status, 400);
  assert.equal((await cmd([{ id: autrui, quantite: 1 }], 5)).status, 409);
  const panier = [{ id: riz, quantite: 10 }, { id: huile, quantite: 7 }];
  const [x1, x2] = await Promise.all([cmd(panier, 3700007), cmd(panier, 3700007)]);
  assert.equal(x1.status, 200, x1.texte); assert.equal(x1.d.id, x2.d.id, 'double envoi : une seule commande');
  const id = x1.d.id;
  assert.equal((await ok(v, 'GET', `/r/${v.id}`)).commandesAVoir, 1);

  // Abonnement du vendeur terminé : la commande l'attend, cachée
  await v.update({ subscriptionStatus: 'overdue', subscriptionValidUntil: new Date(Date.now() - 86400000) });
  const cache = await appel(v, 'GET', ':c');
  assert.equal(cache.status, 402); assert.equal(cache.d.enAttente, 1); assert.ok(!cache.texte.includes('Etab A'));
  await v.update({ subscriptionStatus: 'active', subscriptionValidUntil: null });

  // Chacun son rôle
  assert.equal((await appel(a, 'POST', `:c/${id}/accepter`, {})).status, 404);
  assert.equal((await appel(r, 'POST', `:c/${id}/annuler`, {})).status, 404);
  assert.equal((await appel(v, 'POST', `:c/${id}/constructor`, {})).status, 404);
  assert.equal((await appel(a, 'POST', `:c/${id}/recevoir`, {})).status, 409);
  // Stock trop court (7 huiles, 5 en stock) : on demande, et rien n'a bougé
  let x = await appel(v, 'POST', `:c/${id}/accepter`, { remise: 7 });
  assert.equal(x.d.code, 'STOCK'); assert.equal(await stock('supplier_products', riz), 50);
  await ok(v, 'POST', `:c/${id}/accepter`, { remise: 7, quandMeme: true });
  assert.equal(await stock('supplier_products', riz), 40); assert.equal(await stock('supplier_products', huile), 0);
  let fiche = await un("SELECT * FROM supplier_orders WHERE tenant_code = 'TEST-CC-V'");
  assert.equal(Number(fiche.montant_total), 3700000); assert.equal(fiche.client_nom, 'Etab A'); assert.ok(fiche.client_id);
  assert.equal((await appel(v, 'POST', `:c/${id}/accepter`, {})).status, 409);
  // La fiche de gestion suit la commande : pas modifiable à la main
  x = await appel(v, 'PATCH', `/f/TEST-CC-V/orders/${fiche.id}/statut`, { statut: 'annulee' });
  assert.equal(x.status, 409); assert.match(x.d.message, /confrère/);

  // Ce que l'acheteur voit : ni stock ni quantité sortie
  x = await appel(a, 'GET', ':c');
  assert.equal(x.d.passees[0].total, 3700000); assert.ok(!/sorti|stock/.test(x.texte), x.texte);

  await ok(v, 'POST', `:c/${id}/expedier`);
  fiche = await un("SELECT * FROM supplier_orders WHERE tenant_code = 'TEST-CC-V'"); assert.equal(fiche.statut, 'livree');
  // Réception : 7 cartons d'huile = 84 bidons ; le produit d'un autre est refusé, et rien n'est à moitié fait
  const { rangement } = await ok(a, 'GET', `:c/${id}/rangement`);
  const ordre = (await ok(a, 'GET', ':c')).passees[0].articles.map((l) => l.nom);
  assert.equal(rangement.propose[ordre.indexOf('Riz')], monRiz); assert.equal(rangement.propose[ordre.indexOf('Huile')], null);
  const ligneRiz = { article: ordre.indexOf('Riz'), produit: monRiz, quantite: 10 };
  assert.equal((await appel(a, 'POST', `:c/${id}/recevoir`, { rangement: [ligneRiz, { article: ordre.indexOf('Huile'), produit: 999999999, quantite: 1 }] })).status, 404);
  assert.equal(await stock('commerce_products', monRiz), 2);
  await ok(a, 'POST', `:c/${id}/recevoir`, { rangement: [ligneRiz, { article: ordre.indexOf('Huile'), produit: monHuile, quantite: 84 }] });
  assert.equal(await stock('commerce_products', monRiz), 12); assert.equal(await stock('commerce_products', monHuile), 84);
  const achats = await ok(a, 'GET', '/m/TEST-CC-A/purchases');
  assert.equal(achats.purchases.reduce((s, p) => s + Number(p.total), 0), 3700000);
  assert.deepEqual([...new Set(achats.purchases.map((p) => p.supplier_nom))], ['Etab V']);
  assert.equal((await appel(a, 'POST', `:c/${id}/recevoir`, {})).status, 409);

  // Argent : écrit par le vendeur, jamais plus que le total, corrigeable
  assert.equal((await appel(a, 'POST', `:c/${id}/paiement`, { recu: 1 })).status, 404);
  assert.equal((await appel(v, 'POST', `:c/${id}/paiement`, { recu: 3700001 })).status, 400);
  await ok(v, 'POST', `:c/${id}/paiement`, { recu: 2000000 });
  assert.equal((await ok(a, 'GET', ':c')).passees[0].recu, 2000000);
  await ok(v, 'POST', `:c/${id}/paiement`, { recu: 3700000 });

  // Annulée par le vendeur : stock rendu, fiche annulée ; impossible tant que de l'argent est gardé
  const id2 = (await cmd([{ id: riz, quantite: 4 }], 1200000)).d.id;
  await ok(v, 'POST', `:c/${id2}/accepter`, {});
  assert.equal(await stock('supplier_products', riz), 36);
  await ok(v, 'POST', `:c/${id2}/paiement`, { recu: 100 });
  assert.equal((await appel(v, 'POST', `:c/${id2}/annuler-vente`, {})).status, 409);
  await ok(v, 'POST', `:c/${id2}/paiement`, { recu: 0 });
  await ok(v, 'POST', `:c/${id2}/annuler-vente`, { raison: 'Camion en panne' });
  assert.equal(await stock('supplier_products', riz), 40);
  assert.equal((await un("SELECT COUNT(*)::int AS n FROM supplier_orders WHERE tenant_code = 'TEST-CC-V' AND statut = 'annulee'")).n, 1);

  // Un commerce vend aussi : vente écrite, somme reçue suivie
  await ok(a, 'PUT', ':c/catalogue', { ouvert: true });
  const id3 = (await ok(v, 'POST', ':c', { lienId, articles: [{ id: monHuile, quantite: 2 }], total: 20000 })).id;
  await ok(a, 'POST', `:c/${id3}/accepter`, {});
  await ok(a, 'POST', `:c/${id3}/paiement`, { recu: 5000 });
  const vente = await un("SELECT * FROM commerce_sales WHERE tenant_code = 'TEST-CC-A'");
  assert.equal(Number(vente.total), 20000); assert.equal(Number(vente.montant_recu), 5000); assert.equal(vente.client_nom, 'Etab V');

  // Relation finie : plus de catalogue ni de commande, mais celles en cours se terminent
  await sequelize.query(`UPDATE confreres_pro SET statut = 'ended' WHERE id = '${lienId}'`);
  assert.equal((await cmd(panier, 3700007)).status, 404);
  await ok(v, 'POST', `:c/${id3}/recevoir`, {});
  assert.ok(await Notification.count({ where: { recipientNumeroH: a.ownerNumeroH, type: 'confrere' } }) >= 3);
});
