// Changements de la base :  npm run migrations            (état)
//                           npm run migrations appliquer
//                           npm run migrations annuler    (le dernier seulement)
// ⚠️ « annuler » peut effacer les données de ce changement : sauvegarde d'abord.
import { sequelize } from '../config/database.js';
import { appliquerMigrations, annulerDerniereMigration, etatMigrations } from '../src/db/migrations.js';

const action = process.argv[2] || 'etat';
try {
  if (action === 'appliquer') console.log('Appliqués :', (await appliquerMigrations()).join(', ') || 'rien à faire');
  else if (action === 'annuler') console.log('Annulé :', (await annulerDerniereMigration()) || 'rien à annuler');
  else if (action !== 'etat') throw new Error(`Action inconnue : ${action} (etat, appliquer, annuler)`);
  for (const m of await etatMigrations()) console.log(m.appliqueeLe ? '✅' : '⏳', m.nom);
} catch (e) {
  console.error('❌', e.message);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
