// Listes de personnes lues en une seule requête, dates lisibles par les écrans,
// et jamais de contact d'un professionnel sur les pages publiques.
import test from 'node:test';
import assert from 'node:assert/strict';

test('listes, dates et contacts publics', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { sequelize } = await import('../src/config/database.js');
  await import('../src/utils/datesJson.js');
  await import('../src/utils/erreursAsync.js');
  const { default: User } = await import('../src/models/User.js');
  const { lirePersonne } = await import('../src/utils/lirePersonne.js');
  const { default: express } = await import('express');
  const { default: commerce } = await import('../src/routes/commerce-public.js');
  const { default: clinique } = await import('../src/routes/clinic-public.js');
  await User.sync();
  await sequelize.query(`CREATE TABLE IF NOT EXISTS management_tenants (
    tenant_code VARCHAR(80) PRIMARY KEY, type VARCHAR(40), name VARCHAR(200), is_active BOOLEAN DEFAULT true)`);
  for (const c of ['owner_numero_h', 'logo_url', 'address', 'phone', 'email', 'description', 'city', 'horaires', 'phone_urgence']) {
    await sequelize.query(`ALTER TABLE management_tenants ADD COLUMN IF NOT EXISTS ${c} TEXT`);
  }
  const { ensureTenantExtraColumns } = await import('../src/routes/clinic-management.js');
  await ensureTenantExtraColumns();
  const nettoyer = () => sequelize.query(`DELETE FROM users WHERE numero_h LIKE 'G96TESTLISTE%'; DELETE FROM management_tenants WHERE tenant_code LIKE 'TESTLISTE%'`);
  await nettoyer();

  const app = express();
  app.use('/commerce', commerce); app.use('/clinique', clinique);
  app.get('/casse', async () => { throw new Error('panne'); });
  app.use((err, _req, res, _next) => res.status(500).json({ message: err.message }));
  const serveur = app.listen(0);
  const base = `http://127.0.0.1:${serveur.address().port}`;
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });

  await sequelize.query(`INSERT INTO users (numero_h, password, role, prenom, nom_famille, genre, generation, type, is_active, created_at, updated_at)
    SELECT 'G96TESTLISTE' || g, 'x', 'user', 'P' || g, 'Test', 'HOMME', 'G96', 'vivant', true, now(), now() FROM generate_series(1, 30) g`);

  await t.test('30 personnes demandées ensemble = 1 requête', async () => {
    let requetes = 0;
    const compter = () => { requetes += 1; };
    User.addHook('beforeFind', 'compteur', compter);
    const gens = await Promise.all(Array.from({ length: 31 }, (_, i) => lirePersonne(`G96TESTLISTE${i + 1}`, ['prenom'])));
    User.removeHook('beforeFind', 'compteur');
    assert.equal(requetes, 1);
    assert.equal(gens[0].prenom, 'P1');
    assert.equal(gens[29].prenom, 'P30');
    assert.equal(gens[30], null);
  });

  await t.test('une fiche envoyée porte createdAt', async () => {
    const u = await User.findOne({ where: { numeroH: 'G96TESTLISTE1' } });
    const recu = JSON.parse(JSON.stringify(u));
    assert.ok(!Number.isNaN(new Date(recu.createdAt).getTime()));
    assert.equal(recu.createdAt, recu.created_at);
  });

  await t.test('boutique : aucun contact ; clinique : téléphone seulement (urgence)', async () => {
    await sequelize.query(`INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h, phone, email, is_active)
      VALUES ('TESTLISTE-B', 'commerce', 'B', 'G96TESTLISTE1', '622000000', 'b@ex.org', true), ('TESTLISTE-C', 'clinic', 'C', 'G96TESTLISTE1', '622000000', 'c@ex.org', true)`);
    const { store } = await (await fetch(`${base}/commerce/TESTLISTE-B`)).json();
    assert.equal(store.name, 'B');
    assert.ok(!('phone' in store) && !('email' in store));
    const { clinic } = await (await fetch(`${base}/clinique/TESTLISTE-C`)).json();
    assert.equal(clinic.phone, '622000000');
    assert.ok(!('email' in clinic));
  });

  await t.test('une route async qui échoue répond toujours', async () => {
    const r = await fetch(`${base}/casse`, { signal: AbortSignal.timeout(3000) });
    assert.equal(r.status, 500);
  });
});
