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
  const { default: Friend } = await import('../src/models/Friend.js');
  await User.sync();
  await Friend.sync();
  const { default: Notification } = await import('../src/models/Notification.js');
  await Notification.sync();
  const [awa, ali, inconnu] = ['AWA', 'ALI', 'INCONNU'].map((n) => `TEST-SOCKET-${n}-${Date.now()}`);
  for (const numeroH of [awa, ali, inconnu]) {
    await sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, is_active, created_at, updated_at)
      VALUES (:numeroH, 'P', 'Test', 'x', 'FEMME', 'G95', 'vivant', true, NOW(), NOW())`, { replacements: { numeroH } });
  }
  await Friend.create({ userNumeroH: awa, friendNumeroH: ali, status: 'accepted' });
  const serveur = http.createServer();
  const io = initSocket(serveur, ['*']);
  await new Promise((r) => serveur.listen(0, r));
  const clients = [];
  t.after(async () => {
    clients.forEach((c) => c.close()); io.close();
    await Notification.destroy({ where: { recipientNumeroH: awa } });
    await Friend.destroy({ where: { userNumeroH: awa } });
    await sequelize.query('DELETE FROM users WHERE numero_h IN (:n)', { replacements: { n: [awa, ali, inconnu] } });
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

  // Réseaux qui ne se joignent pas : la voix passe par Moftal, entre ces deux connexions seulement
  const passe = recu(telephone, 'voix-relais');
  appelant.emit('voix-relais', { to: awa });
  assert.equal((await passe).from, ali);
  const son = recu(appelant, 'voix');
  telephone.emit('voix', { to: ali, son: new Uint8Array([1, 2, 3]).buffer });
  assert.deepEqual([...new Uint8Array((await son).son)], [1, 2, 3]);
  const indiscret = [];
  for (const c of [appelant, telephone]) c.on('voix', (d) => indiscret.push(d.from));
  ordinateur.emit('voix', { to: ali, son: new Uint8Array([9]).buffer }); // l'autre appareil n'est pas dans l'appel
  telephone.emit('voix', { to: ali, son: new Uint8Array(5000).buffer }); // trop gros
  const curieux = await ouvrir(inconnu);
  curieux.emit('call-answer', { to: ali, answer: {} }); // n'a jamais été appelé
  curieux.emit('voix-relais', { to: ali });
  curieux.emit('voix', { to: ali, son: new Uint8Array([9]).buffer });
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(indiscret, []);
  // Internet coupé un instant : l'appel reprend avec la nouvelle connexion
  appelant.disconnect();
  await new Promise((r) => setTimeout(r, 200));
  await new Promise((r) => { appelant.once('connect', r); appelant.connect(); });
  appelant.emit('voix-relais', { to: awa });
  const reprise = recu(telephone, 'voix');
  await new Promise((r) => setTimeout(r, 100));
  appelant.emit('voix', { to: awa, son: new Uint8Array([7]).buffer });
  assert.equal((await reprise).from, ali);
  // Raccroché : plus rien ne passe
  appelant.emit('call-end', { to: awa });
  await new Promise((r) => setTimeout(r, 100));
  indiscret.length = 0;
  telephone.emit('voix', { to: ali, son: new Uint8Array([1]).buffer });
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(indiscret, []);

  ordinateur.close();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(isUserOnline(awa), true);
  sonne = recu(telephone, 'incoming-call');
  appelant.emit('call-offer', { to: awa, offer: {}, callType: 'audio' });
  await sonne;

  // Un inconnu ne fait pas sonner ; les messages d'un appel gardent leur ordre
  const etranger = await ouvrir(inconnu);
  const ordre = [];
  telephone.on('incoming-call', (d) => ordre.push(d.from));
  telephone.on('ice-candidate', (d) => ordre.push(d.candidate));
  etranger.emit('call-offer', { to: awa, offer: {}, callType: 'audio' });
  appelant.emit('call-offer', { to: awa, offer: {}, callType: 'audio' });
  for (const candidate of ['c1', 'c2']) appelant.emit('ice-candidate', { to: awa, candidate });
  await new Promise((r) => setTimeout(r, 600));
  assert.deepEqual(ordre, [ali, 'c1', 'c2']);

  // Moftal fermé : l'appel attend, il est remis à l'ouverture avec ses adresses
  appelant.emit('call-end', { to: awa });
  telephone.close();
  await new Promise((r) => setTimeout(r, 300));
  appelant.emit('call-offer', { to: awa, offer: { sdp: 'z' }, callType: 'video' });
  appelant.emit('ice-candidate', { to: awa, candidate: 'c9' });
  await new Promise((r) => setTimeout(r, 300));
  const rouvert = await ouvrir(awa);
  const adresse = recu(rouvert, 'ice-candidate');
  const attendu = recu(rouvert, 'incoming-call');
  rouvert.emit('pret-appels');
  assert.equal((await attendu).offer.sdp, 'z');
  assert.equal((await adresse).candidate, 'c9');
  // Raccroché sans réponse : « appel manqué » enregistré ; l'appel ne sonne plus
  const manque = recu(rouvert, 'new-notification');
  appelant.emit('call-end', { to: awa });
  assert.equal((await manque).type, 'appel_manque');
  let sonneEncore = false;
  rouvert.once('incoming-call', () => { sonneEncore = true; });
  rouvert.emit('pret-appels');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(sonneEncore, false);
});
