// Listes de personnes (amis, demandes, liens de famille…) : au lieu d'une requête
// par personne affichée, toutes les lectures demandées au même instant partent en
// une seule. Une liste de 300 demandes = 1 requête, et non 300.
import User from '../models/User.js';

const lots = new Map();

async function envoyer(cle, attributes) {
  const lot = lots.get(cle);
  lots.delete(cle);
  try {
    const personnes = await User.findAll({
      where: { numeroH: [...lot.keys()] },
      attributes: attributes.includes('numeroH') ? attributes : ['numeroH', ...attributes],
    });
    const parNumero = new Map(personnes.map((p) => [p.numeroH, p]));
    for (const [numero, attentes] of lot) attentes.forEach((a) => a.oui(parNumero.get(numero) || null));
  } catch (e) {
    for (const attentes of lot.values()) attentes.forEach((a) => a.non(e));
  }
}

/**
 * La personne de ce NuméroH (ou null), limitée à ces attributs. Pour affichage
 * seulement : ne pas modifier l'objet reçu, il peut servir à une autre lecture.
 */
export function lirePersonne(numeroH, attributes) {
  if (!numeroH) return Promise.resolve(null);
  const cle = attributes.join();
  return new Promise((oui, non) => {
    if (!lots.has(cle)) { lots.set(cle, new Map()); setImmediate(envoyer, cle, attributes); }
    const lot = lots.get(cle);
    if (!lot.has(numeroH)) lot.set(numeroH, []);
    lot.get(numeroH).push({ oui, non });
  });
}
