// Un compte doit toujours pouvoir être supprimé, même après avoir écrit un message.
import test from 'node:test';
import assert from 'node:assert/strict';

test('suppression d’un compte', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { default: User } = await import('../src/models/User.js');
  const { sequelize } = await import('../src/config/database.js');
  const { supprimerCompte, ROLE_SUPPRIME } = await import('../src/utils/supprimerCompte.js');
  await User.sync();
  await sequelize.query('CREATE TABLE IF NOT EXISTS test_messages_compte (id SERIAL PRIMARY KEY, auteur VARCHAR(255) NOT NULL REFERENCES users(numero_h))');
  const N = ['TEST-SUPPR-1', 'TEST-SUPPR-2'];
  const nettoyer = async () => {
    await sequelize.query('DELETE FROM test_messages_compte');
    await User.destroy({ where: { numeroH: N } });
  };
  await nettoyer();
  t.after(async () => { await nettoyer(); await sequelize.query('DROP TABLE test_messages_compte'); await sequelize.close(); });
  const creer = (numeroH, tel1) => User.create({ numeroH, password: 'x', prenom: 'Awa', nomFamille: 'Test', genre: 'FEMME', generation: 'G96', type: 'vivant', tel1, email: `${tel1}@ex.org` });

  const seul = await creer(N[0], '699000001');
  assert.deepEqual(await supprimerCompte(seul), { efface: true });
  assert.equal(await User.findOne({ where: { numeroH: N[0] } }), null);

  const bavard = await creer(N[1], '699000002');
  await sequelize.query('INSERT INTO test_messages_compte (auteur) VALUES (:n)', { replacements: { n: N[1] } });
  assert.deepEqual(await supprimerCompte(bavard), { efface: false });
  const reste = await User.findOne({ where: { numeroH: N[1] } });
  assert.equal(reste.prenom, 'Compte');
  assert.equal(reste.tel1, null);
  assert.equal(reste.email, null);
  assert.equal(reste.isActive, false);
  assert.equal(reste.role, ROLE_SUPPRIME);
  // Le numéro et l'e-mail sont de nouveau libres
  assert.ok(await creer(N[0], '699000002'));
});
