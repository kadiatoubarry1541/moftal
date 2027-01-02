// Montants d'un défi : participants seulement. Demande de rendez-vous sans compte :
// numéro et date vérifiés, vraie demande enregistrée. Base PostgreSQL de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

test('défi privé et demande de rendez-vous vérifiée', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { default: jwt } = await import('jsonwebtoken');
  const { config } = await import('../config.js');
  const { sequelize } = await import('../src/config/database.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: Game } = await import('../src/models/Game.js');
  const { default: GamePlayer } = await import('../src/models/GamePlayer.js');
  const { default: defi } = await import('../src/routes/defiEducatif.js');
  const { default: GameTransaction } = await import('../src/models/GameTransaction.js');
  const { default: clinique } = await import('../src/routes/clinic-public.js');
  const { default: GameQuestion } = await import('../src/models/GameQuestion.js');
  const { default: GameAnswer } = await import('../src/models/GameAnswer.js');
  for (const M of [User, Game, GamePlayer, GameQuestion, GameAnswer, GameTransaction]) await M.sync();
  await sequelize.query(`CREATE TABLE IF NOT EXISTS management_tenants (
    tenant_code VARCHAR(80) PRIMARY KEY, type VARCHAR(40), name VARCHAR(200), owner_numero_h VARCHAR(255), is_active BOOLEAN DEFAULT true)`);
  const jury = 'TESTDEFI J 1'; const joueur = 'TESTDEFI P 2'; const curieux = 'TESTDEFI C 3';
  const code = 'TSTDEFI-CLI';
  let jeu;
  const nettoyer = async () => {
    if (jeu) { await GamePlayer.destroy({ where: { gameId: jeu.id } }); await jeu.destroy(); }
    await sequelize.query('DELETE FROM clinic_appointment_requests WHERE tenant_code = :code', { replacements: { code } }).catch(() => {});
    await sequelize.query('DELETE FROM management_tenants WHERE tenant_code = :code', { replacements: { code } });
    await User.destroy({ where: { numeroH: [jury, joueur, curieux] } });
  };
  await nettoyer();
  for (const numeroH of [jury, joueur, curieux]) await User.create({ numeroH, prenom: 'Test', nomFamille: 'Défi', password: 'x' });
  jeu = await Game.create({ juryNumeroH: jury, createdBy: jury });
  await GamePlayer.create({ gameId: jeu.id, numeroH: joueur, role: 'player2' });
  await sequelize.query("INSERT INTO management_tenants (tenant_code, type, name, owner_numero_h) VALUES (:code, 'clinic', 'Clinique test', :jury)", { replacements: { code, jury } });

  const app = express(); app.use(express.json());
  app.use('/api/defi-educatif', defi); app.use('/api/clinic-public', clinique);
  const serveur = app.listen(0);
  t.after(async () => { serveur.close(); await nettoyer(); await sequelize.close(); });
  const base = `http://127.0.0.1:${serveur.address().port}/api`;

  const voir = async (numeroH) => (await fetch(`${base}/defi-educatif/games/${jeu.id}/transactions`, {
    headers: { Authorization: `Bearer ${jwt.sign({ numeroH }, config.JWT_SECRET)}` } })).status;
  assert.equal(await voir(jury), 200);
  assert.equal(await voir(joueur), 200);
  assert.equal(await voir(curieux), 403);

  const demander = async (corps) => (await fetch(`${base}/clinic-public/${code}/quick-request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })).status;
  assert.equal(await demander({}), 400);
  assert.equal(await demander({ nom: 'Awa', telephone: 'abc@@@' }), 400);
  assert.equal(await demander({ nom: 'Awa', telephone: '622123456', date_souhaitee: '2026-02-31' }), 400);
  assert.equal(await demander({ nom: 'A'.repeat(5000), telephone: '622 12 34 56', date_souhaitee: '' }), 200);
  const [ligne] = await sequelize.query('SELECT nom, telephone FROM clinic_appointment_requests WHERE tenant_code = :code', { replacements: { code }, type: 'SELECT' });
  assert.equal(ligne.nom.length, 150);
  assert.equal(ligne.telephone, '622 12 34 56');
});
