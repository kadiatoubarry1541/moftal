// Juste après un démarrage, plusieurs requêtes préparent la même table en même
// temps : aucune ne doit échouer.
import test from 'node:test';
import assert from 'node:assert/strict';

test('la même table préparée 30 fois en même temps', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { sequelize } = await import('../src/config/database.js');
  const { sequelize: autre } = await import('../src/config/database.js?autre-serveur');
  const table = `essai_preparation_${Date.now()}`;
  t.after(async () => { await sequelize.query(`DROP TABLE IF EXISTS ${table}`); await sequelize.close(); await autre.close(); });
  const preparer = async (s) => {
    await s.query(`CREATE TABLE IF NOT EXISTS ${table} (id SERIAL PRIMARY KEY, nom TEXT)`);
    await s.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS prix INTEGER`);
    await s.query(`CREATE INDEX IF NOT EXISTS ${table}_nom ON ${table} (nom)`);
  };
  // Deux serveurs en même temps (l'ancien et le nouveau pendant une mise en ligne)
  await Promise.all(Array.from({ length: 30 }, (_, i) => preparer(i % 2 ? sequelize : autre)));
  const [[{ n }]] = await sequelize.query(`SELECT COUNT(*)::int AS n FROM ${table}`);
  assert.equal(n, 0);
  // Une vraie erreur reste une erreur
  await assert.rejects(sequelize.query(`ALTER TABLE ${table} ADD COLUMN prix INTEGER`));
});

test('les réponses portent createdAt et created_at', async () => {
  const { sequelize } = await import('../src/config/database.js');
  const M = sequelize.define('essai_dates', {}, { timestamps: true, createdAt: 'created_at', updatedAt: 'updated_at' });
  const quand = new Date('2026-05-01T10:00:00Z');
  const o = M.build({ created_at: quand }, { raw: true }).toJSON();
  assert.equal(new Date(o.createdAt).getTime(), quand.getTime());
  assert.equal(o.updatedAt, undefined);
});
