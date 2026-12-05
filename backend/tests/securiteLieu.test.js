// Vérifier un lieu (page Sécurité) : jamais de faux niveau de sécurité, mais
// l'adresse du point et les agents de sécurité les plus proches — base de test.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('vérifier un lieu : adresse et agents de sécurité les plus proches', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const membre = { numeroH: 'TEST-LIEU-MEMBRE', prenom: 'Awa', nomFamille: 'Test', pays: 'Guinée' };
  mock.module(new URL('../src/middleware/auth.js', import.meta.url).href, {
    namedExports: {
      authenticateToken: (req, _res, next) => { req.user = membre; req.userId = membre.numeroH; next(); },
      requireAdmin: (_req, _res, next) => next(),
      requireMuslimOrAdmin: (_req, _res, next) => next(),
    },
  });
  // Faux service de carte : renvoie toujours le quartier Kipé
  const faux = express();
  faux.get('/reverse', (_req, res) => res.json({ address: { suburb: 'Kipé', city: 'Conakry', country: 'Guinée' } }));
  const carte = faux.listen(0);
  process.env.NOMINATIM_URL = `http://127.0.0.1:${carte.address().port}`;

  const { default: router } = await import('../src/routes/additional.js');
  const { SecurityAgent, LocationCheck } = await import('../src/models/index.js');
  const { sequelize } = await import('../src/config/database.js');
  const { default: ProfessionalAccount } = await import('../src/models/ProfessionalAccount.js');
  await SecurityAgent.sync();
  await LocationCheck.sync();
  await ProfessionalAccount.sync();

  const app = express(); app.use(express.json()); app.use('/api', router);
  const serveur = app.listen(0);
  t.after(async () => {
    serveur.close();
    carte.close();
    process.env.NOMINATIM_URL = 'off';
    await sequelize.query("DELETE FROM security_agents WHERE name LIKE 'TEST LIEU %'").catch(() => {});
    await sequelize.query("DELETE FROM professional_accounts WHERE owner_numero_h = 'TEST-LIEU-SOCIETE'").catch(() => {});
    await sequelize.query("DELETE FROM location_checks WHERE \"user\" = 'TEST-LIEU-MEMBRE'").catch(() => {});
    await sequelize.close();
  });

  const agent = (nom, lat, lng, extra = {}) => SecurityAgent.create({
    name: `TEST LIEU ${nom}`, agency: 'Agence test', city: 'Conakry', country: 'Guinée', phone: '620000111',
    coordinates: lat == null ? null : { lat, lng }, isActive: true, createdBy: 'TEST-LIEU-ADMIN', ...extra,
  });
  await agent('Proche', 9.6712, -13.6061);       // ~100 m
  await agent('Moyen', 9.7, -13.6061);           // ~3 km
  await agent('Loin', 10.5, -13.6061);           // ~90 km : hors rayon
  await agent('Sans position', null, null);
  await agent('Inactif', 9.6705, -13.6061, { isActive: false });
  // Société de sécurité inscrite sur Moftal, ~1,5 km : numéro visible (urgence), point privé
  await ProfessionalAccount.create({
    type: 'security_agency', name: 'TEST LIEU Société', status: 'approved', isActive: true, subscriptionStatus: 'active',
    ownerNumeroH: 'TEST-LIEU-SOCIETE', phone: '620000222', city: 'Conakry', latitude: 9.6838, longitude: -13.6061,
  });

  const r = await fetch(`http://127.0.0.1:${serveur.address().port}/api/security/location-checks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ destination: 'Position', coordinates: { lat: 9.6703, lng: -13.6061 } }),
  });
  const d = await r.json();
  assert.equal(r.status, 201, JSON.stringify(d));
  assert.equal(d.safetyLevel, 'inconnu', 'jamais de niveau inventé');
  assert.equal(d.quartier, 'Kipé');
  assert.match(d.lieu, /Kipé/);
  const noms = d.agentsProches.map((a) => a.name);
  assert.deepEqual(noms, ['TEST LIEU Proche', 'TEST LIEU Société', 'TEST LIEU Moyen'], 'du plus proche au plus loin, rayon 50 km, actifs avec position');
  const societe = d.agentsProches[1];
  assert.equal(societe.approchee, true);
  assert.equal(societe.distanceKm, 2, 'palier « moins de 2 km »');
  assert.equal(societe.phone, '620000222', 'urgence : numéro visible');
  assert.equal(JSON.stringify(d).includes('9.6838'), false, 'point exact de la société jamais envoyé');
  assert.ok(d.agentsProches[0].distanceKm < 1);
});
