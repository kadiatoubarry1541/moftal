// Logos dans les listes publiques : la liste donne seulement l'adresse de l'image.
// Avant, chaque logo (jusqu'à 700 Ko) partait en entier dans la liste : 6 Mo à chaque
// ouverture. L'image est servie à part, réduite, et gardée par le téléphone ; son adresse
// contient l'empreinte du logo : un nouveau logo a une nouvelle adresse, donc apparaît aussitôt.
import { literal } from 'sequelize';

const TAILLE_MAX = 480; // assez pour la plus grande carte, écran fin compris

/** Colonne SQL : l'empreinte courte d'un logo enregistré en entier (sinon NULL). */
export const empreinteSql = (colonne) => `CASE WHEN ${colonne} LIKE 'data:%' THEN left(md5(${colonne}), 12) END`;
/** Colonne SQL : le logo quand c'est déjà une simple adresse (sinon NULL). */
export const adresseSql = (colonne) => `CASE WHEN ${colonne} NOT LIKE 'data:%' THEN ${colonne} END`;

/** Colonnes lues pour une liste publique : tout, sauf les images et documents lourds. */
export const COLONNES_LISTE = {
  exclude: ['photo', 'photoFacade', 'justificatifDocument'],
  include: [
    [literal(empreinteSql('"photo"')), 'logoEmpreinte'],
    [literal(adresseSql('"photo"')), 'logoAdresse'],
  ],
};

/** Compte lu avec COLONNES_LISTE → compte avec « photo » = adresse de son logo. */
export function avecAdresseLogo(compte) {
  const { logoEmpreinte, logoAdresse, ...reste } = compte;
  return {
    ...reste,
    photo: logoEmpreinte ? `/api/professionals/logo/${reste.id}?v=${logoEmpreinte}` : (logoAdresse || null),
  };
}

// L'outil de réduction est facultatif : s'il manque sur un serveur, le logo part tel quel.
let reducteur;
const chargerReducteur = () => (reducteur ??= import('sharp').then((m) => {
  m.default.cache(false);
  m.default.concurrency(1);
  return m.default;
}).catch((e) => { console.warn('⚠️ Réduction des logos indisponible :', e.message); return null; }));

/** Réduit une image (jamais agrandie, jamais coupée). Autre format ou souci : image d'origine. */
export async function reduireLogo({ mime, buffer }) {
  if (!/^image\/(png|jpe?g|webp)$/i.test(mime)) return { mime, buffer };
  const sharp = await chargerReducteur();
  if (!sharp) return { mime, buffer };
  try {
    const petit = await sharp(buffer, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize(TAILLE_MAX, TAILLE_MAX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    return petit.length < buffer.length ? { mime: 'image/webp', buffer: petit } : { mime, buffer };
  } catch {
    return { mime, buffer };
  }
}

// Derniers logos réduits, gardés en mémoire (≈ 20 Ko chacun)
const memoire = new Map();
export async function logoReduit(empreinte, lire) {
  if (memoire.has(empreinte)) return memoire.get(empreinte);
  const image = await reduireLogo(await lire());
  if (image.buffer.length < 200_000) {
    if (memoire.size >= 200) memoire.delete(memoire.keys().next().value);
    memoire.set(empreinte, image);
  }
  return image;
}
