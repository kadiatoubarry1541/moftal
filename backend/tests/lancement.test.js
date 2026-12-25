// Prix des professionnels, essai gratuit compté depuis le lancement (janvier 2027)
// et testeurs jamais bloqués automatiquement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { finEssaiGratuit, estTesteur, DATE_LANCEMENT } from '../src/utils/lancement.js';

test('essai gratuit : 3 mois, jamais comptés avant le lancement', () => {
  assert.equal(finEssaiGratuit(new Date('2026-12-20T10:00:00Z')).toISOString().slice(0, 10), '2027-04-01');
  assert.equal(finEssaiGratuit(new Date('2027-02-10T10:00:00Z')).toISOString().slice(0, 10), '2027-05-10');
  assert.equal(estTesteur({ type: 'clinic', created_at: '2026-06-01' }), true);
  assert.equal(estTesteur({ type: 'clinic', created_at: '2027-01-02' }), false);
  assert.equal(estTesteur({ type: 'moftal_vendor', created_at: '2026-06-01' }), true);
});

test('prix par métier et compteur des testeurs', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { getPrixPro } = await import('../src/routes/payment.js');
  const prix = (type, formule) => ['mois', 'troisMois', 'an'].map((p) => getPrixPro(type, p, 'Guinée', formule));
  assert.deepEqual(prix('restaurant', 'visibility'), [10000, 30000, 100000]);
  assert.deepEqual(prix('clinic', 'visibility'), [20000, 60000, 200000]);
  assert.deepEqual(prix('ngo', 'visibility'), [1000, 3000, 10000]);
  // La Visibilité ne coûte jamais plus que la formule complète
  for (const t of ['clinic', 'school', 'madrasa', 'supplier', 'enterprise', 'ngo', 'artisan']) assert.ok(prix(t, 'visibility')[0] <= prix(t)[0], t);
  assert.deepEqual(prix('school'), [15000, 45000, 150000]);
  for (const autre of ['clinic', 'health_worker', 'enterprise', 'ngo', 'restaurant', 'supplier', 'lawyer']) assert.deepEqual(prix(autre), [20000, 60000, 200000]);

  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { default: Payment } = await import('../src/models/Payment.js');
  const { sequelize } = await import('../src/config/database.js');
  const { relancerCompteurTesteurs } = await import('../src/utils/lancement.js');
  const { getGestionInterneAccess } = await import('../src/middleware/gestionAccessGuard.js');
  const { runSubscriptionCheck } = await import('../src/services/subscriptionChecker.js');
  await ProfessionalAccount.sync({ alter: true }); await Notification.sync(); await Payment.sync();
  const N = 'TEST-LANCEMENT';
  const oublier = async () => {
    await sequelize.query("CREATE TABLE IF NOT EXISTS taches_quotidiennes (nom VARCHAR(50) NOT NULL, jour DATE NOT NULL, PRIMARY KEY (nom, jour))");
    await sequelize.query("DELETE FROM taches_quotidiennes WHERE nom IN ('compteur_lancement', 'abonnements')");
    await sequelize.query('DELETE FROM notifications WHERE recipient_numero_h = :N', { replacements: { N } });
    await ProfessionalAccount.destroy({ where: { ownerNumeroH: N } });
  };
  await oublier();
  t.after(async () => { await oublier(); await sequelize.close(); });
  const creer = async (name, creeLe, plus) => {
    const c = await ProfessionalAccount.create({ type: 'clinic', name, ownerNumeroH: N, status: 'approved', isActive: true, planType: 'full', isTrial: false, ...plus });
    await sequelize.query('UPDATE professional_accounts SET created_at = :d WHERE id = :id', { replacements: { d: creeLe, id: c.id } });
    return c;
  };
  const vieux = new Date('2025-01-01');
  const bloque = await creer('bloqué tout seul', '2025-01-01', { subscriptionStatus: 'blocked', subscriptionValidUntil: vieux });
  const suspendu = await creer('suspendu admin', '2025-01-01', { subscriptionStatus: 'blocked', subscriptionValidUntil: vieux });
  const paye = await creer('payé longtemps', '2025-01-01', { subscriptionStatus: 'active', subscriptionValidUntil: new Date('2028-01-01') });
  const vendeur = await creer('vendeur', '2025-01-01', { type: 'moftal_vendor', subscriptionStatus: 'never_paid' });
  await sequelize.query(
    `INSERT INTO notifications (id, recipient_numero_h, type, title, message, related_id, created_at, updated_at)
     VALUES (gen_random_uuid(), :N, 'subscription_blocked', 't', 'm', :id, NOW(), NOW())`, { replacements: { N, id: suspendu.id } });

  assert.ok(await relancerCompteurTesteurs() >= 3);
  const etat = async (c) => { await c.reload(); return [c.subscriptionStatus, c.subscriptionValidUntil?.toISOString().slice(0, 10) ?? null, c.isTrial]; };
  assert.deepEqual(await etat(bloque), ['active', '2027-04-01', true]);
  assert.deepEqual(await etat(suspendu), ['blocked', '2027-04-01', true]);
  assert.deepEqual(await etat(paye), ['active', '2028-01-01', false]);
  assert.deepEqual(await etat(vendeur), ['active', '2027-04-01', true]);
  assert.equal(await relancerCompteurTesteurs(), 0, 'une seule fois');

  // Impayé depuis longtemps : le testeur reste ouvert, un compte d'après le lancement est bloqué
  await bloque.update({ subscriptionStatus: 'overdue', subscriptionValidUntil: vieux });
  await suspendu.update({ subscriptionStatus: 'overdue', subscriptionValidUntil: vieux });
  await sequelize.query('UPDATE professional_accounts SET created_at = :d WHERE id = :id',
    { replacements: { d: new Date(DATE_LANCEMENT.getTime() + 86400000), id: suspendu.id } });
  await runSubscriptionCheck();
  assert.equal((await etat(bloque))[0], 'overdue');
  assert.equal((await etat(suspendu))[0], 'blocked');
  await paye.update({ isActive: false }); await suspendu.update({ isActive: false }); await vendeur.update({ isActive: false });
  assert.equal((await getGestionInterneAccess(N)).aAcces, true);
  await bloque.update({ subscriptionStatus: 'blocked' });
  assert.equal((await getGestionInterneAccess(N)).aAcces, false, "l'admin garde le droit de suspendre");
});
