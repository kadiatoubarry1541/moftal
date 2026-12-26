// Protections communes aux DEUX connexions à la base du projet
// (backend/config/database.js et backend/src/config/database.js) : elles
// n'étaient posées que sur une, et la moitié des écrans en était privée.
import { Model } from 'sequelize';
import { noterResultat, noterValidation } from '../utils/suiviRequete.js';
import { transactionEnCours } from '../utils/transactionCommune.js';

// Selon les modèles, la date s'appelle « createdAt » ou « created_at » : les
// écrans qui attendaient l'autre nom affichaient « Invalid Date ». Les réponses
// envoyées au site portent maintenant les deux noms.
const enJson = Model.prototype.toJSON;
Model.prototype.toJSON = function toJSON() {
  const o = enJson.call(this);
  for (const [a, b] of [['createdAt', 'created_at'], ['updatedAt', 'updated_at']]) {
    if (o[a] === undefined && o[b] !== undefined) o[a] = o[b];
    else if (o[b] === undefined && o[a] !== undefined) o[b] = o[a];
  }
  return o;
};

// Un champ facultatif laissé vide dans un formulaire arrive « undefined » :
// Sequelize refuse alors toute la requête (« Named replacement … has no entry »)
// et l'enregistrement échoue. On l'enregistre simplement comme vide (NULL).
// Sequelize ne reconnaît pas une valeur « :nom » collée à un opérateur
// (stock-:qty, total+:m, 5*:x…) : la requête part avec « :qty » brut et
// PostgreSQL la refuse (« syntax error at or near ":" »). Des ventes, crédits,
// stocks et achats échouaient ainsi. On ajoute l'espace manquant (les
// conversions « ::type » ne sont pas touchées).
const OPERATEUR_COLLE = /([-+*/%|<])(:[A-Za-z_])/g;
// Beaucoup de tables se préparent à la première visite (CREATE / ALTER … IF NOT
// EXISTS). Juste après un démarrage, plusieurs requêtes arrivent ensemble et
// lancent la même préparation : PostgreSQL en refusait une (« existe déjà »,
// interblocage) et la personne voyait « Erreur serveur ». Ces préparations
// passent donc une par une, et on réessaie ce qui a échoué pour cette raison.
const PREPARATION = /^\s*(?:--[^\n]*\n\s*)*(CREATE\s+(TABLE|(UNIQUE\s+)?INDEX)\s+IF\s+NOT\s+EXISTS|ALTER\s+TABLE)/i;
const INTERBLOCAGE = '40P01';
const DEJA_CREE = new Set(['42P07', '42710', '42701']);
const codeErreur = (e) => e?.parent?.code || e?.original?.code;
const enDouble = (e) => DEJA_CREE.has(codeErreur(e))
  || (codeErreur(e) === '23505' && /^pg_/.test(e?.parent?.constraint || ''));
let filePreparations = Promise.resolve();

async function reessayer(queryOriginale, sql, options, preparation) {
  for (let essai = 1; ; essai++) {
    try { return await queryOriginale(sql, options); }
    catch (e) {
      // Interblocage : PostgreSQL a tout annulé, la requête peut repartir telle quelle
      const passager = codeErreur(e) === INTERBLOCAGE || (preparation && enDouble(e));
      if (!passager || essai >= 4) throw e;
      await new Promise((r) => setTimeout(r, 40 * essai + Math.random() * 60));
    }
  }
}

function executer(queryOriginale, sql, options) {
  const texte = typeof sql === 'string' ? sql : sql?.query;
  // Dans une transaction, c'est à celle-ci de tout reprendre : on ne touche à rien
  if (options?.transaction) return queryOriginale(sql, options);
  if (!PREPARATION.test(texte || '')) return reessayer(queryOriginale, sql, options, false);
  const tour = filePreparations.then(() => reessayer(queryOriginale, sql, options, true));
  filePreparations = tour.catch(() => {});
  return tour;
}

// NaN (identifiant ou nombre illisible) : écrit tel quel il devenait un nom de colonne
const vide = (v) => v === undefined || Number.isNaN(v);

export function renforcerRequetes(sequelize) {
  const queryOriginale = sequelize.query.bind(sequelize);
  sequelize.addHook('validationFailed', (_objet, _options, erreur) => noterValidation(erreur));
  sequelize.query = (sql, options) => {
    // Opération « tout ou rien » en cours : la requête en fait partie
    const commune = transactionEnCours();
    if (commune && !options?.transaction) options = { ...options, transaction: commune };
    if (typeof sql === 'string' && options?.replacements && !Array.isArray(options.replacements)) {
      sql = sql.replace(OPERATEUR_COLLE, '$1 $2');
    }
    const rep = options?.replacements;
    if (rep && typeof rep === 'object' && !Array.isArray(rep) && Object.values(rep).some(vide)) {
      const propres = {};
      for (const [cle, valeur] of Object.entries(rep)) propres[cle] = vide(valeur) ? null : valeur;
      options = { ...options, replacements: propres };
    }
    return executer(queryOriginale, sql, options).then(
      // (l'annulation d'une transaction n'efface pas le refus qui l'a causée)
      (resultat) => { if (!/^\s*ROLLBACK/i.test(typeof sql === 'string' ? sql : '')) noterResultat(null); return resultat; },
      (erreur) => { noterResultat(erreur); throw erreur; },
    );
  };
}
