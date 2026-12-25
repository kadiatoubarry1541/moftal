// Rappel d'un établissement : il arrive dans la messagerie Moftal du client.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('rappel au client : dans la messagerie Moftal', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  let moi = 'TEST-MC-PRO';
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = { numeroH: moi, role: 'user' }; req.userId = moi; next(); } } });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js'))) await import(new URL(f, modeles).href);
  const { sequelize } = await import('../src/config/database.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: Friend } = await import('../src/models/Friend.js');
  const { default: FriendMessage } = await import('../src/models/FriendMessage.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  for (const m of [User, ProfessionalAccount, Friend, (await import('../src/models/Payment.js')).default]) await m.sync();
  await creerTablesManquantesSecondaires();
  await initAllTables();
  for (const c of ['type', 'name', 'owner_numero_h']) await sequelize.query(`ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS ${c} TEXT`);
  await sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS mot_de_passe_a_choisir BOOLEAN NOT NULL DEFAULT false');

  await (await import('../src/routes/friends.js')).ensureFriendMessagesTable();
  const app = express();
  app.use(express.json());
  app.use('/m', (await import('../src/routes/messageClient.js')).default);
  const serveur = app.listen(0);
  const gens = ['TEST-MC-PRO', 'TEST-MC-CLIENT', 'TEST-MC-NEUF', 'TEST-MC-AUTRE'];
  const nettoyer = async () => {
    await FriendMessage.destroy({ where: { numeroH: gens } });
    await Friend.destroy({ where: { userNumeroH: gens } });
    await sequelize.query("DELETE FROM management_tenants WHERE tenant_code='TEST-MC'");
    await ProfessionalAccount.destroy({ where: { ownerNumeroH: gens } });
    await sequelize.query('DELETE FROM users WHERE numero_h IN (:gens)', { replacements: { gens } });
  };
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  for (const [i, numeroH] of gens.entries()) {
    await User.create({ numeroH, password: 'x', prenom: `P${i}`, nomFamille: 'Test', tel1: `+224 699 00 11 0${i}`, genre: 'AUTRE', generation: 'G96', type: 'vivant', isActive: true, role: 'user' });
  }
  await sequelize.query("UPDATE users SET mot_de_passe_a_choisir=true WHERE numero_h='TEST-MC-NEUF'");
  await sequelize.query("INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, is_active) VALUES ('TEST-MC', 'clinic', 'Clinique Test', 'TEST-MC-PRO', true)");
  const compte = await ProfessionalAccount.create({ type: 'clinic', name: 'Clinique Test', ownerNumeroH: 'TEST-MC-PRO', status: 'approved', isActive: true, tenant_code: 'TEST-MC', planType: 'full', subscriptionStatus: 'active', subscriptionValidUntil: new Date(Date.now() + 864e5) });
  const envoyer = async (telephone, message = 'Rendez-vous demain à 9h.') => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/m/TEST-MC`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telephone, message }) });
    return { statut: r.status, ...(await r.json()) };
  };

  for (let i = 0; i < 2; i++) { const r = await envoyer('699001101'); assert.equal(r.statut, 201, r.message); }
  const liens = await Friend.findAll({ where: { userNumeroH: 'TEST-MC-PRO' } });
  assert.equal(liens.length, 1); // une seule discussion
  assert.deepEqual([liens[0].friendNumeroH, liens[0].status, liens[0].origine], ['TEST-MC-CLIENT', 'accepted', 'messagerie']);
  const messages = await FriendMessage.getMessages(liens[0].id);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].content, '🏢 Clinique Test\nRendez-vous demain à 9h.');

  assert.equal((await envoyer('699009999')).code, 'SANS_COMPTE'); // jamais de faux succès
  assert.equal((await envoyer('699001102')).code, 'SANS_COMPTE'); // compte jamais ouvert
  assert.equal((await envoyer('699001100')).statut, 400); // soi-même
  moi = 'TEST-MC-AUTRE';
  assert.equal((await envoyer('699001101')).statut, 403); // pas son établissement
  moi = 'TEST-MC-PRO';
  await compte.update({ subscriptionValidUntil: new Date(Date.now() - 864e5) });
  assert.equal((await envoyer('699001101')).statut, 402); // abonnement non payé
});
