// Listes publiques légères : le logo est une adresse, servi réduit et entier — base de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import sharp from 'sharp';

test('logos des listes publiques', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  process.env.JWT_SECRET ||= 'secret-de-test-uniquement';
  const { default: proRouter } = await import('../src/routes/professionals.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { sequelize } = await import('../src/config/database.js');
  await ProfessionalAccount.sync();
  const proprietaire = `TEST-LOGO-${Date.now()}`;
  const app = express();
  app.use('/api/professionals', proRouter);
  const serveur = app.listen(0);
  t.after(async () => {
    serveur.close();
    await sequelize.query('DELETE FROM professional_accounts WHERE owner_numero_h = :p', { replacements: { p: proprietaire } });
    await sequelize.close();
  });
  const url = (chemin) => `http://127.0.0.1:${serveur.address().port}${chemin}`;

  // Image « bruitée » : lourde, et plus large que haute
  const brut = Buffer.from(Array.from({ length: 900 * 600 * 3 }, () => Math.floor(Math.random() * 256)));
  const png = await sharp(brut, { raw: { width: 900, height: 600, channels: 3 } }).png().toBuffer();
  const svg = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><rect width="9" height="9"/></svg>';
  const creer = (name, photo, plus = {}) => ProfessionalAccount.create({
    type: 'clinic', name, ownerNumeroH: proprietaire, status: 'approved', isActive: true, subscriptionStatus: 'active', photo,
    justificatifDocument: 'data:secret', ...plus,
  });
  const gros = await creer('Logo Gros', `data:image/png;base64,${png.toString('base64')}`);
  await creer('Logo Svg', svg);
  await creer('Logo Lien', 'https://exemple.test/logo.png');
  await creer('Logo Vide', null);
  const attente = await creer('Logo Attente', svg, { status: 'pending' });

  for (const chemin of ['/api/professionals/approved?type=clinic', '/api/professionals/approved', '/api/professionals/search?q=Logo']) {
    const texte = await (await fetch(url(chemin))).text();
    assert.ok(!texte.includes('data:'), `${chemin} : aucune image entière`);
    assert.ok(!/logoEmpreinte|logoAdresse|justificatif/.test(texte));
    const parNom = Object.fromEntries(JSON.parse(texte).accounts.map((a) => [a.name, a]));
    assert.match(parNom['Logo Gros'].photo, new RegExp(`^/api/professionals/logo/${gros.id}\\?v=[0-9a-f]{12}$`));
    assert.equal(parNom['Logo Lien'].photo, 'https://exemple.test/logo.png');
    assert.equal(parNom['Logo Vide'].photo, null);
    assert.equal(parNom['Logo Attente'], undefined);
  }

  const { accounts } = await (await fetch(url('/api/professionals/search?q=Logo'))).json();
  const adresse = (nom) => accounts.find((a) => a.name === nom).photo;
  const r = await fetch(url(adresse('Logo Gros')));
  assert.equal(r.headers.get('content-type'), 'image/webp');
  assert.match(r.headers.get('cache-control'), /immutable/);
  const image = Buffer.from(await r.arrayBuffer());
  assert.ok(image.length < png.length / 4, 'nettement plus léger');
  const { width, height } = await sharp(image).metadata();
  assert.deepEqual([width, height], [480, 320], 'réduit, jamais coupé');

  const s = await fetch(url(adresse('Logo Svg')));
  assert.match(s.headers.get('content-type'), /svg/);
  assert.match(s.headers.get('content-security-policy'), /sandbox/);
  assert.match(await s.text(), /<rect/);

  // Nouveau logo : nouvelle adresse ; l'ancienne montre le nouveau, sans être gardée
  const ancienne = adresse('Logo Gros');
  await gros.update({ photo: svg });
  const apres = await (await fetch(url('/api/professionals/search?q=Logo Gros'))).json();
  assert.notEqual(apres.accounts[0].photo, ancienne);
  assert.doesNotMatch((await fetch(url(ancienne))).headers.get('cache-control'), /immutable/);

  assert.equal((await fetch(url(`/api/professionals/logo/${attente.id}`))).status, 404);
  assert.equal((await fetch(url('/api/professionals/logo/nimporte'))).status, 404);
});
