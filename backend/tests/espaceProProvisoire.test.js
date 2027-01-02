// Un pro approuvé dont le profil personnel n'est pas complété (NuméroH TMP-…)
// utilise 100 % de son espace : répondre à ses clients, suivre ses commandes, être
// prévenu sur son téléphone. Ses actions personnelles attendent toujours son profil.
import test from 'node:test';
import assert from 'node:assert/strict';

test('pro approuvé, profil incomplet', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { config } = await import('../config.js');
  const { default: jwt } = await import('jsonwebtoken');
  const { default: User } = await import('../src/models/User.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { sequelize } = await import('../src/config/database.js');
  const { authenticate } = await import('../src/middleware/auth.js');
  await User.sync(); await ProfessionalAccount.sync();
  const pro = 'TMP-TESTEPP1'; const simple = 'TMP-TESTEPP2';
  const nettoyer = async () => {
    await ProfessionalAccount.destroy({ where: { ownerNumeroH: pro }, force: true });
    await User.destroy({ where: { numeroH: [pro, simple] }, force: true });
  };
  await nettoyer();
  t.after(async () => { await nettoyer(); await sequelize.close(); });
  for (const numeroH of [pro, simple]) await User.create({ numeroH, prenom: 'T', nomFamille: 'T', type: 'vivant', password: 'x', genre: 'FEMME', isActive: true });
  await ProfessionalAccount.create({ type: 'beauty', name: 'TEST EPP', status: 'approved', isActive: true, subscriptionStatus: 'active', ownerNumeroH: pro });

  const essai = async (numeroH, method, originalUrl) => {
    let statut = 200;
    const res = { status(s) { statut = s; return this; }, json() { return this; } };
    const req = { method, originalUrl, headers: { authorization: `Bearer ${jwt.sign({ numeroH }, config.JWT_SECRET)}` } };
    await authenticate(req, res, () => {});
    return statut;
  };
  const travail = [
    ['POST', '/api/conversations-pro/messages'], ['POST', '/api/conversations-pro/messages/upload'],
    ['PATCH', '/api/exchange/orders/12'], ['POST', '/api/exchange/tertiaire/products'], ['DELETE', '/api/exchange/products/12'],
    ['POST', '/api/push/subscribe'], ['POST', '/api/publicites/soumettre'],
  ];
  for (const [m, url] of travail) {
    assert.equal(await essai(pro, m, url), 200, `pro approuvé : ${m} ${url}`);
    assert.equal(await essai(simple, m, url), 403, `sans établissement : ${m} ${url}`);
  }
  // Acheter, écrire à un ami : actions personnelles, profil demandé
  for (const url of ['/api/exchange/products/12/commander', '/api/conversations-pro/ouvrir', '/api/friends/request']) {
    assert.equal(await essai(pro, 'POST', url), 403, url);
  }
});
