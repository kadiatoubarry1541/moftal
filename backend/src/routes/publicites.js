import express from 'express';
import multer from 'multer';
import { memoireVerifiee } from '../utils/fichierSur.js';
import { authenticate, requireAdmin, MASTER_ADMIN_NUMEROS } from '../middleware/auth.js';
import { sequelize } from '../config/database.js';
import { PRIX_PUBLICITE_AFRIQUE, PRIX_PUBLICITE_HORS_AFRIQUE } from './payment.js';
import { uploadToImageKit } from '../services/imagekitStorage.js';
import { uploadToIDrive } from '../services/idriveStorage.js';

import { estLienMessagerie, REFUS_LIEN_MESSAGERIE } from '../utils/filtreContacts.js';

const router = express.Router();

// ─── Création de la table au démarrage ────────────────────────────────────────
async function ensurePublicitesTable() {
  try {
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS "publicites" (
        "id"            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        "numero_h"      VARCHAR(50)   NOT NULL,
        "nom"           VARCHAR(200)  DEFAULT '',
        "image_url"     VARCHAR(500)  NOT NULL,
        "lien"          VARCHAR(500),
        "titre"         VARCHAR(120),
        "description"   VARCHAR(300),
        "bouton_texte"  VARCHAR(40),
        "statut"        VARCHAR(20)   NOT NULL DEFAULT 'en_attente',
        "raison_refus"  TEXT,
        "approuve_par"  VARCHAR(50),
        "approuve_le"   TIMESTAMPTZ,
        "expire_le"     TIMESTAMPTZ,
        "is_active"     BOOLEAN       DEFAULT false,
        "payment_ref"   VARCHAR(100),
        "created_at"    TIMESTAMPTZ   DEFAULT NOW()
      );
    `);
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_pub_numero_h ON "publicites" ("numero_h");`).catch(() => {});
    await sequelize.query(`CREATE INDEX IF NOT EXISTS idx_pub_actives ON "publicites" ("is_active", "expire_le");`).catch(() => {});
    // Aucun champ n'est obligatoire pour proposer une publicité, image comprise.
    await sequelize.query(`ALTER TABLE "publicites" ALTER COLUMN "image_url" DROP NOT NULL;`).catch(() => {});
    // Ajoute les colonnes si la table existait déjà avant leur introduction
    await sequelize.query(`ALTER TABLE "publicites" ADD COLUMN IF NOT EXISTS "lien" VARCHAR(500);`).catch(() => {});
    await sequelize.query(`ALTER TABLE "publicites" ADD COLUMN IF NOT EXISTS "titre" VARCHAR(120);`).catch(() => {});
    await sequelize.query(`ALTER TABLE "publicites" ADD COLUMN IF NOT EXISTS "description" VARCHAR(300);`).catch(() => {});
    await sequelize.query(`ALTER TABLE "publicites" ADD COLUMN IF NOT EXISTS "bouton_texte" VARCHAR(40);`).catch(() => {});
    // Les annonces de l'admin principal restent en ligne tant qu'il ne les a
    // pas retirées : jamais d'expiration (expire_le vide). Celles encore en
    // ligne au moment de la mise à jour deviennent permanentes.
    await sequelize.query(`
      UPDATE "publicites" SET "expire_le" = NULL
      WHERE "numero_h" IN (:admins) AND "is_active" = true AND "statut" = 'approuve'
        AND "expire_le" IS NOT NULL AND "expire_le" >= NOW()
    `, { replacements: { admins: MASTER_ADMIN_NUMEROS } }).catch(() => {});
  } catch (err) {
    console.warn('⚠️ ensurePublicitesTable:', err.message);
  }
}

