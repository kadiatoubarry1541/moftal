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
  await sequelize.query('ALTER TABLE professors ADD COLUMN IF NOT EXISTS city VARCHAR(120), ADD COLUMN IF NOT EXISTS decision VARCHAR(20), ADD COLUMN IF NOT EXISTS decision_reason TEXT, ADD COLUMN IF NOT EXISTS subscription_valid_until TIMESTAMPTZ');
  await User.findOrCreate({ where: { numeroH: N }, defaults: { prenom: 'Ali', nomFamille: 'Bah', genre: 'HOMME', generation: 'G96', type: 'vivant', password: 'x', dateNaissance: '1990-01-01' } });
  const formation = await Formation.create({ title: 'Lecture du Coran', category: 'Islam', createdBy: N });
  const prof = await Professor.create({ name: 'M. Sow', specialty: 'Coran', contactInfo: { phone: '622009988' }, createdBy: N, isActive: true });
  const app = express().use(express.json()).use('/education', education).use('/zakat', zakat);
  const srv = await new Promise((ok) => { const x = app.listen(0, () => ok(x)); });
  const appel = async (m, u, b) => (await fetch(`http://localhost:${srv.address().port}${u}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) })).json();
  t.after(async () => {
    await Inscription.destroy({ where: { numeroH: N } }); await Demande.destroy({ where: { numeroH: N } });
    await Professor.destroy({ where: { createdBy: N } }); await formation.destroy();
    await sequelize.query('DELETE FROM zakat_operations WHERE de_numero_h = :N', { replacements: { N } });
    await sequelize.query('DELETE FROM notifications WHERE recipient_numero_h = :N', { replacements: { N } }).catch(() => {});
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

  // Personne aidée : téléphone caché aux membres, fiche modifiable par l'admin
  const fiche = { prenom: 'TestChamps', nomFamille: 'Sow', location: 'Pita', situation: 'Veuve', needs: 'riz, loyer', phone: '622001122', urgency: 'high' };
  assert.equal((await appel('PUT', `/zakat/admin/pauvre/${ajout.id}`, fiche)).success, true);
  const vue = await appel('GET', '/zakat/poor-people');
  assert.ok(!JSON.stringify(vue).includes('622001122'));
  assert.deepEqual(vue.poorPeople.find((p) => p.id === ajout.id).needs, ['riz', 'loyer']);
  assert.equal((await appel('POST', '/zakat/admin/ajouter-pauvre', { ...fiche, numeroH: 'INCONNU' })).success, false);

  // Le donateur reçoit le contact (si la personne est d'accord), donne lui-même, puis le note
  const contact = async () => (await appel('GET', `/zakat/pauvre/${ajout.id}/contact`)).contact;
  assert.equal(await contact(), null, 'pas d’accord : pas de contact');
  assert.equal((await appel('PUT', `/zakat/admin/pauvre/${ajout.id}`, { ...fiche, phone: '', contactPartage: true })).success, false);
  assert.equal((await appel('PUT', `/zakat/admin/pauvre/${ajout.id}`, { ...fiche, contactPartage: true })).success, true);
  assert.equal((await contact()).phone, '622001122');
  assert.equal((await appel('POST', `/zakat/don-direct/${ajout.id}`, { montant: -5 })).success, false);
  assert.equal((await appel('POST', `/zakat/don-direct/${ajout.id}`, { montant: 5000 })).success, true);
  const apres = (await appel('GET', '/zakat/admin/pauvres')).personnes.find((p) => p.id === ajout.id);
  assert.deepEqual([apres.totalRecu, apres.solde], [5000, 0], 'noté, mais aucun argent ne passe par Moftal');
  const { computeAmountForPurpose } = await import('../src/routes/payment.js');
  assert.ok((await computeAmountForPurpose('zakat_don_pauvre', `${ajout.id}:5000`, { numeroH: N, pays: 'Guinée' })).error, 'plus de paiement par Moftal');
  assert.equal((await appel('GET', '/zakat/mes-dons')).success, true);

  // Professeur indépendant : inscription → refus → correction → validation → demande acceptée
  const inscrire = (b) => appel('POST', '/education/register-professor', b);
  assert.equal((await inscrire({ specialty: '' })).success, false);
  assert.equal((await inscrire({ specialty: 'Maths', bio: 'Appelez le 622 33 44 55' })).success, false, 'numéro refusé');
  assert.equal((await inscrire({ specialty: 'Maths', city: 'Labé', hourlyRate: '50000', qualifications: 'Licence, Master' })).success, true);
  assert.equal((await inscrire({ specialty: 'Maths' })).success, false, 'une seule inscription');
  const visible = async () => (await appel('GET', '/education/professors')).professors.some((p) => p.numeroH === N && p.isAvailable);
  assert.equal(await visible(), false, 'invisible avant validation');
  const moi = (await appel('GET', '/education/admin/professors')).professors.find((p) => p.numeroH === N);
  assert.deepEqual([moi.statut, moi.city, moi.qualifications.length], ['pending', 'Labé', 2]);
  await appel('PUT', `/education/admin/professors/${moi.id}`, { decision: 'rejected', reason: 'Diplôme manquant' });
  assert.equal((await appel('GET', '/education/my-professor-profile')).professor.decisionReason, 'Diplôme manquant');
  assert.equal((await inscrire({ specialty: 'Maths et physique' })).success, true, 'peut corriger et renvoyer');
  assert.equal((await appel('PUT', `/education/admin/professors/${moi.id}`, { decision: 'approved' })).success, true);
  assert.equal(await visible(), true);
  const d = await Demande.create({ professorId: moi.id, numeroH: N, requestMessage: 'Cours de maths', status: 'pending' });
  assert.equal((await appel('GET', '/education/professor-requests')).requests[0].studentName, 'Ali Bah');
  assert.equal((await appel('PUT', `/education/professor-requests/${d.id}`, { status: 'approved' })).success, true);
  assert.equal((await appel('PUT', `/education/professor-requests/${d.id}`, { status: 'rejected' })).success, false, 'une seule réponse');
  // Abonnement : 3 mois gratuits, puis 10 000 par mois ; non payé = visible, mais demandes fermées
  const abo = async () => (await appel('GET', '/education/my-professor-profile')).professor.abonnement;
  assert.deepEqual([(await abo()).aJour, (await abo()).prix.mois], [true, 10000]);
  assert.ok(new Date((await abo()).finLe) >= new Date('2027-04-01'));
  await Professor.update({ subscriptionValidUntil: new Date(Date.now() - 86400000) }, { where: { id: moi.id } });
  const d2 = await Demande.create({ professorId: moi.id, numeroH: N, requestMessage: 'Secret', status: 'pending' });
  const fermees = await appel('GET', '/education/professor-requests');
  assert.deepEqual([fermees.requests.length, fermees.verrouillees], [0, 1]);
  assert.equal((await appel('PUT', `/education/professor-requests/${d2.id}`, { status: 'approved' })).success, false);
  assert.equal(await visible(), true, 'toujours visible');
  const { handlePostPayment } = await import('../src/routes/payment.js');
  const payeur = { numeroH: N, pays: 'Guinée' };
  assert.equal((await computeAmountForPurpose('professeur_mois', moi.id, payeur)).amount, 10000);
  assert.ok((await computeAmountForPurpose('professeur_mois', prof.id, payeur)).error, 'seulement sa propre fiche');
  await handlePostPayment({ purpose: 'professeur_mois', relatedId: moi.id, amount: 10000, payerNumeroH: N, txRef: 'T2' });
  assert.equal((await abo()).aJour, true);
  assert.equal((await appel('GET', '/education/professor-requests')).requests.some((x) => x.id === d2.id), true);
  assert.equal((await appel('PUT', '/education/my-professor-profile', { isAvailable: false })).success, true);
  assert.equal(await visible(), false, 'en pause');
});
