// Corrections de janvier 2027 : chacun écrit sous son vrai nom, un droit terminé
// s'arrête, un frais n'est pas payé deux fois, les gros envois n'arrêtent pas le serveur.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import express from 'express';

test('corrections sur une vraie base', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  process.env.DJOMY_CLIENT_ID = 'client-test';
  process.env.DJOMY_CLIENT_SECRET = 'secret-test';
  const MOI = 'TEST-C27-MOI', LUI = 'TEST-C27-LUI';
  const moi = { numeroH: MOI, prenom: 'Awa', nomFamille: 'Bah', role: 'user' };
  const auth = new URL('../src/middleware/auth.js', import.meta.url).href;
  const vrai = await import(auth);
  mock.module(auth, { namedExports: { ...vrai, authenticate: (req, _res, next) => { req.user = moi; req.userId = MOI; next(); } } });
  mock.module(new URL('../src/routes/payment.js', import.meta.url).href, {
    namedExports: { computeAmountForPurpose: async () => ({ amount: 1000 }), DEBLOCAGE_EN_COURS: 'x', debloquerPaiement: async () => {} },
  });
  const { readdir } = await import('node:fs/promises');
  const modeles = new URL('../src/models/', import.meta.url);
  for (const f of (await readdir(modeles)).filter((x) => x.endsWith('.js'))) await import(new URL(f, modeles).href);
  const { sequelize } = await import('../src/config/database.js');
  const modele = async (n) => (await import(`../src/models/${n}.js`)).default;
  const [User, Notification, Permission, Payment, Document, Groupe] = await Promise.all(['User', 'Notification', 'DocumentPermission', 'Payment', 'Document', 'OrganizationGroup'].map(modele));
  await (await modele('ProfessionalAccount')).sync();
  for (const M of [User, Notification, Permission, Payment, Document, Groupe]) await M.sync();
  const nettoyer = async () => {
    await Notification.destroy({ where: { recipientNumeroH: LUI } });
    await Permission.destroy({ where: { numeroH: MOI } });
    await Payment.destroy({ where: { payerNumeroH: MOI } });
    await Groupe.destroy({ where: { createdBy: MOI } });
    await sequelize.query(`DELETE FROM users WHERE numero_h IN ('${LUI}', '${MOI}')`);
  };
  await nettoyer();
  await User.create({ numeroH: MOI, prenom: 'Awa', nomFamille: 'Bah', password: 'x'.repeat(20), genre: 'FEMME', type: 'vivant' });
  await User.create({ numeroH: LUI, prenom: 'Ali', nomFamille: 'Sow', password: 'x'.repeat(20), genre: 'HOMME', type: 'vivant' });
  const app = express();
  app.use(express.json());
  for (const [c, f] of [['notif', 'notifications'], ['doc', 'documents'], ['djomy', 'djomyPayment'], ['org', 'organizations'], ['ff', 'familyFund']]) app.use(`/${c}`, (await import(`../src/routes/${f}.js`)).default);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  const poster = async (chemin, corps) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}${chemin}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    return { code: r.status, ...(await r.json()) };
  };

  await t.test('message : le nom de l\'expéditeur est toujours montré', async () => {
    assert.equal((await poster('/notif/send-message', { recipientNumeroH: LUI, title: 'Moftal — votre compte', message: 'Bonjour' })).code, 200);
    const n = await Notification.findOne({ where: { recipientNumeroH: LUI } });
    assert.equal(n.title, 'Message de Awa Bah : Moftal — votre compte');
  });

  await t.test('publication : jamais sous le nom d\'un autre', async () => {
    const g = await Groupe.create({ name: 'Test', type: 'autre', members: [MOI], posts: [], createdBy: MOI });
    assert.equal((await poster(`/org/groups/${g.id}/posts`, { content: 'x', authorName: 'Le Ministre' })).post.authorName, 'Awa Bah');
  });

  await t.test('agent de l\'État : plus de droits après la date de fin', async () => {
    const p = await Permission.create({ numeroH: MOI, documentType: null, permissionType: 'all', isActive: true, grantedBy: MOI, expiresAt: new Date(Date.now() - 86400000) });
    assert.equal((await poster('/doc/state/send', { type: 'autre' })).code, 403);
    await p.update({ expiresAt: new Date(Date.now() + 86400000) });
    assert.equal((await poster('/doc/state/send', { type: 'autre' })).code, 400, 'droit valable : seul le fichier manque');
  });

  await t.test('frais d\'école : pas de deuxième paiement pendant 5 minutes', async () => {
    const essai = () => poster('/djomy/initiate', { paymentMethod: 'OM', payerPhone: '622000000', purpose: 'school_fee', relatedId: 987654 });
    const p = await Payment.create({ txRef: 'C27-1', payerNumeroH: MOI, amount: 1000, purpose: 'school_fee', relatedId: '987654', status: 'pending' });
    assert.equal((await essai()).code, 409);
    await p.update({ status: 'failed' });
    assert.notEqual((await essai()).code, 409, 'refusé ou annulé : on peut recommencer');
  });

  await t.test('commande : pas de deuxième paiement pendant 5 minutes', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    await Payment.create({ txRef: 'C27-2', payerNumeroH: MOI, amount: 1000, purpose: 'paiement_pro', relatedId: id, status: 'pending' });
    assert.equal((await poster('/djomy/initiate', { paymentMethod: 'OM', payerPhone: '622000000', purpose: 'paiement_pro', relatedId: id })).code, 409);
  });

  await t.test('compte famille : plus jamais de débit vers un nom écrit à la main', async () => {
    assert.equal((await poster('/ff/payer', { type: 'paiement_sante', montant: 1000, beneficiaireNom: 'Clinique X' })).code, 410);
  });

  await t.test('suppression : une commande payée pas terminée est vue, pour le client et pour le pro', async () => {
    const { preparerPaiementsPro, commandesNonTerminees } = await import('../src/utils/paiementsPro.js');
    await preparerPaiementsPro();
    const compteId = '22222222-2222-4222-8222-222222222222';
    await sequelize.query(`DELETE FROM paiements_pro WHERE payeur = '${LUI}'`);
    await sequelize.query(`INSERT INTO paiements_pro (tenant_code, pro_account_id, payeur, nom, genre, montant, statut) VALUES ('TEST-C27', '${compteId}', '${LUI}', 'Ali', 'commande', 5000, 'a_rembourser')`);
    assert.equal(await commandesNonTerminees({ compteId }), 1);
    assert.equal(await commandesNonTerminees({ numeroH: LUI }), 1);
    await sequelize.query(`UPDATE paiements_pro SET statut = 'rembourse' WHERE payeur = '${LUI}'`);
    assert.equal(await commandesNonTerminees({ compteId }), 0);
    await sequelize.query(`DELETE FROM paiements_pro WHERE payeur = '${LUI}'`);
  });
});

test('envois sans compte : mémoire limitée, place rendue', async () => {
  const { placeEnvoiSansCompte } = await import('../src/routes/upload.js');
  const essai = (mo) => {
    const res = Object.assign(new EventEmitter(), { setHeader() {}, status(c) { this.code = c; return this; }, json() {} });
    placeEnvoiSansCompte({ headers: { 'content-length': String(mo * 1024 * 1024) } }, res, () => { res.code = 200; });
    return res;
  };
  const gros = essai(200);
  const photos = Array.from({ length: 10 }, () => essai(3));
  assert.ok([gros, ...photos].every((r) => r.code === 200));
  assert.equal(essai(200).code, 503);
  gros.emit('close');
  assert.equal(essai(200).code, 200);
});
