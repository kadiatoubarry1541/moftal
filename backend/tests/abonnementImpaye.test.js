// Abonnement non payé : le compte reçoit toujours des demandes, mais le pro ne
// les voit pas avant d'avoir payé — et le code ne bloque jamais un compte.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('compte pro non payé : accès limité, jamais bloqué par le code', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const client = { numeroH: 'TEST-IMP-CLIENT', prenom: 'Awa', nomFamille: 'Secrète', role: 'user' };
  const pro = { numeroH: 'TEST-IMP-PRO', role: 'user' };
  let moi = client;
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vraieAuth = await import(auth);
  mock.module(auth, {
    namedExports: { ...vraieAuth, MASTER_ADMIN_NUMEROS: [], authenticate: (req, _res, next) => { req.user = moi; req.userId = moi.numeroH; next(); } },
  });
  const { sequelize } = await import('../src/config/database.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: Appointment } = await import('../src/models/Appointment.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: ExchangeProduct } = await import('../src/models/ExchangeProduct.js');
  const { default: Supplier } = await import('../src/models/Supplier.js');
  for (const m of [User, Supplier, ProfessionalAccount, Appointment, Notification, Payment, ExchangeProduct]) await m.sync();
  const { default: rdv } = await import('../src/routes/appointments.js');
  const { default: echange } = await import('../src/routes/exchange.js');
  const { getGestionInterneAccess } = await import('../src/middleware/gestionAccessGuard.js');
  const { runSubscriptionCheck } = await import('../src/services/subscriptionChecker.js');

  for (const u of [client, pro]) {
    await User.findOrCreate({ where: { numeroH: u.numeroH }, defaults: { prenom: 'Awa', nomFamille: 'Test', password: 'x'.repeat(12), genre: 'FEMME', dateNaissance: '1990-01-01' } });
  }
  const ilYA = (jours) => new Date(Date.now() - jours * 86400000);
  const base = { status: 'approved', isActive: true, ownerNumeroH: pro.numeroH, city: 'Conakry' };
  const salon = await ProfessionalAccount.create({ ...base, type: 'beauty', name: 'TEST Salon', planType: 'visibility', subscriptionStatus: 'overdue', subscriptionValidUntil: ilYA(200) });
  const vendeur = await ProfessionalAccount.create({ ...base, type: 'moftal_vendor', subSector: 'secondaire', name: 'TEST Vendeur', subscriptionStatus: 'overdue', subscriptionValidUntil: ilYA(10) });
  const produit = await ExchangeProduct.create({ title: 'TEST Pagne', description: 'x', category: 'secondaire', price: 1000, numeroH: pro.numeroH, createdBy: pro.numeroH, isActive: true, isAvailable: true });

  const app = express(); app.use(express.json()); app.use('/rdv', rdv); app.use('/echange', echange);
  const serveur = app.listen(0);
  t.after(async () => {
    serveur.close();
    await sequelize.query("DELETE FROM notifications WHERE recipient_numero_h LIKE 'TEST-IMP-%'").catch(() => {});
    await sequelize.query("DELETE FROM exchange_orders WHERE seller_numero_h = 'TEST-IMP-PRO'").catch(() => {});
    await produit.destroy().catch(() => {});
    await Appointment.destroy({ where: { professionalAccountId: salon.id } }).catch(() => {});
    await ProfessionalAccount.destroy({ where: { ownerNumeroH: pro.numeroH } }).catch(() => {});
    await User.destroy({ where: { numeroH: [client.numeroH, pro.numeroH] } }).catch(() => {});
    await sequelize.close();
  });
  const appel = async (qui, methode, chemin, corps) => {
    moi = qui;
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, { method: methode, headers: { 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) });
    return { status: r.status, d: await r.json().catch(() => ({})) };
  };

  // Le client peut toujours demander un rendez-vous et commander
  let r = await appel(client, 'POST', '/rdv/book', { professionalAccountId: salon.id, type: 'written', appointmentDate: '2030-01-10', appointmentTime: '10:00', service: 'Coiffure' });
  assert.equal(r.status, 201, r.d.message);
  const rdvId = r.d.appointment.id;
  r = await appel(client, 'POST', `/echange/products/${produit.id}/commander`, { quantite: 2, telephone: '620112233', nom: 'Awa Secrète' });
  assert.equal(r.status, 201, r.d.message);
  const cmdId = r.d.commande.id;

  // Le pro sait qu'on l'attend, sans aucun détail (écran et notifications)
  r = await appel(pro, 'GET', `/rdv/professional/${salon.id}`);
  assert.equal(r.d.demandesEnAttente, 1);
  assert.equal(r.d.appointments.length, 0);
  r = await appel(pro, 'GET', '/echange/orders/received');
  assert.equal(r.d.commandes.length, 1);
  assert.equal(r.d.commandes[0].verrouillee, true);
  assert.ok(!/Secrète|620112233|TEST-IMP-CLIENT/.test(JSON.stringify(r.d)));
  const notifs = await Notification.findAll({ where: { recipientNumeroH: pro.numeroH } });
  assert.equal(notifs.length, 2);
  assert.ok(!/Secrète|620112233|10:00/.test(JSON.stringify(notifs)), 'aucun détail du client');
  assert.equal((await appel(pro, 'POST', `/rdv/accept/${rdvId}`, {})).status, 402);
  assert.equal((await appel(pro, 'POST', `/rdv/reject/${rdvId}`, {})).status, 402);
  assert.equal((await appel(pro, 'PATCH', `/echange/orders/${cmdId}`, { statut: 'acceptee' })).status, 402);
  assert.equal((await getGestionInterneAccess(pro.numeroH)).aAcces, false);

  // Plus de 3 mois d'impayé : la vérification quotidienne ne bloque personne
  await sequelize.query('DROP TABLE IF EXISTS subscription_check_log').catch(() => {});
  await runSubscriptionCheck();
  for (const c of [salon, vendeur]) { await c.reload(); assert.equal(c.subscriptionStatus, 'overdue', c.name); }

  // Dès le paiement, tout se rouvre
  const demain = new Date(Date.now() + 86400000);
  for (const c of [salon, vendeur]) await c.update({ subscriptionStatus: 'active', subscriptionValidUntil: demain });
  r = await appel(pro, 'GET', `/rdv/professional/${salon.id}`);
  assert.equal(r.d.appointments[0]?.patientName, 'Awa Secrète');
  r = await appel(pro, 'GET', '/echange/orders/received');
  // Commande rouverte, mais les contacts de l'acheteur restent à Moftal, qui livre
  assert.ok(!r.d.commandes[0].verrouillee);
  assert.ok(!/Secrète|620112233/.test(JSON.stringify(r.d)));
  assert.equal((await appel(pro, 'POST', `/rdv/accept/${rdvId}`, {})).status, 200);
  assert.equal((await appel(pro, 'PATCH', `/echange/orders/${cmdId}`, { statut: 'acceptee' })).status, 200);
});
