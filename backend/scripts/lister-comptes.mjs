import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', 'config.env') });

const { Client } = pg;

// Le mot de passe vient de config.env (DB_PASSWORD) : jamais deviné, affiché ni écrit dans le code
const client = new Client({
  host:     process.env.DB_HOST || 'localhost',
  port:     process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'enfants_adam_eve',
  user:     process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
});
try {
  await client.connect();
  console.log('✅ Connecté');
} catch {
  console.error('❌ Impossible de se connecter à PostgreSQL : vérifiez DB_PASSWORD dans backend/config.env.');
  process.exit(1);
}

try {
  // Liste tous les comptes
  const result = await client.query(`
    SELECT
      numero_h,
      prenom,
      nom_famille,
      role,
      is_active,
      is_verified,
      type,
      created_at
    FROM users
    ORDER BY created_at DESC
  `);

  console.log('');
  console.log('═══════════════════════════════════════════════════');
  console.log(`  ${result.rows.length} compte(s) trouvé(s) dans la base`);
  console.log('═══════════════════════════════════════════════════');

  if (result.rows.length === 0) {
    console.log('  ⚠️  Aucun compte — la table est vide.');
    console.log('  Lance ensuite : node scripts/creer-admin.mjs');
  } else {
    result.rows.forEach((u, i) => {
      console.log(`\n  Compte ${i + 1}`);
      console.log(`    NumeroH    : ${u.numero_h}`);
      console.log(`    Nom        : ${u.prenom} ${u.nom_famille}`);
      console.log(`    Rôle       : ${u.role}`);
      console.log(`    Actif      : ${u.is_active ? 'Oui' : 'Non'}`);
      console.log(`    Vérifié    : ${u.is_verified ? 'Oui' : 'Non'}`);
      console.log(`    Type       : ${u.type}`);
    });
  }
  console.log('\n═══════════════════════════════════════════════════');

} catch (err) {
  if (err.message.includes('does not exist')) {
    console.error('❌ La table "users" n\'existe pas encore dans la base.');
    console.error('   Lance : npm run migrate  dans le dossier backend');
  } else {
    console.error('❌ Erreur :', err.message);
  }
} finally {
  await client.end();
}
