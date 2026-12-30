// Suppression d'un compte : possible même avec des messages et des liens, et le
// NuméroH supprimé n'est jamais redonné à une autre personne.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';

test('supprimer son compte efface ses liens et ne libère pas son NuméroH', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  process.env.JWT_SECRET ||= 'secret-de-test-uniquement';
  const { sequelize } = await import('../src/config/database.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: Friend } = await import('../src/models/Friend.js');
  const { default: Groupe } = await import('../src/models/ActivityGroup.js');
  const { default: Message } = await import('../src/models/ActivityMessage.js');
  const { default: Produit } = await import('../src/models/ExchangeProduct.js');
  const { default: Fournisseur } = await import('../src/models/Supplier.js');
  const { default: router } = await import('../src/routes/auth.js');
  const { ouvrirSession } = await import('../src/services/sessionsAppareils.js');
  const { prochainNumeroH } = await import('../src/utils/numeroH.js');
  for (const m of [User, Friend, Groupe, Message, Fournisseur, Produit]) await m.sync();

  const prefixe = `G95T${Date.now()}`;
  const [moi, ami] = [`${prefixe} 2`, `${prefixe} 1`];
  const password = await bcrypt.hash('Fouta-Djalon1', 4);
  for (const numeroH of [ami, moi]) {
    await sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, is_active, created_at, updated_at)
      VALUES (:numeroH, 'Awa', 'Test', :password, 'FEMME', 'G95', 'vivant', true, NOW(), NOW())`, { replacements: { numeroH, password } });
  }
  const app = express(); app.use(express.json()); app.use('/api/auth', router);
  const serveur = app.listen(0);
  const groupe = await Groupe.create({ name: 'T', activity: 'T', members: [], createdBy: ami });
  t.after(async () => {
    serveur.close();
    await Message.destroy({ where: { groupId: groupe.id } }); await groupe.destroy();
    await sequelize.query('DELETE FROM exchange_products WHERE numero_h LIKE :p', { replacements: { p: `${prefixe}%` } });
    await sequelize.query('DELETE FROM users WHERE numero_h LIKE :p', { replacements: { p: `${prefixe}%` } });
    await sequelize.query('DELETE FROM numeros_supprimes WHERE numero_h LIKE :p', { replacements: { p: `${prefixe}%` } });
    await sequelize.close();
  });

  await Message.create({ groupId: groupe.id, numeroH: moi, content: 'Bonjour', messageType: 'text', category: 'information' });
  await Friend.create({ userNumeroH: moi, friendNumeroH: ami, status: 'accepted' });
  await sequelize.query(`INSERT INTO exchange_products (id, numero_h, created_by, title, description, category, price, is_active, created_at, updated_at)
    VALUES (gen_random_uuid(), :moi, :moi, 'Riz', 'Riz du pays', 'primaire', 5, true, NOW(), NOW())`, { replacements: { moi } });

  const jeton = await ouvrirSession({ headers: {} }, moi);
  const supprimer = (motDePasse) => fetch(`http://127.0.0.1:${serveur.address().port}/api/auth/account`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}` }, body: JSON.stringify({ password: motDePasse }),
  });
  assert.equal((await supprimer('mauvais')).status, 401);
  const r = await supprimer('Fouta-Djalon1');
  assert.equal(r.status, 200, JSON.stringify(await r.json()));

  assert.equal(await User.count({ where: { numeroH: moi } }), 0);
  assert.equal(await User.count({ where: { numeroH: ami } }), 1);
  assert.equal(await Friend.count({ where: { friendNumeroH: ami } }), 0);
  assert.equal(await Message.count({ where: { groupId: groupe.id } }), 0);
  const [produit] = await sequelize.query('SELECT is_active FROM exchange_products WHERE numero_h = :moi', { replacements: { moi }, type: 'SELECT' });
  assert.equal(produit.is_active, false); // gardé pour les acheteurs, mais plus en vente
  assert.equal((await supprimer('Fouta-Djalon1')).status, 401); // appareil déconnecté

  // Le numéro 2 ne revient jamais : le prochain inscrit est le 3
  assert.equal(await prochainNumeroH(sequelize, prefixe), `${prefixe} 3`);
});
