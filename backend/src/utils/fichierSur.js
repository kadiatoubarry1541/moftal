import multer from 'multer';

/**
 * Vérifie le CONTENU d'un fichier reçu, pas seulement le nom et le type annoncés
 * par l'appareil (qu'un pirate choisit librement). Avant, une page web piégée
 * appelée « video.mp4 » était acceptée, même sans compte, puis servie sur une
 * adresse Moftal.
 */
const EXTENSIONS_INTERDITES = /\.(x?html?|shtml|svgz?|xml|xsl|js|mjs|cjs|php\d?|phtml|jsp|aspx?|exe|dll|msi|bat|cmd|com|scr|ps1|vbs|sh|jar|apk|hta|swf)$/i;
const TYPES_CONNUS = /^(image\/(?!svg)[\w.+-]+|video\/[\w.+-]+|audio\/[\w.+-]+|application\/(pdf|msword|octet-stream|vnd\.openxmlformats-officedocument\.[\w.-]+|vnd\.ms-[\w.-]+))(;.*)?$/i;

const texte = (b, debut, fin) => b.toString('latin1', debut, fin);

function estImage(b) {
  if (b.length < 4) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;              // JPEG
  if (texte(b, 0, 4) === '\x89PNG' || texte(b, 0, 4) === 'GIF8' || texte(b, 0, 2) === 'BM') return true;
  if (texte(b, 0, 4) === 'RIFF' && texte(b, 8, 12) === 'WEBP') return true;
  if (texte(b, 0, 4) === 'II*\0' || texte(b, 0, 4) === 'MM\0*') return true;     // TIFF
  return texte(b, 4, 8) === 'ftyp';                                              // HEIC (iPhone), AVIF
}

/** Page web, dessin SVG, script ou programme : jamais une photo, une vidéo ou un document. */
function estActif(b) {
  if (texte(b, 0, 2) === 'MZ' || texte(b, 0, 4) === '\x7fELF' || texte(b, 0, 2) === '#!') return true;
  // Sans les zéros : même détection pour un texte écrit en UTF-16
  const debut = texte(b, 0, 1024).replace(/\0/g, '').replace(/^(\xef\xbb\xbf|\xff\xfe|\xfe\xff)/, '').trimStart();
  return debut.startsWith('<');
}

/** Message du refus, ou null si le fichier est acceptable. */
export function refusFichier(debut, { mimetype = '', originalname = '' } = {}) {
  if (EXTENSIONS_INTERDITES.test(originalname) || estActif(debut)) return 'Ce type de fichier est refusé.';
  if (/^image\//i.test(mimetype) && !estImage(debut)) return "Ce fichier n'est pas une vraie photo (jpg, png, gif, webp).";
  if (/^application\/pdf$/i.test(mimetype) && !texte(debut, 0, 1024).includes('%PDF')) return "Ce fichier n'est pas un vrai PDF.";
  return null;
}

/** Type gardé pour l'affichage : un type inattendu devient « à télécharger », jamais une page web. */
export const typeSur = (mimetype) => (TYPES_CONNUS.test(String(mimetype || '')) ? mimetype : 'application/octet-stream');

/** Stockage en mémoire de multer, avec vérification du contenu avant toute utilisation. */
export function memoireVerifiee() {
  const memoire = multer.memoryStorage();
  return {
    _handleFile(req, file, cb) {
      memoire._handleFile(req, file, (err, infos) => {
        if (err) return cb(err);
        const refus = refusFichier(infos.buffer, file);
        if (refus) return cb(Object.assign(new Error(refus), { status: 400 }));
        cb(null, { ...infos, mimetype: typeSur(file.mimetype) });
      });
    },
    _removeFile: (req, file, cb) => memoire._removeFile(req, file, cb),
  };
}
