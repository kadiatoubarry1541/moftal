// Info Moftal : la personne qui a créé une information choisit librement où
// l'envoyer — groupe de sa famille, de son quartier, de son activité, ou une ou
// plusieurs personnes (famille, voisins, amis). L'information arrive dans la
// messagerie Moftal de chacun, avec sa photo, sa vidéo ou son message vocal.
import express from 'express';
import { Op } from 'sequelize';
import { authenticate } from '../middleware/auth.js';
import User from '../models/User.js';
import Friend from '../models/Friend.js';
import ResidenceMessage from '../models/ResidenceMessage.js';
import ActivityGroup from '../models/ActivityGroup.js';
import ActivityMessage from '../models/ActivityMessage.js';
import { enregistrerMedias } from './infoCards.js';
import { ecrireAuGroupeFamille, groupesDeMessages } from './familyTree.js';
import { ensureFriendMessagesTable } from './friends.js';
import { ensureCoupleMessagesTable } from './couple.js';
import { ensureParentChildMessagesTable } from './parentChild.js';
import { conversationAvec, ecrireDans } from '../services/conversations.js';
import { notifierNouveauMessage } from '../services/notificationMessages.js';
import { liensDe, lienAvec, findMyQuartierGroups } from '../utils/liens.js';
import { relationsAvec, photoVisible } from '../utils/relationsFamille.js';
import { estCompteAdmin } from '../utils/compteAdmin.js';

const router = express.Router();
router.use(authenticate);

const MAX_PERSONNES = 100;
const FICHIER_RE = /^\/api\/fichiers\/[0-9a-f-]{36}$/i;
const CHAMPS = ['numeroH', 'prenom', 'nomFamille', 'photo', 'genre', 'role', 'type', 'isActive', 'treeVisibility', 'activite1'];

// Type de carte → catégorie des groupes (couleur et icône du message ; un événement
// du quartier garde son bouton « Je participe »)
const CATEGORIES = {
  mariage: 'mariage', fiancailles: 'mariage', bapteme: 'bapteme', naissance: 'naissance',
  deces: 'deces', commemoration: 'deces', condoleances: 'deces',
  anniversaire: 'fete', fete: 'fete', reunion_physique: 'reunion', reunion_ligne: 'reunion', conference: 'reunion',
  webinaire: 'reunion', priere: 'rencontre', aide: 'solidarite', appel_communaute: 'solidarite',
  emploi: 'opportunite', communique: 'annonce',
};

const mesActivites = (moi) => [moi.activite1, moi.activite2, moi.activite3].filter(Boolean);
/** Les groupes de mes activités dont je suis membre. */
async function groupesActivite(moi) {
  if (!mesActivites(moi).length) return [];
  const groupes = await ActivityGroup.findAll({ where: { activity: { [Op.in]: mesActivites(moi) }, isActive: true } });
  return groupes.filter((g) => (g.members || []).includes(moi.numeroH));
}

