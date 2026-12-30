// Double authentification des administrateurs et mots de passe faciles refusés.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { refusMotDePasse } from '../src/utils/motDePasse.js';

test('mots de passe faciles refusés', () => {
  for (const m of ['', undefined, 12345678, 'azerty', '123456', '12345678', '87654321', '11111111', 'motdepasse', 'Motdepasse1', 'password123', 'azertyuiop', 'Moftal2026', 'Guinée224']) assert.ok(refusMotDePasse(m), String(m));
  assert.ok(refusMotDePasse('622123456', ['+224 622 12 34 56']), 'son téléphone');
  assert.ok(refusMotDePasse('fatoumata2', ['x@y.org', 'Fatoumata']), 'son nom');
  for (const m of ['Fouta-Djalon1', 'mangue bleue 7', 'سلام-كوناكري', 'kankan&78tk']) assert.equal(refusMotDePasse(m, ['622123456', 'Awa']), null, m);
});

test('double authentification', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  process.env.JWT_SECRET ||= 'secret-de-test-uniquement';
  const { default: router } = await import('../src/routes/auth.js');
  const { default: User } = await import('../src/models/User.js');
  const { sequelize } = await import('../src/config/database.js');
  const { codePour, pasActuel, enBase32, depuisBase32, desactiver } = await import('../src/services/doubleAuth.js');
  await User.sync();

  // Exemple officiel de la norme (RFC 6238, 59 s, SHA-1)
  const officiel = enBase32(Buffer.from('12345678901234567890'));
  assert.equal(depuisBase32(officiel).toString(), '12345678901234567890');
  assert.equal(codePour(officiel, 1), '287082');

  const tel = `65${String(Date.now()).slice(-7)}`, mdp = 'Fouta-Djalon1';
  const app = express(); app.use(express.json()); app.use('/api/auth', router);
  const serveur = app.listen(0);
  let n;
  t.after(async () => {
    serveur.close(); if (n) await desactiver(n);
    await sequelize.query('DELETE FROM users WHERE tel1 = :tel', { replacements: { tel } });
    await sequelize.close();
  });
  const appel = async (methode, chemin, corps, jeton) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/api/auth${chemin}`, {
      method: methode, headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) },
      body: corps ? JSON.stringify(corps) : undefined });
    return { status: r.status, d: await r.json() };
  };
  const connexion = (codeDouble) => appel('POST', '/login', { numeroH: tel, password: mdp, codeDouble });

  assert.equal((await appel('POST', '/register-quick', { telephone: tel, password: '123456' })).status, 400);
  assert.equal((await appel('POST', '/login', { numeroH: { a: 1 }, password: { a: 1 } })).status, 400, 'objet refusé, pas une panne');
  let r = await appel('POST', '/register-quick', { telephone: tel, password: mdp });
  assert.equal(r.status, 201, r.d.message);
  n = r.d.user.numeroH; const jeton = r.d.token;

  // Simple membre : pas concerné
  assert.equal((await appel('GET', '/double-auth', null, jeton)).d.disponible, false);
  assert.equal((await appel('POST', '/double-auth/preparer', { password: mdp }, jeton)).status, 403);

  await sequelize.query("UPDATE users SET role = 'admin' WHERE numero_h = :n", { replacements: { n } });
  const autre = (await connexion()).d.token;
  assert.ok(autre, 'tant que rien n’est activé, connexion normale');
  assert.equal((await appel('POST', '/double-auth/preparer', { password: 'faux' }, jeton)).status, 400);
  const { secret, uri } = (await appel('POST', '/double-auth/preparer', { password: mdp }, jeton)).d;
  assert.match(uri, /^otpauth:\/\/totp\//);
  assert.ok((await connexion()).d.token, 'préparée mais pas activée : la personne n’est jamais bloquée dehors');
  const [enBase] = await sequelize.query('SELECT secret FROM double_auth WHERE numero_h = :n', { replacements: { n }, type: 'SELECT' });
  assert.ok(!enBase.secret.includes(secret), 'clé chiffrée en base');

  r = await appel('POST', '/double-auth/activer', { code: codePour(secret, pasActuel() - 1) }, jeton);
  assert.equal(r.status, 200, r.d.message);
  const { codes } = r.d;
  assert.equal(new Set(codes).size, 10);
  assert.equal((await appel('GET', '/me', null, autre)).status, 401, 'autres appareils déconnectés');
  assert.equal((await appel('GET', '/me', null, r.d.token)).status, 200);

  // Mot de passe seul : aucune session, aucune donnée du compte
  r = await connexion();
  assert.equal(r.d.code, 'DOUBLE_AUTH'); assert.equal(r.d.token, undefined); assert.equal(r.d.user, undefined);
  const bon = codePour(secret, pasActuel());
  // Deux envois au même instant : un seul passe
  const deux = await Promise.all([connexion(bon), connexion(bon)]);
  assert.equal(deux.filter((x) => x.d.token).length, 1);
  assert.equal((await connexion(bon)).status, 401, 'déjà utilisé');

  // Code de secours : une seule fois, écrit sans tiret ni majuscules aussi
  assert.ok((await connexion(codes[0].toLowerCase().replace('-', ''))).d.token);
  assert.equal((await connexion(codes[0])).status, 401);
  assert.equal((await appel('GET', '/double-auth', null, jeton)).d.codesRestants, 9);

  // Désactiver demande le mot de passe ET un code
  assert.equal((await appel('POST', '/double-auth/desactiver', { password: mdp }, jeton)).status, 400);
  r = await appel('POST', '/double-auth/codes', { password: mdp, code: codes[1] }, jeton);
  assert.equal(r.d.codes.length, 10);
  assert.equal((await connexion(codes[2])).status, 401, 'les anciens codes ne marchent plus');

  // 5 essais ratés : bloqué, même avec un code juste
  for (let i = 0; i < 5; i++) await connexion('000000');
  r = await connexion(r.d.codes[0]);
  assert.equal(r.status, 429);
});
