// Créneaux libres : heures du pro, réservation directe, annulation — base PostgreSQL de test.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('calcul des heures libres', async () => {
  const { heuresLibres, verifierReglages, enMinutes } = await import('../src/utils/creneaux.js');
  const { reglages } = verifierReglages({ actif: true, duree: 60, places: 1, semaine: { 1: [['14:00', '16:30'], ['8:00', '10:00']] }, fermes: ['2030-01-14', 'n’importe quoi'] });
  const lundi = '2030-01-07';
  const avant = Date.parse('2030-01-01T00:00:00Z');
  assert.deepEqual(heuresLibres(reglages, lundi, [], avant), ['08:00', '09:00', '14:00', '15:00']);
  assert.deepEqual(heuresLibres(reglages, lundi, [enMinutes('08h30')], avant), ['14:00', '15:00'], 'un rendez-vous à cheval occupe deux heures');
  assert.deepEqual(heuresLibres({ ...reglages, places: 2 }, lundi, [480], avant).length, 4);
  assert.deepEqual(heuresLibres(reglages, '2030-01-14', [], avant), [], 'jour d’absence');
  assert.deepEqual(heuresLibres(reglages, '2030-01-08', [], avant), [], 'mardi fermé');
  assert.deepEqual(heuresLibres(reglages, lundi, [], Date.parse('2030-01-07T08:30:00Z')), ['14:00', '15:00'], 'jamais dans moins d’une heure');
  for (const faux of [{ duree: 7 }, { duree: 30, actif: true }, { duree: 30, places: 0 }, { duree: 30, semaine: { 1: [['12:00', '08:00']] } }, { duree: 30, semaine: { 1: [['08:00', '12:00'], ['11:00', '14:00']] } }]) assert.ok(verifierReglages(faux).erreur);
});

