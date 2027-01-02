import { ficheIntrouvable } from '../utils/causeErreurSql.js';

/**
 * Gestions internes (/api/<secteur>-mgmt/…) : jamais de faux succès.
 *
 *  - un montant, un prix ou un salaire négatif est refusé ;
 *  - modifier une fiche qui n'existe pas (supprimée depuis un autre appareil)
 *    répondait « success: true » alors que rien n'était enregistré.
 */
const GESTION = /^\/api\/[a-z]+-mgmt\//;
const ARGENT = /^(montant|prix|salaire|loyer|tarif|cout|honoraires|budget|remise|caution|versement)/i;

export function gestionStricte(req, res, next) {
  if (!GESTION.test(req.originalUrl || '') || !['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  if (req.body && typeof req.body === 'object') {
    const negatif = Object.entries(req.body).find(([cle, v]) => ARGENT.test(cle)
      && (typeof v === 'number' || typeof v === 'string') && Number(v) < 0);
    if (negatif) {
      return res.status(400).json({ success: false, message: 'Un montant ne peut pas être négatif.' });
    }
  }
  if (req.method !== 'POST') {
    const json = res.json.bind(res);
    res.json = (corps) => {
      if (res.statusCode === 200 && corps?.success === true && ficheIntrouvable(res)) {
        res.status(404);
        return json({ success: false, message: 'Élément introuvable : il a peut-être été supprimé.' });
      }
      return json(corps);
    };
  }
  next();
}
