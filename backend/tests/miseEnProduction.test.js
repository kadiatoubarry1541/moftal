// Mise en production : changements de base réversibles, mesure d'audience anonyme,
// téléchargement de ses données — base PostgreSQL de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';

const skip = !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)';
process.env.JWT_SECRET ||= 'secret-de-test-uniquement';

test('mise en production', { skip }, async (t) => {
  const { sequelize } = await import('../src/config/database.js');
  const { appliquerMigrations, annulerDerniereMigration, listerFichiers } = await import('../src/db/migrations.js');
  t.after(() => sequelize.close());
  const existe = async (table) => (await sequelize.query('SELECT to_regclass(:table) AS r', { replacements: { table }, type: 'SELECT' }))[0].r !== null;

  await t.test('les vrais changements : appliqués une fois, annulables, réapplicables', async () => {
    await appliquerMigrations();
    assert.deepEqual(await appliquerMigrations(), [], 'rien à refaire au 2e démarrage');
    const tous = await listerFichiers();
    for (const nom of [...tous].reverse()) assert.equal(await annulerDerniereMigration(), nom);
    assert.equal(await existe('audience_jours'), false);
    assert.equal(await annulerDerniereMigration(), null);
    assert.deepEqual(await appliquerMigrations(), tous);
    assert.equal(await existe('audience_jours'), true);
  });

  await t.test('un changement qui échoue ne laisse rien à moitié', async () => {
    const dossier = await mkdtemp(path.join(tmpdir(), 'migrations-'));
    const ecrire = (f, corps) => writeFile(path.join(dossier, f), corps);
    await ecrire('package.json', '{"type":"module"}');
    await ecrire('9001_casse.js', `export const appliquer = async (q) => { await q('CREATE TABLE essai_casse (id INT)'); await q('SELECT * FROM table_qui_manque'); };
export const annuler = () => {};`);
    await assert.rejects(appliquerMigrations({ dossier: pathToFileURL(`${dossier}/`) }));
    assert.equal(await existe('essai_casse'), false);
    const [n] = await sequelize.query("SELECT COUNT(*)::int AS c FROM migrations_base WHERE nom LIKE '9001%'", { type: 'SELECT' });
    assert.equal(n.c, 0);
    await rm(dossier, { recursive: true });
  });

  await t.test('audience : totaux seulement, jamais de code ni de personne', async () => {
    const { pageGenerale, compterVue, enregistrerAudience, lireAudience } = await import('../src/services/audience.js');
    assert.equal(pageGenerale('/'), '/');
    assert.equal(pageGenerale('/clinique/CLIN-GN-123?tel=622'), '/clinique/…');
    assert.equal(pageGenerale('/echange/primaire'), '/echange/primaire');
    assert.equal(pageGenerale('/famille/G96C1P2R3E2F1 4'), '/famille/…');
    assert.equal(pageGenerale('/<script>'), null);
    await sequelize.query('DELETE FROM audience_jours');
    compterVue('/', true); compterVue('/services', false); compterVue('/services', true);
    await enregistrerAudience();
    compterVue('/services', false);
    const r = await lireAudience(7); // enregistre aussi ce qui restait en mémoire
    assert.equal(r.parJour.length, 7);
    assert.deepEqual({ vues: r.parJour[6].vues, visiteurs: r.parJour[6].visiteurs }, { vues: 4, visiteurs: 2 });
    assert.deepEqual(r.pages, [{ page: '/services', vues: 3 }, { page: '/', vues: 1 }]);
    await sequelize.query('DELETE FROM audience_jours');
  });

  await t.test('mes données : les miennes, sans mot de passe, jamais celles des autres', async () => {
    const { default: router } = await import('../src/routes/auth.js');
    const { default: User } = await import('../src/models/User.js');
    await User.sync();
    const app = express(); app.use(express.json()); app.use('/api/auth', router);
    const serveur = app.listen(0);
    const base = `http://127.0.0.1:${serveur.address().port}/api/auth`;
    const tels = [1, 2].map((n) => `62${n}${String(Date.now()).slice(-6)}`);
    try {
      const comptes = [];
      for (const telephone of tels) {
        const r = await fetch(`${base}/register-quick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telephone, password: 'motdepasse1' }) });
        comptes.push(await r.json());
      }
      assert.equal((await fetch(`${base}/mes-donnees`)).status, 401);
      const r = await fetch(`${base}/mes-donnees`, { headers: { Authorization: `Bearer ${comptes[0].token}` } });
      assert.equal(r.status, 200);
      const texte = await r.text();
      const d = JSON.parse(texte);
      assert.equal(d.donnees.users.length, 1);
      assert.equal(d.donnees.users[0].tel1, tels[0]);
      assert.equal('password' in d.donnees.users[0], false);
      assert.ok(!texte.includes(tels[1]) && !texte.includes(comptes[1].user.numeroH));
      assert.ok(!/\$2[aby]\$/.test(texte), 'aucun mot de passe chiffré');
    } finally {
      serveur.close();
      await sequelize.query('DELETE FROM users WHERE tel1 IN (:tels)', { replacements: { tels } });
    }
  });
});
