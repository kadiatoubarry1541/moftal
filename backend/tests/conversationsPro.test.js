// Écrire à un établissement : discussion à son nom, abonnement terminé, appels,
// rappel la veille d'un rendez-vous — base PostgreSQL de test.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { numeroAppelable } from '../src/utils/contactsPro.js';

test('numéro appelable : jamais un numéro inventé ou deux numéros collés', () => {
  assert.equal(numeroAppelable('620967018**621604772'), '620967018');
  assert.equal(numeroAppelable('620967018 621604772'), '620967018');
  assert.equal(numeroAppelable('+224 620 96 70 18'), '+224620967018');
  assert.equal(numeroAppelable('620-96-70-18'), '620967018');
  for (const faux of ['611111111', '0000000000', '123', '', null]) assert.equal(numeroAppelable(faux), null, String(faux));
});

test('messagerie des professionnels', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const client = { numeroH: 'TEST-CP-CLIENT', prenom: 'Awa', nomFamille: 'Test' };
  const pro = { numeroH: 'TEST-CP-PRO', prenom: 'Secret', nomFamille: 'Patron' };
  const autre = { numeroH: 'TEST-CP-AUTRE', prenom: 'Curieux', nomFamille: 'Test' };
  let moi = client;
  mock.module(new URL('../src/services/notificationMessages.js', import.meta.url).href, {
    namedExports: { notifierNouveauMessage: (n) => notifs.push(n), notifierAppel: async () => {}, OPTIONS_PUSH: {} },
  });
  const notifs = [];
  const { config } = await import('../config.js');
  const { default: jwt } = await import('jsonwebtoken');
  const { default: User } = await import('../src/models/User.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: Appointment } = await import('../src/models/Appointment.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { default: router } = await import('../src/routes/conversationsPro.js');
  const { nomPourAppelPro, appelProPermis } = await import('../src/services/conversationsPro.js');
  const { rappelerRendezVous } = await import('../src/services/rappelsRendezVous.js');
  const { sequelize } = await import('../src/config/database.js');
  for (const m of [User, ProfessionalAccount, Appointment, Notification, Payment]) await m.sync();
  const nettoyer = async () => {
    for (const q of [
      "DELETE FROM friend_messages WHERE numero_h LIKE 'TEST-CP-%'", "DELETE FROM conversations_pro WHERE client_numero_h LIKE 'TEST-CP-%'",
      "DELETE FROM notifications WHERE recipient_numero_h LIKE 'TEST-CP-%'", "DELETE FROM appointments WHERE patient_numero_h LIKE 'TEST-CP-%'",
      "DELETE FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-CP-%'", "DELETE FROM users WHERE numero_h LIKE 'TEST-CP-%'",
    ]) await sequelize.query(q).catch(() => {});
  };
  await nettoyer();
  for (const u of [client, pro, autre]) await User.create({ ...u, type: 'vivant', password: 'x', genre: 'FEMME', isActive: true });
  const clinique = await ProfessionalAccount.create({
    type: 'clinic', name: 'TEST Clinique', status: 'approved', isActive: true, subscriptionStatus: 'active', ownerNumeroH: pro.numeroH, photo: 'https://exemple.test/logo.png',
  });

  const app = express(); app.use(express.json()); app.use('/c', router);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  const appel = async (methode, chemin, corps) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/c${chemin}`, {
      method: methode, body: corps ? JSON.stringify(corps) : undefined,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ numeroH: moi.numeroH }, config.JWT_SECRET)}` },
    });
    return { status: r.status, d: await r.json().catch(() => ({})) };
  };

  // Le client ouvre la discussion : nom et logo de l'établissement, toujours la même
  let r = await appel('POST', '/ouvrir', { professionalAccountId: clinique.id });
  assert.equal(r.status, 200, r.d.message);
  assert.equal(r.d.nom, 'TEST Clinique');
  assert.equal(r.d.photo, 'https://exemple.test/logo.png');
  const { linkId } = r.d;
  assert.equal((await appel('POST', '/ouvrir', { professionalAccountId: clinique.id })).d.linkId, linkId);

  // Rien d'écrit : le pro ne voit pas de discussion vide
  moi = pro;
  assert.equal((await appel('GET', '/list')).d.conversations.length, 0);
  assert.equal((await appel('POST', '/ouvrir', { professionalAccountId: clinique.id })).status, 400);

  moi = client;
  assert.equal((await appel('POST', '/messages', { linkId, content: 'Bonjour, êtes-vous ouverts ?' })).status, 201);
  moi = pro;
  r = await appel('GET', '/list');
  assert.equal(r.d.conversations[0].nom, 'Awa Test');
  assert.equal(r.d.conversations[0].etablissement, 'TEST Clinique');

  // La réponse est signée par l'établissement, pas par la personne
  await appel('POST', '/messages', { linkId, content: 'Oui, venez.' });
  assert.equal(notifs.at(-1).expediteur.prenom, 'TEST Clinique');
  moi = client;
  r = await appel('GET', `/messages?linkId=${linkId}`);
  assert.deepEqual(r.d.messages.map((m) => m.authorName), ['Awa Test', 'TEST Clinique']);
  assert.ok(!JSON.stringify(r.d).includes('Patron'));

  // Une autre personne ne lit ni n'écrit
  moi = autre;
  assert.equal((await appel('GET', `/messages?linkId=${linkId}`)).status, 403);
  assert.equal((await appel('POST', '/messages', { linkId, content: 'x' })).status, 403);

  // Appels : entre eux seulement, avec le bon nom
  assert.equal(await nomPourAppelPro(linkId, pro.numeroH, client.numeroH, 'Secret Patron'), 'TEST Clinique');
  assert.equal(await nomPourAppelPro(linkId, client.numeroH, pro.numeroH, 'Awa Test'), 'Awa Test → TEST Clinique');
  assert.equal(await nomPourAppelPro(linkId, autre.numeroH, client.numeroH, 'Curieux'), null);
  assert.equal(await appelProPermis(client.numeroH, pro.numeroH), true);
  assert.equal(await appelProPermis(autre.numeroH, pro.numeroH), false);

  // Abonnement terminé : le client écrit toujours, le pro ne lit pas
  await clinique.update({ subscriptionStatus: 'overdue', subscriptionValidUntil: new Date(Date.now() - 86400000) });
  moi = client;
  assert.equal((await appel('POST', '/messages', { linkId, content: 'SECRET-MESSAGE' })).status, 201);
  assert.ok(!JSON.stringify(notifs.at(-1)).includes('SECRET-MESSAGE'));
  moi = pro;
  assert.equal((await appel('GET', `/messages?linkId=${linkId}`)).status, 402);
  r = await appel('GET', '/list');
  assert.ok(!JSON.stringify(r.d).includes('SECRET-MESSAGE') && !JSON.stringify(r.d).includes('Awa'));
  assert.equal(await appelProPermis(client.numeroH, pro.numeroH), false);

  // Rappel la veille : au client et au pro, une seule fois
  const demain = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await Appointment.create({ professionalAccountId: clinique.id, patientNumeroH: client.numeroH, patientName: 'Awa Test', type: 'written', appointmentDate: demain, appointmentTime: '10:00', service: 'Consultation', status: 'accepted' });
  assert.equal(await rappelerRendezVous(), 1);
  assert.equal(await rappelerRendezVous(), 0);
  const rappels = await Notification.findAll({ where: { type: 'rappel_rendez_vous', recipientNumeroH: [client.numeroH, pro.numeroH] } });
  assert.equal(rappels.length, 2);
  assert.match(rappels.find((n) => n.recipientNumeroH === client.numeroH).message, /demain à 10:00 avec TEST Clinique/);
});
