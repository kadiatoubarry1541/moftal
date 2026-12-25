// Temps réel : un message vide n'arrête pas le serveur, et une personne connectée
// sur deux appareils reste joignable quand elle en ferme un.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as connecter } from 'socket.io-client';

test('socket : message vide et plusieurs appareils', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  process.env.JWT_SECRET ||= 'secret-de-test-uniquement';
  const { sequelize } = await import('../src/config/database.js');
  const { default: User } = await import('../src/models/User.js');
  const { ouvrirSession } = await import('../src/services/sessionsAppareils.js');
  const { initSocket, isUserOnline } = await import('../src/socket.js');
  await User.sync();
  const [awa, ali] = ['AWA', 'ALI'].map((n) => `TEST-SOCKET-${n}-${Date.now()}`);
  for (const numeroH of [awa, ali]) {
    await sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, is_active, created_at, updated_at)
      VALUES (:numeroH, 'P', 'Test', 'x', 'FEMME', 'G95', 'vivant', true, NOW(), NOW())`, { replacements: { numeroH } });
  }
  const serveur = http.createServer();
  const io = initSocket(serveur, ['*']);
  await new Promise((r) => serveur.listen(0, r));
  const clients = [];
  t.after(async () => {
    clients.forEach((c) => c.close()); io.close();
    await sequelize.query('DELETE FROM users WHERE numero_h IN (:n)', { replacements: { n: [awa, ali] } });
    await sequelize.close();
  });
  const ouvrir = async (numeroH) => {
    const c = connecter(`http://127.0.0.1:${serveur.address().port}`, { auth: { token: await ouvrirSession({ headers: {} }, numeroH) }, transports: ['websocket'] });
    clients.push(c);
    await new Promise((ok, non) => { c.on('connect', ok); c.on('connect_error', non); });
    return c;
  };
  const recu = (c, evenement) => new Promise((ok, non) => {
    const fin = setTimeout(() => non(new Error(`${evenement} non reçu`)), 3000);
    c.once(evenement, (d) => { clearTimeout(fin); ok(d); });
  });

  const telephone = await ouvrir(awa); const ordinateur = await ouvrir(awa); const appelant = await ouvrir(ali);
  for (const e of ['call-offer', 'call-answer', 'ice-candidate', 'call-end', 'call-rejected']) { appelant.emit(e); appelant.emit(e, null); }

  // Les deux appareils sonnent ; décrocher sur l'un arrête l'autre
  let sonne = Promise.all([recu(telephone, 'incoming-call'), recu(ordinateur, 'incoming-call')]);
  appelant.emit('call-offer', { to: awa, offer: { sdp: 'x' }, callType: 'audio' });
  assert.equal((await sonne)[0].from, ali);
  const suite = Promise.all([recu(appelant, 'call-answered'), recu(ordinateur, 'call-ended')]);
  telephone.emit('call-answer', { to: ali, answer: { sdp: 'y' } });
  await suite;

  ordinateur.close();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(isUserOnline(awa), true);
  sonne = recu(telephone, 'incoming-call');
  appelant.emit('call-offer', { to: awa, offer: {}, callType: 'audio' });
  await sonne;
});
