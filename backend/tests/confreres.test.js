// « Mes confrères » : mise en relation entre établissements, et protection des
// données (rien avant l'accord, jamais de contact, blocage) — base de test.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('réseau « Mes confrères »', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const notifs = [];
  mock.module(new URL('../src/services/notificationMessages.js', import.meta.url).href, {
    namedExports: { notifierNouveauMessage: (n) => notifs.push(n), notifierAppel: async () => {}, OPTIONS_PUSH: {} },
  });
  const { config } = await import('../config.js');
  const { default: jwt } = await import('jsonwebtoken');
  const { default: User } = await import('../src/models/User.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { default: confreres } = await import('../src/routes/confreres.js');
  const { default: conversations } = await import('../src/routes/conversationsPro.js');
  const { nomPourAppelPro, appelProPermis } = await import('../src/services/conversationsPro.js');
  const { ensureConfreres } = await import('../src/services/confreres.js');
  const { sequelize } = await import('../src/config/database.js');
  for (const m of [User, ProfessionalAccount, Payment, Notification]) await m.sync();
  await ensureConfreres();
  const nettoyer = async () => {
    for (const q of [
      "DELETE FROM friend_messages WHERE numero_h LIKE 'TEST-CF-%'",
      "DELETE FROM confreres_pro WHERE de_compte IN (SELECT id FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-CF-%')",
      "DELETE FROM confreres_retires WHERE professional_account_id IN (SELECT id FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-CF-%')",
      "DELETE FROM notifications WHERE recipient_numero_h LIKE 'TEST-CF-%'",
      "DELETE FROM professional_accounts WHERE owner_numero_h LIKE 'TEST-CF-%'", "DELETE FROM users WHERE numero_h LIKE 'TEST-CF-%'",
    ]) await sequelize.query(q).catch(() => {});
  };
  await nettoyer();
  const creer = async (cle, plus) => {
    const numeroH = `TEST-CF-${cle}`;
    await User.create({ numeroH, prenom: 'Secret', nomFamille: `Patron${cle}`, type: 'vivant', password: 'x', genre: 'FEMME', isActive: true });
    return ProfessionalAccount.create({
      type: 'clinic', name: `ZZ Etab ${cle}`, city: 'Kindia', status: 'approved', isActive: true, subscriptionStatus: 'active', ownerNumeroH: numeroH,
      phone: '620967018', email: 'secret@exemple.test', address: 'ADRESSE-SECRETE', photo: 'https://exemple.test/logo.png', ...plus,
    });
  };
  const a = await creer('A', { planType: 'visibility' });
  const b = await creer('B', { planType: 'full' });
  const c = await creer('C', { type: 'commerce' });
  const attente = await creer('ATTENTE', { status: 'pending' });

  const app = express(); app.use(express.json()); app.use('/r', confreres); app.use('/c', conversations);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  const appel = async (compte, methode, chemin, corps) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin.replace(':moi', compte.id)}`, {
      method: methode, body: corps ? JSON.stringify(corps) : undefined,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ numeroH: compte.ownerNumeroH }, config.JWT_SECRET)}` },
    });
    const d = await r.json().catch(() => ({}));
    return { status: r.status, d, texte: JSON.stringify(d) };
  };
  const annuaire = (compte, q = '') => appel(compte, 'GET', `/r/:moi/annuaire?nom=ZZ%20Etab${q}`);
  const noms = (r) => r.d.etablissements.map((e) => e.nom);

  // La recherche : approuvés seulement, sans contact, sans nom de personne
  let r = await annuaire(a);
  assert.equal(r.status, 200, r.texte);
  assert.deepEqual(noms(r), ['ZZ Etab B', 'ZZ Etab C']);
  assert.ok(!/620967018|exemple\.test\/?"|secret@|ADRESSE|Patron|TEST-CF/.test(r.texte), r.texte);
  assert.deepEqual(Object.keys(r.d.etablissements[0]).sort(), ['etat', 'id', 'lienId', 'logo', 'nom', 'pays', 'type', 'ville']);
  assert.deepEqual(noms(await annuaire(a, '&type=commerce')), ['ZZ Etab C']);
  assert.deepEqual(noms(await annuaire(a, '&type=clinic,commerce')), ['ZZ Etab B', 'ZZ Etab C']);
  assert.deepEqual(noms(await annuaire(a, '&ville=Labe')), []);
  assert.equal((await annuaire(a, '&type=inconnu')).status, 400);

  // L'espace d'un autre, ou un compte non approuvé : refusé
  assert.equal((await appel(c, 'GET', `/r/${a.id}`)).status, 403);
  assert.equal((await appel(attente, 'GET', '/r/:moi')).status, 403);
  assert.equal((await appel(a, 'POST', '/r/:moi/demandes', { vers: attente.id })).status, 404);
  assert.equal((await appel(a, 'POST', '/r/:moi/demandes', { vers: a.id })).status, 400);

  // Demande : on ne s'écrit pas avant l'accord
  r = await appel(a, 'POST', '/r/:moi/demandes', { vers: b.id });
  assert.equal(r.status, 201, r.texte);
  const { lienId } = r.d;
  assert.equal((await appel(a, 'POST', '/r/:moi/demandes', { vers: b.id })).d.lienId, lienId);
  assert.equal(await Notification.count({ where: { recipientNumeroH: b.ownerNumeroH, type: 'confrere' } }), 1);
  assert.equal((await appel(a, 'POST', '/c/messages', { linkId: lienId, content: 'x' })).status, 403);
  assert.equal(await appelProPermis(a.ownerNumeroH, b.ownerNumeroH), false);
  // Seul celui qui reçoit accepte
  assert.equal((await appel(a, 'POST', `/r/:moi/liens/${lienId}/accepter`)).status, 404);
  assert.equal((await appel(c, 'POST', `/r/:moi/liens/${lienId}/accepter`)).status, 404);
  assert.equal((await appel(b, 'GET', '/r/:moi')).d.recues[0].nom, 'ZZ Etab A');
  assert.equal((await appel(b, 'POST', `/r/:moi/liens/${lienId}/accepter`)).status, 200);
  assert.equal((await appel(a, 'GET', '/r/:moi')).d.confreres[0].nom, 'ZZ Etab B');

  // Discussion au nom des établissements, jamais des personnes
  assert.equal((await appel(a, 'POST', '/c/messages', { linkId: lienId, content: 'Bonjour confrère' })).status, 201);
  assert.equal(notifs.at(-1).expediteur.prenom, 'ZZ Etab A');
  assert.deepEqual(notifs.at(-1).destinataires, [b.ownerNumeroH]);
  await appel(b, 'POST', '/c/messages', { linkId: lienId, content: 'Bonjour' });
  r = await appel(a, 'GET', `/c/messages?linkId=${lienId}`);
  assert.deepEqual(r.d.messages.map((m) => m.authorName), ['ZZ Etab A', 'ZZ Etab B']);
  assert.ok(!r.texte.includes('Patron'));
  r = await appel(b, 'GET', '/c/list');
  assert.equal(r.d.conversations[0].nom, 'ZZ Etab A');
  assert.equal(r.d.conversations[0].confrere, true);
  assert.ok(!r.texte.includes('Patron'));
  assert.equal((await appel(c, 'GET', `/c/messages?linkId=${lienId}`)).status, 403);
  assert.equal(await nomPourAppelPro(lienId, a.ownerNumeroH, b.ownerNumeroH, 'Secret Patron'), 'ZZ Etab A');
  assert.equal(await appelProPermis(c.ownerNumeroH, b.ownerNumeroH), false);

  // Abonnement terminé : averti, mais ne voit ni la demande ni le message
  await b.update({ subscriptionStatus: 'overdue', subscriptionValidUntil: new Date(Date.now() - 86400000) });
  await appel(a, 'POST', '/c/messages', { linkId: lienId, content: 'MESSAGE-CACHE' });
  assert.ok(!JSON.stringify(notifs.at(-1)).includes('MESSAGE-CACHE'));
  assert.ok(!JSON.stringify(notifs.at(-1).expediteur).includes('Etab A'));
  await appel(c, 'POST', '/r/:moi/demandes', { vers: b.id });
  const derniere = await Notification.findOne({ where: { recipientNumeroH: b.ownerNumeroH, type: 'confrere' }, order: [['created_at', 'DESC']] });
  assert.ok(!derniere.message.includes('Etab C'));
  r = await appel(b, 'GET', '/r/:moi');
  assert.equal(r.status, 402); assert.equal(r.d.enAttente, 1); assert.ok(!r.texte.includes('Etab C'));
  assert.equal((await appel(b, 'GET', `/c/messages?linkId=${lienId}`)).status, 402);
  r = await appel(b, 'GET', '/c/list');
  assert.ok(!/MESSAGE-CACHE|Etab A/.test(r.texte));
  await b.update({ subscriptionStatus: 'active', subscriptionValidUntil: null });

  // Refus : pas de nouvelle demande tout de suite ; celui qui a refusé peut changer d'avis
  r = await appel(b, 'GET', '/r/:moi');
  await appel(b, 'POST', `/r/:moi/liens/${r.d.recues[0].lienId}/refuser`);
  assert.equal((await appel(c, 'POST', '/r/:moi/demandes', { vers: b.id })).status, 409);
  assert.equal((await appel(b, 'POST', '/r/:moi/demandes', { vers: c.id })).status, 201);
  // Les deux se demandent : c'est un accord
  assert.equal((await appel(c, 'POST', '/r/:moi/demandes', { vers: b.id })).d.etat, 'confrere');

  // Bloqué : plus de message, d'appel, ni de trace de l'un pour l'autre ; seul le bloqueur débloque
  assert.equal((await appel(b, 'POST', `/r/:moi/liens/${lienId}/bloquer`)).status, 200);
  assert.equal((await appel(a, 'POST', '/c/messages', { linkId: lienId, content: 'x' })).status, 403);
  assert.equal(await nomPourAppelPro(lienId, a.ownerNumeroH, b.ownerNumeroH, ''), null);
  assert.deepEqual(noms(await annuaire(a)), ['ZZ Etab C']);
  assert.equal((await appel(a, 'POST', '/r/:moi/demandes', { vers: b.id })).status, 404);
  assert.equal((await appel(a, 'POST', `/r/:moi/liens/${lienId}/debloquer`)).status, 404);
  assert.ok(!(await appel(a, 'GET', '/r/:moi')).texte.includes('Etab B'));
  assert.equal((await appel(b, 'GET', '/r/:moi')).d.bloques.length, 1);
  assert.equal((await appel(b, 'POST', `/r/:moi/liens/${lienId}/debloquer`)).status, 200);
  assert.equal((await appel(a, 'POST', '/c/messages', { linkId: lienId, content: 'x' })).status, 403);

  // Ne plus apparaître : introuvable, mais ses confrères restent
  await appel(b, 'PUT', '/r/:moi/visibilite', { visible: false });
  assert.deepEqual(noms(await annuaire(a)), ['ZZ Etab C']);
  assert.equal((await appel(a, 'POST', '/r/:moi/demandes', { vers: b.id })).status, 404);
  r = await appel(b, 'GET', '/r/:moi');
  assert.equal(r.d.visible, false); assert.equal(r.d.confreres[0].nom, 'ZZ Etab C');

  // Action inconnue, signalement sans motif
  assert.equal((await appel(a, 'POST', `/r/:moi/liens/${lienId}/constructor`)).status, 404);
  assert.equal((await appel(a, 'POST', `/r/:moi/liens/${lienId}/signaler`, {})).status, 400);
  assert.equal((await appel(a, 'POST', `/r/:moi/liens/${lienId}/signaler`, { motif: 'Messages insistants' })).status, 200);
});
