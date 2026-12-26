// Messagerie : la famille (avec le lien exact) et les voisins s'écrivent sans
// demande d'ami ; une information part où la personne le choisit — base de test.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('messagerie : famille, voisins et envoi d\'une information', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { default: User } = await import('../src/models/User.js');
  const reel = await import('../src/middleware/auth.js');
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: { ...reel, authenticate: async (req, _res, next) => { req.user = await User.findOne({ where: { numeroH: req.headers['x-test-user'] } }); next(); } },
  });
  mock.module(new URL('../src/services/idriveStorage.js', import.meta.url).href, { namedExports: { uploadToIDrive: async () => null } });
  const { sequelize } = await import('../src/config/database.js');
  const M = async (n) => (await import(`../src/models/${n}.js`)).default;
  const [Friend, FriendRequest, CoupleLink, PC, Groupe, MsgQuartier, MsgFamille, ActivityGroup] = await Promise.all(
    ['Friend', 'FriendRequest', 'CoupleLink', 'ParentChildLink', 'ResidenceGroup', 'ResidenceMessage', 'FamilyTreeMessage', 'ActivityGroup'].map(M));
  const { FamilyTree } = await import('../src/models/additional.js');
  for (const m of [User, Friend, FriendRequest, CoupleLink, PC, Groupe, MsgQuartier, MsgFamille, ActivityGroup, FamilyTree]) await m.sync();
  const [{ default: friends }, { default: partages }, { default: familyTree }, { default: residences }] = await Promise.all(
    ['friends', 'partages', 'familyTree', 'residences'].map((r) => import(`../src/routes/${r}.js`)));

  const id = `TL${Date.now()}`;
  const N = (x) => `${id}-${x}`;
  const lieu = `quartier ${id}`.toLowerCase();
  const gens = { moi: 'HOMME', papa: 'HOMME', mamie: 'FEMME', tante: 'FEMME', cousin: 'HOMME', soeur: 'FEMME', epouse: 'FEMME', voisin: 'HOMME', inconnu: 'HOMME' };
  for (const [nom, genre] of Object.entries(gens)) {
    await User.create({ numeroH: N(nom), password: 'x', prenom: nom, nomFamille: nom === 'tante' ? 'Sow' : 'Diallo', genre, generation: 'G96', type: 'vivant', isActive: true,
      photo: `/uploads/${nom}.jpg`, treeVisibility: nom === 'cousin' ? 'name_only' : 'name_photo', lieu1: ['moi', 'voisin'].includes(nom) ? lieu : 'Non spécifié' });
  }
  const parent = (p, e, parentType) => PC.create({ parentNumeroH: N(p), childNumeroH: N(e), parentType, initiatedByNumeroH: N(p), status: 'active', isActive: true });
  await parent('papa', 'moi', 'pere'); await parent('papa', 'soeur', 'pere');
  await parent('mamie', 'papa', 'mere'); await parent('mamie', 'tante', 'mere'); await parent('tante', 'cousin', 'mere');
  await CoupleLink.create({ numeroH1: N('moi'), numeroH2: N('epouse'), husbandNumeroH: N('moi'), wifeNumeroH: N('epouse'), initiatedByNumeroH: N('moi'), status: 'active', isActive: true });
  const quartier = await Groupe.create({ location: lieu, title: 'Mon quartier', description: 'x', admin: N('voisin'), members: [N('moi'), N('voisin')], createdBy: N('voisin') });

  const app = express(); app.use(express.json({ limit: '50mb' }));
  app.use('/f', friends); app.use('/p', partages); app.use('/t', familyTree); app.use('/r', residences);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await sequelize.close(); });
  const appel = async (chemin, corps, qui = 'moi') => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, {
      method: corps ? 'POST' : 'GET', headers: { 'x-test-user': N(qui), 'Content-Type': 'application/json' }, body: corps ? JSON.stringify(corps) : undefined });
    return { s: r.status, d: await r.json() };
  };

  // Toute la famille, avec son lien exact
  const famille = (await appel('/f/family-contacts')).d.contacts;
  const lien = Object.fromEntries(famille.map((c) => [c.prenom, c.relation]));
  assert.deepEqual(lien, { papa: 'Père', mamie: 'Grand-mère', tante: 'Tante', cousin: 'Cousin', soeur: 'Sœur', epouse: 'Épouse' });
  assert.equal(famille.find((c) => c.prenom === 'tante').photo, '/uploads/tante.jpg');
  assert.equal(famille.find((c) => c.prenom === 'cousin').photo, null, 'photo cachée par son choix');
  assert.deepEqual((await appel('/f/quartier-contacts')).d.contacts.map((c) => c.prenom), ['voisin']);

  // Écrire : chacun a sa bonne conversation, la même dans les deux sens
  const ecrire = (a, qui) => appel('/f/start-conversation', { toUser: N(a) }, qui);
  assert.equal((await ecrire('papa')).d.type, 'parent');
  assert.equal((await ecrire('moi', 'papa')).d.type, 'child');
  assert.equal((await ecrire('epouse')).d.type, 'couple');
  // Ouverte plusieurs fois au même instant : une seule discussion
  const memeInstant = await Promise.all([ecrire('tante'), ecrire('tante'), ecrire('moi', 'tante'), ecrire('tante')]);
  assert.equal(new Set(memeInstant.map((r) => r.d.linkId)).size, 1);
  const avecTante = await ecrire('tante');
  assert.equal(avecTante.d.type, 'friend');
  assert.equal((await ecrire('moi', 'tante')).d.linkId, avecTante.d.linkId);
  assert.equal((await ecrire('voisin')).d.type, 'friend');
  assert.equal((await ecrire('inconnu')).s, 403);
  // Écrire à sa famille ou à un voisin n'en fait jamais un « ami »
  const liens = Object.fromEntries((await appel('/f/list')).d.friends.map((f) => [f.prenom, f.lien]));
  assert.deepEqual(liens, { tante: 'famille', voisin: 'voisin' });
  assert.notEqual((await appel('/f/send-request', { toUser: N('voisin') })).s, 200);

  // Envoi d'une information, avec sa photo, là où je le choisis
  const dest = (await appel('/p/destinations')).d;
  assert.deepEqual(dest.quartiers.map((q) => q.id), [quartier.id]);
  assert.equal(dest.personnes.find((p) => p.prenom === 'soeur').relation, 'Sœur');
  const photo = 'data:image/png;base64,' + Buffer.from('photo').toString('base64');
  const info = { type: 'mariage', texte: '💍 MARIAGE', card: { photoFF: photo, message: 'x' } };
  assert.equal((await appel('/p/info', { ...info, destinations: {} })).s, 400);
  const r = await appel('/p/info', { ...info, destinations: { familles: [''], quartiers: [quartier.id], personnes: [N('papa'), N('soeur'), N('inconnu')] } });
  assert.equal(r.s, 201);
  assert.equal(r.d.envoyes, 4);
  assert.deepEqual(r.d.echecs, ['inconnu Diallo']);
  const recu = (await appel('/t/messages', null, 'tante')).d;
  assert.equal(recu.messages[0].content, '💍 MARIAGE');
  assert.match(recu.messages[0].mediaUrl, /^\/api\/fichiers\//);
  assert.equal(recu.photos[N('moi')], '/uploads/moi.jpg');
  const mur = (await appel(`/r/groups/${quartier.id}/messages`, null, 'voisin')).d;
  assert.equal(mur.messages[0].category, 'mariage');
  assert.equal(mur.messages[0].evenement, true);
  assert.equal(mur.photos[N('moi')], '/uploads/moi.jpg');
  // Jamais dans un quartier qui n'est pas le sien
  assert.equal((await appel('/p/info', { ...info, destinations: { quartiers: [quartier.id] } }, 'inconnu')).s, 400);
});
