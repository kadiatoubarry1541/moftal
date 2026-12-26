// Ancienne base : « notifications.type » en liste fermée refusait les nouveaux types.
import test from 'node:test';
import assert from 'node:assert/strict';

test('toutes les notifications sont acceptées', { skip: !process.env.TEST_DB && 'TEST_DB non défini (pas de base de test)' }, async (t) => {
  const { sequelize } = await import('../src/config/database.js');
  const { default: Notification } = await import('../src/models/Notification.js');
  const { notificationsTypeLibre } = await import('../src/db/miseAJourBase.js');
  await Notification.sync();
  const N = 'TEST-NOTIF';
  t.after(async () => {
    await notificationsTypeLibre();
    await Notification.destroy({ where: { recipientNumeroH: N } });
    await sequelize.query('DROP TYPE IF EXISTS notif_type_ancien');
    await sequelize.close();
  });
  // Liste fermée comme en ligne : les types déjà présents, sans le nouveau
  const [presents] = await sequelize.query("SELECT DISTINCT type::text AS t FROM notifications WHERE type IS NOT NULL");
  const liste = [...new Set(['general', 'new_appointment', ...presents.map((p) => p.t)])].map((x) => sequelize.escape(x)).join(', ');
  await sequelize.query(`CREATE TYPE notif_type_ancien AS ENUM (${liste})`);
  await sequelize.query("ALTER TABLE notifications ALTER COLUMN type DROP DEFAULT, ALTER COLUMN type TYPE notif_type_ancien USING type::text::notif_type_ancien, ALTER COLUMN type SET DEFAULT 'general'");
  const creer = (type) => Notification.create({ recipientNumeroH: N, type, title: 't', message: 'm' });
  await creer('new_appointment');
  await assert.rejects(creer('type_tout_nouveau'));
  assert.equal(await notificationsTypeLibre(), true);
  await creer('type_tout_nouveau');
  assert.deepEqual((await Notification.findAll({ where: { recipientNumeroH: N } })).map((n) => n.type).sort(), ['new_appointment', 'type_tout_nouveau']);
  assert.equal(await notificationsTypeLibre(), false, 'repasser ne change rien');
});
