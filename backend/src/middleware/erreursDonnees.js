import { suiviRequete } from '../utils/suiviRequete.js';

/**
 * Donnée refusée par la base (champ obligatoire vide, doublon, valeur
 * invalide…) : c'est un refus (400), pas une panne du serveur (500).
 * Les routes renvoient souvent `res.status(500).json({ message: e.message })` ;
 * ce middleware corrige le code pour ces erreurs-là, afin que le téléphone
 * (mode hors ligne) range l'opération parmi les refusées au lieu de la
 * renvoyer sans fin en bloquant les suivantes.
 */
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
];

const MESSAGES = [
  [/violates not-null constraint|notNull Violation/i, 'Un champ obligatoire est vide.'],
  [/violates unique constraint/i, 'Cet élément existe déjà.'],
  [/violates foreign key constraint/i, 'Élément lié introuvable (peut-être supprimé).'],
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
      if (clair) corps = { ...corps, message: clair[1], detail: corps.message };
    }
    // Toute panne (5xx) est enregistrée dans le journal des erreurs, avec son
    // message d'origine (avant qu'il soit remplacé pour l'utilisateur)
    if (res.statusCode >= 500 && journaliserPanne) {
      const brut = corps && typeof corps === 'object' ? (corps.error || corps.details || corps.message) : corps;
      journaliserPanne({
        origine: 'serveur',
        message: `${res.statusCode} ${typeof brut === 'string' ? brut : 'Erreur serveur'}`,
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
