import { suiviRequete } from '../utils/suiviRequete.js';

/**
 * Donnée refusée par la base (champ obligatoire vide, doublon, valeur
 * invalide…) : c'est un refus (400), pas une panne du serveur (500).
 * Les routes renvoient souvent `res.status(500).json({ message: e.message })` ;
 * ce middleware corrige le code pour ces erreurs-là, afin que le téléphone
 * (mode hors ligne) range l'opération parmi les refusées au lieu de la
 * renvoyer sans fin en bloquant les suivantes.
 */
import { erreurSqlDe, estRefusDeDonnee } from '../utils/causeErreurSql.js';

const ERREURS_DE_DONNEES = [
  /violates not-null constraint/i,
  /violates unique constraint/i,
  /violates foreign key constraint/i,
  /violates check constraint/i,
  /invalid input syntax/i,
  /invalid input value for enum/i,
  /value too long for type/i,
  /out of range/i,
  /notNull Violation/i,
  /Validation error/i,
  /string violation/i,
];

const MESSAGES = [
  [/violates not-null constraint|notNull Violation/i, 'Un champ obligatoire est vide.'],
  [/violates unique constraint/i, 'Cet élément existe déjà.'],
  [/violates foreign key constraint/i, 'Élément lié introuvable (peut-être supprimé).'],
  [/invalid input syntax for type (uuid|integer|bigint)/i, 'Élément introuvable : identifiant invalide.'],
  [/invalid input syntax for type (date|timestamp|time)|date\/time field/i, 'Date ou heure invalide.'],
  [/invalid input syntax for type (numeric|double|real)/i, 'Un nombre est invalide.'],
  [/value too long for type/i, 'Un texte est trop long.'],
  [/out of range|numeric field overflow/i, 'Un nombre est trop grand.'],
  [/notNull Violation|has invalid "undefined" value/i, 'Un champ obligatoire est vide.'],
  [/string violation|cannot be an array or an object/i, 'Un champ a un format invalide.'],
  [/invalid input value for enum/i, 'Un choix de la liste est invalide.'],
];

// Message brut d'une panne (base de données, code) : jamais montré à l'utilisateur.
// Les messages écrits en français pour lui (« Solde insuffisant »…) restent tels quels.
const MESSAGE_TECHNIQUE = [
  /relation "|column "|table "|syntax error|does not exist|operator does not|duplicate key/i,
  /\bSequelize|\bSQL\b|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up/i,
  /Cannot (read|set) propert|is not (a function|defined|iterable)|undefined|\bnull\b|Unexpected token/i,
  /\b(the|is|of|not|cannot|failed|could|must|does|invalid|timeout|error)\b/i,
];
const ACCENTS = /[àâäçéèêëîïôöùûüÿœæ]/i;

export function estMessageTechnique(message) {
  if (typeof message !== 'string' || !message.trim()) return true;
  return MESSAGE_TECHNIQUE.some((r) => r.test(message)) && !ACCENTS.test(message);
}

// Journal des pannes (branché par server.js : les tests unitaires n'ont pas de base)
let journaliserPanne = null;
export function surPanneServeur(fn) { journaliserPanne = fn; }

export function erreursDonnees(req, res, next) {
  // « ?limit=abc » : une pagination illisible est ignorée (valeur par défaut)
  for (const cle of ['limit', 'offset', 'page']) {
    const v = req.query?.[cle];
    if (v !== undefined && !/^\d{1,9}$/.test(String(v))) delete req.query[cle];
  }
  const suivi = { refus: null };
  const json = res.json.bind(res);
  res.json = (corps) => {
    // La route a répondu « Erreur serveur » alors que la base a refusé la donnée reçue
    if (res.statusCode === 500 && suivi.refus && corps && typeof corps === 'object') {
      const refus = suivi.refus;
      suivi.refus = null;
      res.status(400);
      const clair = MESSAGES.find(([r]) => r.test(refus));
      console.warn('Donnée refusée — %s %s :', req.method, req.originalUrl, refus);
      return json({ ...corps, success: false, message: clair ? clair[1] : 'Une information envoyée est incorrecte.' });
    }
    if (res.statusCode === 500 && corps && typeof corps.message === 'string'
        && ERREURS_DE_DONNEES.some((r) => r.test(corps.message))) {
      res.status(400);
      const clair = MESSAGES.find(([r]) => r.test(corps.message));
      if (clair) {
        // Le texte de la base (noms de tables, de colonnes) reste dans le journal du serveur
        console.warn('Donnée refusée — %s %s :', req.method, req.originalUrl, corps.message);
        corps = { ...corps, message: clair[1] };
      }
    }
    // Même refus, mais la route l'a caché derrière « Erreur serveur lors de… » :
    // la vraie cause vient de la requête SQL refusée (utils/causeErreurSql.js)
    const sql = res.statusCode === 500 ? erreurSqlDe(res) : null;
    if (sql && estRefusDeDonnee(sql) && corps && typeof corps === 'object') {
      res.status(400);
      const { error: _e, details: _d, ...reste } = corps;
      corps = { ...reste, success: false, message: MESSAGES.find(([r]) => r.test(sql.message))?.[1] || 'Donnée invalide.' };
      console.warn('↩️ %s %s → 400 :', req.method, req.originalUrl, sql.message);
      // Contrainte refusée (hors doublon) ou paramètre absent : peut révéler un défaut du code → journal
      if ((/^23/.test(sql.code) || ['22IND', '22TAB'].includes(sql.code)) && sql.code !== '23505' && journaliserPanne) {
        journaliserPanne({
          origine: 'serveur', message: `400 ${sql.message}`, adresse: `${req.method} ${req.originalUrl}`,
          navigateur: req.headers?.['user-agent'] || null, numeroH: req.user?.numeroH || null,
        });
      }
    }
    // Toute panne (5xx) est enregistrée dans le journal des erreurs, avec son
    // message d'origine (avant qu'il soit remplacé pour l'utilisateur)
    if (res.statusCode >= 500 && journaliserPanne) {
      const brut = corps && typeof corps === 'object' ? (corps.error || corps.details || corps.message) : corps;
      journaliserPanne({
        origine: 'serveur',
        message: `${res.statusCode} ${typeof brut === 'string' ? brut : 'Erreur serveur'}${sql?.message && sql.message !== brut ? ` — ${sql.message}` : ''}`,
        adresse: `${req.method} ${req.originalUrl}`,
        navigateur: req.headers['user-agent'] || null,
        numeroH: req.user?.numeroH || null,
      });
    }
    // Panne du serveur : le détail va dans le journal, l'utilisateur lit « Erreur serveur »
    if (res.statusCode >= 500 && corps && typeof corps === 'object' && 'message' in corps
        && estMessageTechnique(corps.message)) {
      console.error('❌ %s %s → %s :', req.method, req.originalUrl, res.statusCode, corps.message);
      const { error: _e, details: _d, ...reste } = corps;
      corps = { ...reste, message: 'Erreur serveur' };
    }
    return json(corps);
  };
  suiviRequete.run(suivi, next);
}
