// Réseaux : validation par l'admin, 3 imams par mosquée, aucun numéro donné.
// Défi éducatif : un double appui ne compte les points qu'une fois.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('réseaux validés et points comptés une fois', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai,
    authenticate: (req, _res, next) => { const nh = req.headers['x-moi']; req.userId = nh; req.user = { numeroH: nh, prenom: nh, nomFamille: 'Test', role: nh === 'TR-ADMIN' ? 'admin' : 'user' }; next(); },
    requireAdmin: (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ success: false })) } });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  const M = {};
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js'))) M[f.slice(0, -3)] = (await import(new URL(f, modeles).href)).default;
  const { sequelize } = await import('../src/config/database.js');
  const { initAllTables, creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  await M.User.sync();
  await creerTablesManquantesSecondaires();
  await initAllTables();
  const defi = (await import('../src/routes/defiEducatif.js')).default; // prépare les modèles du jeu
  for (const m of ['Game', 'GamePlayer', 'GameQuestion', 'GameAnswer', 'GameDeposit', 'GameTransaction', 'Notification']) await M[m].sync();

  const app = express();
  app.use(express.json());
  app.use('/i', (await import('../src/routes/imam-network.js')).default);
  app.use('/a', (await import('../src/routes/reseauxAdmin.js')).default);
  app.use('/d', defi);
  const serveur = app.listen(0);
  const gens = ['TR-ADMIN', 'TR-1', 'TR-2', 'TR-3', 'TR-4', 'TR-F'];
  let jeu; let partie;
  const nettoyer = async () => {
    for (const j of [jeu, partie].filter(Boolean)) { for (const m of ['GameTransaction', 'GameAnswer', 'GameQuestion', 'GameDeposit', 'GamePlayer']) await M[m].destroy({ where: { gameId: j.id } }); await M.Game.destroy({ where: { id: j.id } }); }
    for (const [table, col] of [['imam_connections', 'imam_numero_h'], ['imam_community_members', 'imam_numero_h'], ['imam_network_profiles', 'numero_h'], ['pro_network_profiles', 'numero_h'], ['users', 'numero_h']]) {
      await sequelize.query(`DELETE FROM ${table} WHERE ${col} IN (:gens)`, { replacements: { gens } });
    }
    await M.Notification.destroy({ where: { recipientNumeroH: gens } });
  };
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  await nettoyer();
  for (const [i, numeroH] of gens.entries()) {
    await M.User.create({ numeroH, password: 'x', prenom: numeroH, nomFamille: 'Test', tel1: `+224 699 00 22 0${i}`, genre: 'AUTRE', generation: 'G96', type: 'vivant', isActive: true, role: i ? 'user' : 'admin' });
  }
  const api = async (moi, method, chemin, corps) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, { method, headers: { 'Content-Type': 'application/json', 'x-moi': moi }, body: corps && JSON.stringify(corps) });
    return { code: r.status, ...(await r.json()) };
  };
  const mosquee = { nom_mosquee: 'Grande Mosquée de Testville', quartier: 'Centre', ville: 'Testville', pays: 'Guinée', bio: 'Imam depuis 10 ans' };
  const liste = async () => (await api('TR-F', 'GET', '/i/imams/Guin%C3%A9e?search=testville')).imams.map((x) => x.numero_h);
  const dossier = async (nh) => (await api('TR-ADMIN', 'GET', '/a')).inscriptions.find((x) => x.numero_h === nh);

  // Saisies refusées
  assert.equal((await api('TR-1', 'POST', '/i/register', { ...mosquee, quartier: '' })).code, 400);
  assert.equal((await api('TR-1', 'POST', '/i/register', { ...mosquee, bio: 'Appelez 622 11 22 33' })).code, 400);

  // Avant l'accord : invisible, et pas d'accès aux fidèles
  assert.equal((await api('TR-1', 'POST', '/i/register', mosquee)).profile.statut, 'pending');
  assert.deepEqual(await liste(), []);
  assert.equal((await api('TR-1', 'GET', '/i/community')).code, 403);
  assert.equal((await api('TR-F', 'POST', '/i/community/join/TR-1', {})).code, 404);
  assert.equal((await api('TR-1', 'GET', '/a')).code, 403); // réservé à l'admin

  // 3 imams validés, le 4e (nom écrit autrement) attend et l'admin est alerté
  const noms = ['Grande Mosquée de Testville', 'grande mosquee testville', 'La Grande Mosquée de Testville', 'GRANDE MOSQUÉE Testville'];
  for (let n = 1; n <= 4; n++) {
    if (n > 1) await api(`TR-${n}`, 'POST', '/i/register', { ...mosquee, nom_mosquee: noms[n - 1] });
    const r = await api('TR-ADMIN', 'PUT', `/a/imam/${(await dossier(`TR-${n}`)).id}`, { decision: 'approved' });
    assert.equal(r.code, n <= 3 ? 200 : 409, r.message);
  }
  assert.equal((await liste()).length, 3);
  assert.equal((await dossier('TR-4')).dejaImams.length, 3);
  const alertes = await M.Notification.findAll({ where: { recipientNumeroH: 'TR-ADMIN' } });
  assert.ok(alertes.some((x) => /déjà 3 imams/.test(x.message)));

  // Un imam retiré (décès, départ) libère la place ; l'admin peut aussi accepter une exception
  await api('TR-ADMIN', 'PUT', `/a/imam/${(await dossier('TR-1')).id}`, { decision: 'rejected', reason: 'Départ' });
  assert.equal((await api('TR-ADMIN', 'PUT', `/a/imam/${(await dossier('TR-4')).id}`, { decision: 'approved' })).code, 200);
  const un = (await dossier('TR-1')).id;
  assert.equal((await api('TR-ADMIN', 'PUT', `/a/imam/${un}`, { decision: 'approved' })).code, 409);
  assert.equal((await api('TR-ADMIN', 'PUT', `/a/imam/${un}`, { decision: 'approved', exception: true })).code, 200);

  // Le numéro du fidèle n'est jamais donné
  assert.equal((await api('TR-F', 'POST', '/i/community/join/TR-1', {})).code, 200);
  const com = await api('TR-1', 'GET', '/i/community');
  assert.equal(com.total, 1);
  assert.ok(!JSON.stringify(com).includes('699 00 22'));
  // Fidèle : il se voit membre, et l'imam n'est prévenu qu'une fois
  const vue = async (moi, nh) => (await api(moi, 'GET', '/i/imams/Guin%C3%A9e?search=testville')).imams.find((x) => x.numero_h === nh);
  const avis = (nh, type) => M.Notification.count({ where: { recipientNumeroH: nh, type } });
  await api('TR-F', 'POST', '/i/community/join/TR-1', {});
  assert.equal(await avis('TR-1', 'community_join'), 1);
  assert.equal((await vue('TR-F', 'TR-1')).membre, true);
  await api('TR-F', 'DELETE', '/i/community/leave/TR-1');
  assert.equal((await vue('TR-F', 'TR-1')).membre, false);
  // Entre imams : demande (une seule notification), vue des deux côtés, puis acceptée
  assert.equal((await api('TR-F', 'POST', '/i/connect/TR-3')).code, 403);
  const avant = await avis('TR-3', 'imam_connection'); // la validation par l'admin en a déjà envoyé
  for (let n = 0; n < 2; n++) assert.equal((await api('TR-2', 'POST', '/i/connect/TR-3')).code, 200);
  assert.equal(await avis('TR-3', 'imam_connection'), avant + 1);
  assert.equal((await vue('TR-2', 'TR-3')).demande_envoyee, 'pending');
  assert.equal((await vue('TR-3', 'TR-2')).demande_recue, 'pending');
  assert.equal((await api('TR-3', 'PUT', '/i/connect/TR-2/accept')).code, 200);
  assert.equal((await vue('TR-2', 'TR-3')).demande_envoyee, 'accepted');
  // Changer de mosquée demande une nouvelle validation, corriger sa présentation non
  assert.equal((await api('TR-1', 'POST', '/i/register', { ...mosquee, bio: 'Nouvelle présentation' })).profile.statut, 'approved');
  assert.equal((await api('TR-1', 'POST', '/i/register', { ...mosquee, ville: 'Ailleurs' })).profile.statut, 'pending');

  // Les autres professionnels (« Mes confrères ») n'ont rien à faire valider ici
  await sequelize.query("INSERT INTO pro_network_profiles (numero_h, pro_type, nom_structure, ville) VALUES ('TR-2', 'journalist', 'Radio Test', 'Testville')");
  assert.ok(!(await api('TR-ADMIN', 'GET', '/a')).inscriptions.some((x) => x.source === 'pro' && x.numero_h === 'TR-2'));

  // ── Défi éducatif ──
  const req = (m) => Object.fromEntries(Object.entries(M[m].rawAttributes).filter(([, a]) => a.allowNull === false && a.defaultValue === undefined && !a.primaryKey).map(([k, a]) => [k, ['STRING', 'TEXT'].includes(a.type.key) ? 'TR-1' : 1]));
  jeu = await M.Game.create({ ...req('Game'), createdBy: 'TR-1', juryNumeroH: 'TR-1', status: 'active' });
  await M.GamePlayer.create({ ...req('GamePlayer'), gameId: jeu.id, numeroH: 'TR-1', isActive: true });
  const joueur = await M.GamePlayer.create({ ...req('GamePlayer'), gameId: jeu.id, numeroH: 'TR-2', isActive: true, balance: 0 });
  await M.GameDeposit.create({ ...req('GameDeposit'), gameId: jeu.id, initialAmount: 50000, currentAmount: 50000 });
  const q = await M.GameQuestion.create({ ...req('GameQuestion'), gameId: jeu.id, askedBy: 'TR-1', questionContent: 'Q ?', questionType: 'text' });
  const reponses = await Promise.all([1, 2, 3].map(() => api('TR-2', 'POST', `/d/games/${jeu.id}/answers`, { questionId: q.id, answerContent: 'R' })));
  assert.deepEqual(reponses.map((r) => r.code).sort(), [200, 400, 400], JSON.stringify(reponses));
  const answerId = reponses.find((r) => r.code === 200).answer.id;
  const v = await Promise.all([1, 2, 3].map(() => api('TR-1', 'POST', `/d/games/${jeu.id}/validate-answer`, { answerId, validation: 'correct' })));
  assert.deepEqual(v.map((r) => r.code).sort(), [200, 400, 400], JSON.stringify(v));
  assert.equal(await M.GameTransaction.count({ where: { gameId: jeu.id, playerId: joueur.id } }), 1);

  // Partie complète sans jury : créer, rejoindre, démarrer, demander, répondre, juger
  partie = (await api('TR-1', 'POST', '/d/games', {})).game;
  const d = `/d/games/${partie.id}`;
  const poser = (moi) => api(moi, 'POST', `${d}/questions`, { questionContent: '2 + 2 ?' });
  const tour = async () => (await api('TR-1', 'GET', d)).game.currentPlayerTurn;
  assert.equal((await api('TR-1', 'POST', `${d}/start`)).code, 400); // seul
  assert.equal((await api('TR-2', 'POST', `${d}/join`)).code, 200);
  assert.equal((await api('TR-2', 'POST', `${d}/join`)).dejaDansLeJeu, true);
  assert.equal((await api('TR-2', 'POST', `${d}/start`)).code, 403); // pas le créateur
  assert.equal((await api('TR-1', 'POST', `${d}/start`)).code, 200);
  assert.equal((await api('TR-1', 'POST', `${d}/start`)).code, 400); // déjà commencé
  const q1 = (await poser('TR-1')).question.id;
  assert.equal((await api('TR-1', 'POST', `${d}/answers`, { questionId: q1, answerContent: '4' })).code, 400); // sa propre question
  const r1 = (await api('TR-2', 'POST', `${d}/answers`, { questionId: q1, answerContent: '4' })).answer.id;
  assert.equal((await api('TR-2', 'POST', `${d}/validate-answer`, { answerId: r1, validation: 'correct' })).code, 403); // on ne se juge pas soi-même
  assert.equal((await api('TR-1', 'POST', `${d}/validate-answer`, { answerId: r1, validation: 'correct' })).allAnswersValidated, true);
  assert.equal(await tour(), 'TR-2');
  // Inviter : une vraie notification, jamais un ajout d'office
  const inviter = async (moi, numeroH) => (await api(moi, 'POST', `${d}/inviter`, { numeroH })).code;
  assert.equal(await inviter('TR-F', 'TR-3'), 403); // pas dans le défi
  assert.equal(await inviter('TR-1', 'INCONNU 9'), 404);
  assert.equal(await inviter('TR-1', 'TR-2'), 400); // déjà joueur
  assert.equal(await inviter('TR-1', 'TR-3'), 200);
  assert.equal(await inviter('TR-1', 'TR-3'), 400); // déjà invité
  const invitation = await M.Notification.findAll({ where: { recipientNumeroH: 'TR-3', type: 'defi_invitation' } });
  assert.equal(invitation.length, 1);
  assert.ok(invitation[0].message.includes(`défi n° ${partie.id}.`)); // lu par la cloche
  assert.equal(await M.GamePlayer.count({ where: { gameId: partie.id } }), 2);
  // Refuser de répondre termine aussi la question
  const q2 = (await poser('TR-2')).question.id;
  assert.equal((await api('TR-1', 'POST', `${d}/answers`, { questionId: q2, isVoluntaryRefusal: true })).code, 200);
  assert.equal(await tour(), 'TR-1');
});