// ─── Publicités "maison" — les 5 services que Moftal propose ──────────────────
// (Moftal Info, Professeur IA, Moftal Pay, Moftal Pro, Moftal Échange).
// Permanentes : aucune date d'expiration, elles restent sur la page d'accueil
// tant que l'admin ne les a pas retirées. Insérées au démarrage (marquées via
// payment_ref). Une nouvelle version des cartes (BANNER_VERSION) les remet en
// ligne une fois ; ensuite, un retrait par l'admin est respecté.
// "v=" force les navigateurs/CDN à recharger l'image — à incrémenter à chaque
// fois qu'une carte maison est redessinée.
const BANNER_VERSION = 6;
const HOUSE_ADS = [
  { slug: 'info-moftal', image: `/banners/info-moftal.jpg?v=${BANNER_VERSION}`, lien: '/info' },
  { slug: 'professeur-ia', image: `/banners/professeur-ia.jpg?v=${BANNER_VERSION}`, lien: '/professeur-ia' },
  { slug: 'paiement-famille', image: `/banners/paiement-famille.jpg?v=${BANNER_VERSION}`, lien: '/famille?tab=heritage', ancienLien: '/moftal-pay' },
  { slug: 'visibilite-gestion', image: `/banners/visibilite-gestion.jpg?v=${BANNER_VERSION}`, lien: '/inscription-pro' },
  { slug: 'echange', image: `/banners/echange.jpg?v=${BANNER_VERSION}`, lien: '/echange' },
];
const FRONTEND_ORIGIN = 'https://moftal.com';

async function seedHouseAds() {
  try {
    const admin = MASTER_ADMIN_NUMEROS[0];
    for (const ad of HOUSE_ADS) {
      const ref = `house-ad:${ad.slug}`;
      const imageUrl = `${FRONTEND_ORIGIN}${ad.image}`;
      const [[existing]] = await sequelize.query(
        `SELECT id, image_url, lien FROM publicites WHERE payment_ref = :ref LIMIT 1`,
        { replacements: { ref } }
      );
      if (existing) {
        // Nouvelle version de la carte : on met l'image à jour et on la remet
        // en ligne, sans expiration (une seule fois par version).
        if (existing.image_url !== imageUrl) {
          await sequelize.query(`
            UPDATE publicites
            SET image_url = :imageUrl, statut = 'approuve', is_active = true, expire_le = NULL,
                titre = NULL, description = NULL, bouton_texte = NULL
            WHERE id = :id
          `, { replacements: { imageUrl, id: existing.id } });
        }
        // Lien remplacé (ex. Paiement Famille → page Héritage, là où est l'argent
        // de la famille) : on ne touche qu'à l'ancien lien d'origine, jamais à
        // un lien que l'admin a choisi lui-même.
        if (ad.ancienLien) {
          await sequelize.query(
            `UPDATE publicites SET lien = :lien WHERE id = :id AND (lien IS NULL OR lien = '' OR lien = :ancienLien)`,
            { replacements: { lien: ad.lien, ancienLien: ad.ancienLien, id: existing.id } }
          );
        }
        continue;
      }
      await sequelize.query(`
        INSERT INTO publicites (numero_h, nom, image_url, lien, statut, approuve_par, approuve_le, is_active, expire_le, payment_ref, created_at)
        VALUES (:numeroH, 'Moftal', :imageUrl, :lien, 'approuve', :numeroH, NOW(), true, NULL, :ref, NOW())
      `, { replacements: { numeroH: admin, imageUrl, lien: ad.lien, ref } });
    }
  } catch (err) {
    console.warn('⚠️ seedHouseAds:', err.message);
  }
}

ensurePublicitesTable().then(seedHouseAds);