test('réserver une heure libre', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const client = { numeroH: 'TEST-CR-CLIENT', prenom: 'Awa', nomFamille: 'Test' };
  const autre = { numeroH: 'TEST-CR-AUTRE', prenom: 'Binta', nomFamille: 'Test' };
  const pro = { numeroH: 'TEST-CR-PRO' };
  let moi = client;
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vraieAuth = await import(auth);
  mock.module(auth, {
    namedExports: { ...vraieAuth, authenticate: (req, _res, next) => { const nh = req.headers['x-moi']; req.user = [client, autre, pro].find((u) => u.numeroH === nh) || moi; req.userId = req.user.numeroH; next(); } } });
  mock.module(new URL('../src/services/emailService.js', import.meta.url).href, { namedExports: { sendAppointmentAcceptedEmail: async () => {}, sendAppointmentRejectedEmail: async () => {} } });
  const { default: router } = await import('../src/routes/appointments.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: Appointment } = await import('../src/models/Appointment.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { sequelize } = await import('../src/config/database.js');
  const autresModeles = await Promise.all(['User', 'Payment'].map(async (m) => (await import(`../src/models/${m}.js`)).default));
  for (const M of [ProfessionalAccount, Appointment, Notification, ...autresModeles]) await M.sync();
  await sequelize.query('CREATE TABLE IF NOT EXISTS beauty_bookings (id SERIAL PRIMARY KEY, tenant_code VARCHAR(50) NOT NULL, client_nom VARCHAR(200) NOT NULL, client_telephone VARCHAR(50), service_id INTEGER, staff_id INTEGER, date_rdv DATE NOT NULL, heure_rdv VARCHAR(10), statut VARCHAR(30), notes TEXT)');
  const compte = await ProfessionalAccount.create({ type: 'beauty', name: 'TEST Salon créneaux', status: 'approved', isActive: true, subscriptionStatus: 'active', planType: 'visibility', ownerNumeroH: pro.numeroH, phone: '620000003', tenant_code: 'TEST-CR-SALON' });
  const app = express(); app.use(express.json()); app.use('/rdv', router);
  const serveur = app.listen(0);
  t.after(async () => {
    serveur.close();
    for (const q of ["DELETE FROM notifications WHERE recipient_numero_h LIKE 'TEST-CR-%'", 'DELETE FROM appointments WHERE professional_account_id = :id', 'DELETE FROM pro_creneaux WHERE pro_account_id = :id', "DELETE FROM beauty_bookings WHERE tenant_code = 'TEST-CR-SALON'", 'DELETE FROM professional_accounts WHERE id = :id']) await sequelize.query(q, { replacements: { id: compte.id } });
    await sequelize.close();
  });
  const appel = async (qui, methode, chemin, corps) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/rdv${chemin}`, { method: methode, headers: { 'Content-Type': 'application/json', 'x-moi': qui.numeroH }, body: corps && JSON.stringify(corps) });
    return { code: r.status, ...(await r.json()) };
  };
  const libres = async () => (await appel(client, 'GET', `/creneaux/${compte.id}`)).jours;
  const prendre = (qui, jour, heure) => appel(qui, 'POST', '/book', { professionalAccountId: compte.id, type: 'written', appointmentDate: jour, appointmentTime: heure, service: 'Coiffure', creneau: true });

  assert.equal((await appel(client, 'GET', `/creneaux/${compte.id}`)).actif, false, 'rien tant que le pro n’a rien réglé');
  const semaine = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((j) => [j, [['08:00', '12:00']]]));
  assert.equal((await appel(client, 'PUT', `/reglages/${compte.id}`, { actif: true, duree: 60, semaine })).code, 403, 'seul le pro règle ses heures');
  assert.equal((await appel(pro, 'PUT', `/reglages/${compte.id}`, { actif: true, duree: 60, places: 1, semaine })).code, 200);

  const jour = (await libres())[2].jour;
  const duJour = async () => (await libres()).find((j) => j.jour === jour)?.heures;
  assert.deepEqual(await duJour(), ['08:00', '09:00', '10:00', '11:00']);

  // Deux clients au même instant : un seul a l'heure
  const deux = await Promise.all([prendre(client, jour, '09:00'), prendre(autre, jour, '09:00')]);
  assert.deepEqual(deux.map((r) => r.code).sort(), [201, 409]);
  const gagnant = deux[0].code === 201 ? client : autre;
  const rdv = deux.find((r) => r.code === 201);
  assert.equal(rdv.confirme, true);
  assert.equal(rdv.appointment.status, 'accepted');
  assert.deepEqual(await duJour(), ['08:00', '10:00', '11:00']);
  const notif = await Notification.findOne({ where: { recipientNumeroH: gagnant.numeroH, type: 'appointment_accepted' } });
  assert.match(notif.message, /confirmé/);
  assert.match(notif.message, /620000003/, 'les contacts du pro, comme pour un rendez-vous accepté');
  assert.equal((await prendre(client, jour, '08:30')).code, 409, 'une heure hors créneau est refusée');

  // Un rendez-vous écrit par le pro dans sa gestion occupe aussi l'heure
  await sequelize.query("INSERT INTO beauty_bookings (tenant_code, client_nom, date_rdv, heure_rdv, statut) VALUES ('TEST-CR-SALON', 'Au téléphone', :jour, '10:00', 'confirme')", { replacements: { jour } });
  assert.deepEqual(await duJour(), ['08:00', '11:00']);

  // Le client annule : l'heure redevient libre, le pro est prévenu
  const perdant = gagnant === client ? autre : client;
  assert.equal((await appel(perdant, 'POST', `/annuler/${rdv.appointment.id}`)).code, 404);
  assert.equal((await appel(gagnant, 'POST', `/annuler/${rdv.appointment.id}`)).code, 200);
  assert.equal((await appel(gagnant, 'POST', `/annuler/${rdv.appointment.id}`)).code, 409);
  assert.deepEqual(await duJour(), ['08:00', '09:00', '11:00']);
  assert.ok(await Notification.findOne({ where: { recipientNumeroH: pro.numeroH, type: 'appointment_cancelled' } }));

  // Trois rendez-vous à venir au plus par client
  const autres = (await libres()).filter((j) => j.jour !== jour);
  for (let i = 0; i < 3; i += 1) assert.equal((await prendre(client, autres[i].jour, '11:00')).code, 201);
  assert.match((await prendre(client, autres[3].jour, '11:00')).message, /déjà 3 rendez-vous/);

  // Abonnement non payé : la demande est gardée en attente
  await compte.update({ subscriptionStatus: 'overdue', subscriptionValidUntil: new Date(Date.now() - 40 * 86400000) });
  const attente = await prendre(autre, autres[4].jour, '11:00');
  assert.deepEqual([attente.code, attente.confirme, attente.appointment?.status], [201, false, 'pending'], attente.message);
  assert.equal((await appel(pro, 'PUT', `/reglages/${compte.id}`, { actif: false, duree: 60 })).code, 402);
});
