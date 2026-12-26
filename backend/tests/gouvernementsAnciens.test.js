// Ancienne table des gouvernements (colonnes écrites autrement ou absentes) : remise
// en ordre au démarrage, sans perte, et la liste publique répond — base de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('gouvernements : ancienne table remise en ordre', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  process.env.JWT_SECRET ||= 'secret-de-test-uniquement';
  const { default: UserPrincipal } = await import('../src/models/User.js');
  const { default: routes } = await import('../src/routes/governments.js');
  const { sequelize } = await import('../src/config/database.js');
  const { creerTablesManquantesSecondaires } = await import('../src/db/miseAJourBase.js');
  await UserPrincipal.sync();
  const app = express(); app.use('/api/governments', routes);
  const serveur = app.listen(0);
  t.after(async () => {
    serveur.close();
    await sequelize.query('DROP TABLE IF EXISTS government_members, governments CASCADE');
    await creerTablesManquantesSecondaires().catch(() => {});
    await sequelize.query("DELETE FROM users WHERE numero_h = 'TEST-GOUV 1'");
    await sequelize.close(); await UserPrincipal.sequelize.close();
  });
  await sequelize.query(`INSERT INTO users (numero_h, prenom, nom_famille, password, genre, generation, type, is_active, created_at, updated_at)
    VALUES ('TEST-GOUV 1', 'Awa', 'Test', 'x', 'FEMME', 'G95', 'vivant', true, NOW(), NOW()) ON CONFLICT DO NOTHING`);
  await sequelize.query('DROP TABLE IF EXISTS government_members, governments CASCADE');
  await sequelize.query(`CREATE TABLE governments (id SERIAL PRIMARY KEY, name VARCHAR(200) NOT NULL, country VARCHAR(100) NOT NULL,
    "presidentNumeroH" VARCHAR(20) NOT NULL, start_date TIMESTAMPTZ, is_active BOOLEAN NOT NULL DEFAULT true, description TEXT,
    created_by VARCHAR(20) NOT NULL, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL)`);
  await sequelize.query(`CREATE TABLE government_members (id SERIAL PRIMARY KEY, government_id INTEGER NOT NULL, member_numero_h VARCHAR(20) NOT NULL,
    role VARCHAR(100) NOT NULL, rank INTEGER NOT NULL DEFAULT 99, "isActive" BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL)`);
  await sequelize.query(`INSERT INTO governments (name, country, "presidentNumeroH", created_by, created_at, updated_at) VALUES ('Ancien', 'Guinée', 'TEST-GOUV 1', 'x', NOW(), NOW())`);
  await sequelize.query(`INSERT INTO government_members (government_id, member_numero_h, role, created_at, updated_at) VALUES (1, 'TEST-GOUV 1', 'Ministre', NOW(), NOW())`);
  const lire = (chemin) => fetch(`http://127.0.0.1:${serveur.address().port}/api/governments${chemin}`);
  assert.equal((await lire('')).status, 500, 'l’ancienne table fait bien échouer la page');

  for (let i = 0; i < 2; i++) await creerTablesManquantesSecondaires();
  const r = await lire(''); const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.governments[0].name, 'Ancien');
  assert.equal(d.governments[0].president.prenom, 'Awa');
  const detail = await lire('/1');
  assert.equal(detail.status, 200, await detail.text());
});