// ─── Upload des images de publicité — en mémoire puis envoyées vers le cloud
// (jamais sur le disque du serveur, effacé à chaque redémarrage/redéploiement) ──
const upload = multer({
  storage: memoireVerifiee(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Seules les images sont autorisées.'), false);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/publicites/actives
// Liste les publicités de l'admin principal, actives et non expirées (celles
// de l'admin n'expirent jamais : expire_le vide) — pour
// le bandeau Famille. Réservé aux annonces de l'admin (voir /soumettre) :
// la page d'accueil n'affiche jamais les publicités des autres utilisateurs.
// Accessible sans connexion.
// ─────────────────────────────────────────────────────────────────────────────
router.get('/actives', async (req, res) => {
  try {
    const [publicites] = await sequelize.query(`
      SELECT id, image_url, lien, titre, description, bouton_texte
      FROM publicites
      WHERE is_active = true AND statut = 'approuve'
        AND (expire_le IS NULL OR expire_le >= NOW())
        AND numero_h IN (:admins)
      ORDER BY (COALESCE(payment_ref, '') LIKE 'house-ad:%') DESC, created_at DESC
      LIMIT 20
    `, { replacements: { admins: MASTER_ADMIN_NUMEROS } });
    res.json({ success: true, publicites });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/publicites/prix
// Retourne le prix de publication selon le pays de l'utilisateur
// ─────────────────────────────────────────────────────────────────────────────
router.get('/prix', authenticate, (req, res) => {
  const pays = req.user?.pays || '';
  const PAYS_AFRIQUE = ['gn','guinée','guinea','guinee','sn','senegal','ml','mali','ci','côte','ghana','nigeria','burkina','niger','togo','bénin','benin','cameroun','cameroon','congo'];
  const estAfrique = !pays || PAYS_AFRIQUE.some(p => pays.toLowerCase().includes(p));
  const prix = estAfrique ? PRIX_PUBLICITE_AFRIQUE : PRIX_PUBLICITE_HORS_AFRIQUE;

  res.json({ success: true, prix, zone: estAfrique ? 'afrique' : 'hors_afrique', dureeJours: 30 });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/publicites/soumettre
// Propose une publicité (image) — statut 'en_attente', doit être approuvée
// par un admin avant de pouvoir payer.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/soumettre', authenticate, upload.single('image'), async (req, res) => {
  try {
    const nom = `${req.user.prenom || ''} ${req.user.nomFamille || ''}`.trim();
    // Aucun champ n'est obligatoire, y compris l'image : sans fichier envoyé,
    // la publicité n'a simplement pas d'image.
    if (estLienMessagerie(req.body.lien)) return res.status(400).json({ success: false, message: REFUS_LIEN_MESSAGERIE });
    let imageUrl = null;
    if (req.file) {
      imageUrl = await uploadToImageKit(req.file.buffer, req.file.originalname, 'publicites');
      uploadToIDrive(req.file.buffer, req.file.originalname, req.file.mimetype, 'publicites').catch(() => {});
    }
    const lien = (req.body.lien || '').toString().trim().slice(0, 500) || null;
    const titre = (req.body.titre || '').toString().trim().slice(0, 120) || null;
    const description = (req.body.description || '').toString().trim().slice(0, 300) || null;
    const boutonTexte = (req.body.boutonTexte || '').toString().trim().slice(0, 40) || null;

    // L'admin principal n'a personne au-dessus de lui pour approuver sa propre
    // publicité, ni pour la payer — elle est directement approuvée ET activée,
    // sans expiration : elle reste en ligne tant qu'il ne l'a pas retirée.
    // Seul l'admin principal apparaît sur la page d'accueil (voir /actives) ;
    // les autres utilisateurs restent soumis à l'approbation + paiement habituels.
    const autoApprouve = !!req.user.isMasterAdmin;

    const [[pub]] = autoApprouve
      ? await sequelize.query(`
          INSERT INTO publicites (numero_h, nom, image_url, lien, titre, description, bouton_texte, statut, approuve_par, approuve_le, is_active, expire_le, created_at)
          VALUES (:numeroH, :nom, :imageUrl, :lien, :titre, :description, :boutonTexte, 'approuve', :numeroH, NOW(), true, NULL, NOW())
          RETURNING id
        `, { replacements: { numeroH: req.user.numeroH, nom: nom.slice(0, 200), imageUrl, lien, titre, description, boutonTexte } })
      : await sequelize.query(`
          INSERT INTO publicites (numero_h, nom, image_url, lien, titre, description, bouton_texte, statut, is_active, created_at)
          VALUES (:numeroH, :nom, :imageUrl, :lien, :titre, :description, :boutonTexte, 'en_attente', false, NOW())
          RETURNING id
        `, { replacements: { numeroH: req.user.numeroH, nom: nom.slice(0, 200), imageUrl, lien, titre, description, boutonTexte } });

    res.json({
      success: true,
      publiciteId: pub.id,
      message: autoApprouve
        ? 'Publicité publiée. Elle reste en ligne jusqu\'à ce que vous la retiriez.'
        : 'Publicité envoyée ! Un administrateur va l\'examiner avant que vous puissiez payer pour la publier.',
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/publicites/mes-publicites
// L'utilisateur voit ses propres soumissions et leur statut
// ─────────────────────────────────────────────────────────────────────────────
router.get('/mes-publicites', authenticate, async (req, res) => {
  try {
    const [publicites] = await sequelize.query(`
      SELECT id, numero_h, image_url, lien, titre, description, bouton_texte, statut, raison_refus, expire_le, is_active,
        (is_active = true AND (expire_le IS NULL OR expire_le >= NOW())) AS en_ligne,
        created_at
      FROM publicites
      WHERE numero_h IN (:numeros)
      ORDER BY created_at DESC
    `, { replacements: {
      // L'admin principal voit toutes les annonces de la page d'accueil (les
      // siennes et les annonces maison), pour pouvoir les régler.
      numeros: req.user.isMasterAdmin ? [...new Set([req.user.numeroH, ...MASTER_ADMIN_NUMEROS])] : [req.user.numeroH],
    } });

    res.json({ success: true, publicites });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/publicites/:id/activer-admin
// L'admin principal publie immédiatement l'une de ses propres publicités,
// sans jamais passer par Djomy — couvre aussi les anciennes annonces restées
// "approuvée" mais non actives avant la mise en place de l'auto-publication.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/:id/activer-admin', authenticate, async (req, res) => {
  try {
    if (!req.user.isMasterAdmin) {
      return res.status(403).json({ success: false, message: 'Réservé à l\'admin principal.' });
    }
    const [[pub]] = await sequelize.query(
      `SELECT numero_h FROM publicites WHERE id = :id`,
      { replacements: { id: req.params.id } }
    );
    if (!pub) return res.status(404).json({ success: false, message: 'Publicité introuvable.' });
    if (pub.numero_h !== req.user.numeroH) {
      return res.status(403).json({ success: false, message: 'Cette publicité ne vous appartient pas.' });
    }
    // Sans expiration : en ligne jusqu'à ce que l'admin la retire.
    await sequelize.query(`
      UPDATE publicites
      SET statut = 'approuve', approuve_par = :admin, approuve_le = NOW(), is_active = true, expire_le = NULL
      WHERE id = :id
    `, { replacements: { admin: req.user.numeroH, id: req.params.id } });
    res.json({ success: true, message: 'Publicité publiée. Elle reste en ligne jusqu\'à ce que vous la retiriez.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/publicites/:id/lien
// Change la page ouverte quand on appuie sur la publicité (même déjà publiée).
// Le propriétaire de l'annonce ou l'admin principal. Lien vide = page devinée
// d'après le texte de l'annonce (voir destinationsPublicite.ts côté site).
// ─────────────────────────────────────────────────────────────────────────────
router.patch('/:id/lien', authenticate, async (req, res) => {
  try {
    const [[pub]] = await sequelize.query(
      `SELECT numero_h FROM publicites WHERE id = :id`,
      { replacements: { id: req.params.id } }
    );
    if (!pub) return res.status(404).json({ success: false, message: 'Publicité introuvable.' });
    if (pub.numero_h !== req.user.numeroH && !req.user.isMasterAdmin) {
      return res.status(403).json({ success: false, message: 'Vous ne pouvez modifier que vos propres publicités.' });
    }
    if (estLienMessagerie(req.body?.lien)) return res.status(400).json({ success: false, message: REFUS_LIEN_MESSAGERIE });
    const lien = (req.body?.lien || '').toString().trim().slice(0, 500) || null;
    await sequelize.query(
      `UPDATE publicites SET lien = :lien WHERE id = :id`,
      { replacements: { lien, id: req.params.id } }
    );
    res.json({ success: true, lien, message: 'Lien de la publicité enregistré.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/publicites/:id/textes
// Modifier le titre, la description, le texte du bouton et la page d'une
// annonce DÉJÀ publiée — autorisation unique, demandée par la propriétaire,
// pour les seules annonces existant avant le 21/11/2026. Les annonces publiées
// ensuite reçoivent leurs textes à la publication et ne passent pas par ici.
// ─────────────────────────────────────────────────────────────────────────────
export const ANNONCES_MODIFIABLES_AVANT = '2026-11-21T00:00:00Z';

router.patch('/:id/textes', authenticate, async (req, res) => {
  try {
    const [[pub]] = await sequelize.query(
      `SELECT numero_h, created_at FROM publicites WHERE id = :id`,
      { replacements: { id: req.params.id } }
    );
    if (!pub) return res.status(404).json({ success: false, message: 'Publicité introuvable.' });
    if (pub.numero_h !== req.user.numeroH && !req.user.isMasterAdmin) {
      return res.status(403).json({ success: false, message: 'Vous ne pouvez modifier que vos propres publicités.' });
    }
    if (new Date(pub.created_at) >= new Date(ANNONCES_MODIFIABLES_AVANT)) {
      return res.status(403).json({ success: false, message: 'Seules les annonces publiées avant le 21 novembre 2026 peuvent être modifiées.' });
    }
    const champ = (v, max) => (v ?? '').toString().trim().slice(0, max) || null;
    const b = req.body || {};
    const valeurs = {
      titre: champ(b.titre, 120),
      description: champ(b.description, 300),
      boutonTexte: champ(b.boutonTexte, 40),
      lien: champ(b.lien, 500),
    };
    await sequelize.query(
      `UPDATE publicites SET titre = :titre, description = :description, bouton_texte = :boutonTexte, lien = :lien WHERE id = :id`,
      { replacements: { ...valeurs, id: req.params.id } }
    );
    res.json({ success: true, publicite: { titre: valeurs.titre, description: valeurs.description, bouton_texte: valeurs.boutonTexte, lien: valeurs.lien }, message: 'Annonce enregistrée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/publicites/:id
// L'utilisateur retire sa propre publicité
// ─────────────────────────────────────────────────────────────────────────────
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const [[pub]] = await sequelize.query(
      `SELECT numero_h FROM publicites WHERE id = :id`,
      { replacements: { id: req.params.id } }
    );
    if (!pub) return res.status(404).json({ success: false, message: 'Publicité introuvable.' });
    if (pub.numero_h !== req.user.numeroH && !(req.user.isMasterAdmin && MASTER_ADMIN_NUMEROS.includes(pub.numero_h))) {
      return res.status(403).json({ success: false, message: 'Vous ne pouvez retirer que vos propres publicités.' });
    }
    await sequelize.query(`UPDATE publicites SET is_active = false WHERE id = :id`, { replacements: { id: req.params.id } });
    res.json({ success: true, message: 'Publicité retirée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN — GET /api/publicites/admin/en-attente
// ─────────────────────────────────────────────────────────────────────────────
router.get('/admin/en-attente', authenticate, requireAdmin, async (req, res) => {
  try {
    const [publicites] = await sequelize.query(`
      SELECT * FROM publicites WHERE statut = 'en_attente' ORDER BY created_at ASC
    `);
    res.json({ success: true, publicites });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN — GET /api/publicites/admin/toutes
// ─────────────────────────────────────────────────────────────────────────────
router.get('/admin/toutes', authenticate, requireAdmin, async (req, res) => {
  try {
    const [publicites] = await sequelize.query(`
      SELECT *, (is_active = true AND (expire_le IS NULL OR expire_le >= NOW())) AS en_ligne
      FROM publicites
      ORDER BY created_at DESC
      LIMIT 200
    `);
    res.json({ success: true, publicites });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN — POST /api/publicites/admin/:id/approuver
// Approuve la publicité — l'utilisateur peut ensuite payer pour la publier.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/admin/:id/approuver', authenticate, requireAdmin, async (req, res) => {
  try {
    await sequelize.query(`
      UPDATE publicites
      SET statut = 'approuve', approuve_par = :admin, approuve_le = NOW()
      WHERE id = :id
    `, { replacements: { admin: req.user.numeroH, id: req.params.id } });
    res.json({ success: true, message: 'Publicité approuvée. L\'utilisateur peut maintenant payer pour la publier.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN — POST /api/publicites/admin/:id/refuser
// ─────────────────────────────────────────────────────────────────────────────
router.post('/admin/:id/refuser', authenticate, requireAdmin, async (req, res) => {
  try {
    const { raison } = req.body;
    await sequelize.query(`
      UPDATE publicites SET statut = 'refuse', raison_refus = :raison WHERE id = :id
    `, { replacements: { raison: raison || '', id: req.params.id } });
    res.json({ success: true, message: 'Publicité refusée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
