// Express 4 ignore l'échec d'une route « async » : sans try/catch dans la route,
// la requête restait sans réponse et la page tournait sans fin. Appliqué une fois,
// ici, à toutes les routes : l'échec part au gestionnaire d'erreurs (réponse 500).
import Layer from 'express/lib/router/layer.js';

Layer.prototype.handle_request = function traiterRequete(req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return next();
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch((e) => next(e || new Error('Erreur serveur')));
  } catch (e) { next(e); }
};