/** Tout ce à quoi je peux envoyer : mes groupes et mes proches, avec leur lien. */
router.get('/destinations', async (req, res) => {
  try {
    const moi = req.user;
    const [familles, quartiers, activites, liens, amities] = await Promise.all([
      groupesDeMessages(moi), findMyQuartierGroups(moi), groupesActivite(moi), liensDe(moi),
      Friend.findAll({ where: { status: 'accepted', [Op.or]: [{ userNumeroH: moi.numeroH }, { friendNumeroH: moi.numeroH }] } }),
    ]);
    const amis = new Map(amities.map((f) => [f.userNumeroH === moi.numeroH ? f.friendNumeroH : f.userNumeroH, f]));
    const numeros = [...new Set([...liens.famille, ...liens.voisin, ...amis.keys()])];
    const personnes = numeros.length
      ? (await User.findAll({ where: { numeroH: { [Op.in]: numeros } }, attributes: CHAMPS }))
        .filter((u) => u.type !== 'defunt' && u.isActive !== false && !estCompteAdmin(u))
      : [];
    const relations = await relationsAvec(moi.numeroH, personnes.filter((p) => liens.famille.has(p.numeroH)));
    res.json({
      success: true,
      familles: familles.filter((g) => g.ouvert).map(({ conjoint, titre }) => ({ conjoint, titre })),
      quartiers: quartiers.map((g) => ({ id: g.id, titre: g.title || g.location })),
      activites: activites.map((g) => ({ id: g.id, titre: g.activity })),
      personnes: personnes.map((p) => ({
        numeroH: p.numeroH, prenom: p.prenom, nomFamille: p.nomFamille, photo: photoVisible(p),
        lien: lienAvec(liens, p.numeroH, amis.get(p.numeroH)), relation: relations.get(p.numeroH) || null,
      })),
    });
  } catch (error) {
    console.error('partages/destinations:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** Les messages à envoyer : la photo avec le texte, puis la vidéo et le vocal. */
function messagesDeLaCarte(carte, texte, category) {
  const medias = Object.entries(carte).filter(([, v]) => typeof v === 'string' && FICHIER_RE.test(v));
  const photos = medias.filter(([cle]) => /^photo/i.test(cle)).map(([, v]) => v);
  const videos = medias.filter(([cle]) => /video/i.test(cle)).map(([, v]) => v);
  const vocaux = medias.filter(([cle]) => /^audio/i.test(cle)).map(([, v]) => v);
  return [
    photos.length ? { messageType: 'image', content: texte, mediaUrl: photos[0], category } : { messageType: 'text', content: texte, category },
    ...photos.slice(1).map((mediaUrl) => ({ messageType: 'image', content: '📷 Photo', mediaUrl, category })),
    ...videos.map((mediaUrl) => ({ messageType: 'video', content: '🎬 Vidéo', mediaUrl, category })),
    ...vocaux.map((mediaUrl) => ({ messageType: 'audio', content: '🎤 Message vocal', mediaUrl, category })),
  ];
}

const liste = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x))];

/**
 * POST /api/partages/info
 * { type, card, texte, destinations: { familles: ['' | NuméroH du conjoint], quartiers, activites, personnes } }
 * Répond le nombre d'envois réussis et le nom de ceux qui ont échoué.
 */
router.post('/info', async (req, res) => {
  try {
    const moi = req.user;
    const { type, card, destinations } = req.body || {};
    const texte = String(req.body?.texte || '').trim().slice(0, 5000);
    if (!type || !texte || !card || typeof card !== 'object' || Array.isArray(card)) {
      return res.status(400).json({ success: false, message: 'Information incomplète.' });
    }
    const familles = [...new Set((Array.isArray(destinations?.familles) ? destinations.familles : []).filter((x) => typeof x === 'string'))];
    const quartiers = liste(destinations?.quartiers);
    const activites = liste(destinations?.activites);
    const personnes = liste(destinations?.personnes);
    if (!familles.length && !quartiers.length && !activites.length && !personnes.length) {
      return res.status(400).json({ success: false, message: 'Choisissez à qui envoyer cette information.' });
    }
    if (personnes.length > MAX_PERSONNES) {
      return res.status(400).json({ success: false, message: `Au plus ${MAX_PERSONNES} personnes à la fois. Pour tout le monde, choisissez un groupe.` });
    }

    const messages = messagesDeLaCarte(await enregistrerMedias(card, moi.numeroH), texte, CATEGORIES[type] || 'information');
    let envoyes = 0;
    const echecs = [];
    const essayer = async (nom, envoi) => {
      try { await envoi(); envoyes += 1; } catch (e) { console.error('partage info:', e.message); echecs.push(nom); }
    };

    for (const conjoint of familles) {
      await essayer('Famille', async () => { for (const m of messages) await ecrireAuGroupeFamille(moi, m, conjoint || null); });
    }
    if (quartiers.length) {
      const miens = new Map((await findMyQuartierGroups(moi)).map((g) => [g.id, g]));
      for (const id of quartiers) {
        const g = miens.get(id);
        await essayer(g?.title || 'Quartier', async () => {
          if (!g) throw new Error('pas mon quartier');
          for (const m of messages) {
            const message = await ResidenceMessage.create({ ...m, groupId: g.id, numeroH: moi.numeroH });
            notifierNouveauMessage({ destinataires: g.members || [], expediteur: moi, convKey: `residence:${g.id}`, message, groupe: g.title || 'Quartier' });
          }
        });
      }
    }
    if (activites.length) {
      const miens = new Map((await groupesActivite(moi)).map((g) => [g.id, g]));
      for (const id of activites) {
        const g = miens.get(id);
        await essayer(g?.activity || 'Activité', async () => {
          if (!g) throw new Error('pas mon activité');
          for (const m of messages) {
            const message = await ActivityMessage.create({ ...m, groupId: g.id, numeroH: moi.numeroH });
            notifierNouveauMessage({ destinataires: g.members || [], expediteur: moi, convKey: `activity:${g.id}`, message, groupe: g.name || g.activity });
          }
        });
      }
    }
    if (personnes.length) {
      await Promise.all([ensureFriendMessagesTable(), ensureCoupleMessagesTable(), ensureParentChildMessagesTable()]);
      const liens = await liensDe(moi);
      const comptes = new Map((await User.findAll({ where: { numeroH: { [Op.in]: personnes } }, attributes: CHAMPS })).map((u) => [u.numeroH, u]));
      for (const numeroH of personnes) {
        const cible = comptes.get(numeroH);
        await essayer(cible ? `${cible.prenom || ''} ${cible.nomFamille || ''}`.trim() : numeroH, async () => {
          const conv = cible && !estCompteAdmin(cible) ? await conversationAvec(moi, cible, liens) : null;
          if (!conv) throw new Error('aucun lien avec cette personne');
          for (const m of messages) await ecrireDans(conv, moi, numeroH, m);
        });
      }
    }
    if (!envoyes) return res.status(400).json({ success: false, message: "L'information n'a pas été envoyée. Réessayez.", echecs });
    res.status(201).json({ success: true, envoyes, echecs });
  } catch (error) {
    console.error('partages/info:', error);
    res.status(500).json({ success: false, message: error.message?.startsWith('Fichier trop lourd') ? error.message : 'Erreur serveur' });
  }
});

export default router;
