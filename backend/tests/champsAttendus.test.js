// Les réponses contiennent les champs que les écrans affichent, et rien de privé.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';

test('« Paramètres » d\'une gestion : route créée une seule fois, hors de /info', () => {
  const dossier = new URL('../src/routes/', import.meta.url);
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('-management.js'))) {
    const s = fs.readFileSync(new URL(f, dossier), 'utf8');
    assert.ok(!/^\s+res\.json\([^\n]*\n\s*ajouterRouteParametres/m.test(s), f);
  }
});

test('Éducation et Zakat', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const N = 'TEST-CHAMPS';
  const auth = (q, _r, n) => { q.user = { numeroH: N, role: 'user', prenom: 'Ali', nomFamille: 'Bah' }; q.userId = N; n(); };
  const vrai = await import('../src/middleware/auth.js');
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    defaultExport: vrai.default, namedExports: { ...Object.fromEntries(Object.entries(vrai).filter(([k]) => k !== 'default')), authenticate: auth, requireAdmin: (_q, _r, n) => n() },
  });
  const { default: education } = await import('../src/routes/education.js');
  const { default: zakat } = await import('../src/routes/zakat.js');
  const [{ default: User }, { default: Formation }, { default: Inscription }, { default: Professor }, { default: Demande }] = await Promise.all(
    ['User', 'Formation', 'FormationRegistration', 'Professor', 'ProfessorRequest'].map((m) => import(`../src/models/${m}.js`)));
  const { sequelize } = await import('../src/config/database.js');
  for (const m of [User, Formation, Inscription, Professor, Demande]) await m.sync();
  await sequelize.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS handicap VARCHAR(10)');
  await User.findOrCreate({ where: { numeroH: N }, defaults: { prenom: 'Ali', nomFamille: 'Bah', genre: 'HOMME', generation: 'G96', type: 'vivant', password: 'x', dateNaissance: '1990-01-01' } });
  const formation = await Formation.create({ title: 'Lecture du Coran', category: 'Islam', createdBy: N });
  const prof = await Professor.create({ name: 'M. Sow', specialty: 'Coran', contactInfo: { phone: '622009988' }, createdBy: N, isActive: true });
  const app = express().use(express.json()).use('/education', education).use('/zakat', zakat);
  const srv = await new Promise((ok) => { const x = app.listen(0, () => ok(x)); });
  const appel = async (m, u, b) => (await fetch(`http://localhost:${srv.address().port}${u}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) })).json();
  t.after(async () => {
    await Inscription.destroy({ where: { numeroH: N } }); await Demande.destroy({ where: { numeroH: N } });
    await prof.destroy(); await formation.destroy();
    await sequelize.query("DELETE FROM zakat_poor_people WHERE prenom = 'TestChamps'").catch(() => {});
    await User.destroy({ where: { numeroH: N } });
    srv.close(); await sequelize.close();
  });

  assert.ok((await appel('GET', '/education/formations?category=religieux')).formations.some((f) => f.id === formation.id));
  assert.equal((await appel('POST', `/education/formations/${formation.id}/register`, { motivation: 'Apprendre' })).success, true);
  const [ins] = (await appel('GET', '/education/my-registrations')).registrations;
  assert.equal(ins.formationTitle, 'Lecture du Coran');
  assert.equal(ins.notes, 'Apprendre');
  assert.ok(!Number.isNaN(Date.parse(ins.registeredAt)));

  await Inscription.update({ status: 'completed', progress: 100 }, { where: { numeroH: N } });
  const [cert] = (await appel('GET', '/education/my-certificates')).certificates;
  assert.equal(cert.title, 'Lecture du Coran');
  assert.ok(!Number.isNaN(Date.parse(cert.receivedDate)));

  await Demande.create({ professorId: prof.id, numeroH: N, requestMessage: 'Bonjour', status: 'pending' });
  const demandes = await appel('GET', '/education/my-requests');
  assert.equal(demandes.requests[0].professorName, 'M. Sow');
  assert.ok(!JSON.stringify(demandes).includes('622009988'), 'contact du professeur caché');

  const ajout = await appel('POST', '/zakat/admin/ajouter-pauvre', { prenom: 'TestChamps', nomFamille: 'Sow', location: 'Labé', situation: 'Veuve', needs: ['riz', "l'eau"] });
  assert.equal(ajout.success, true, ajout.message);
  const personne = (await appel('GET', '/zakat/poor-people')).poorPeople.find((p) => p.prenom === 'TestChamps');
  assert.deepEqual(personne.needs, ['riz', "l'eau"]);
});
