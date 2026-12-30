// Secours : téléphone ET codes de secours perdus. À lancer sur le serveur seulement :
//   node scripts/desactiver-double-auth.mjs "<NuméroH de l'administrateur>"
// Le mot de passe reste demandé à la connexion.
import '../src/config/database.js';
import { desactiver, etatDoubleAuth } from '../src/services/doubleAuth.js';

const numeroH = process.argv[2]?.trim();
if (!numeroH) { console.error("Indiquez le NuméroH de l'administrateur."); process.exit(1); }
if (!(await etatDoubleAuth(numeroH)).active) { console.error("La double authentification n'est pas active pour ce compte."); process.exit(1); }
await desactiver(numeroH);
console.log('✅ Double authentification désactivée. Réactivez-la dès la prochaine connexion.');
process.exit(0);
