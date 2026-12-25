import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

let io = null;
// numeroH → ses connexions ouvertes (téléphone, ordinateur, application…)
const onlineUsers = new Map();

/** Envoie à tous les appareils connectés de cette personne. */
function envoyerA(numeroH, evenement, donnees) {
  if (typeof numeroH === 'string' && onlineUsers.has(numeroH)) io.to(`user-${numeroH}`).emit(evenement, donnees);
}

export function initSocket(httpServer, corsOrigins) {
  io = new Server(httpServer, {
    cors: {
      origin: corsOrigins,
      credentials: true
    },
    maxHttpBufferSize: 1e7 // 10MB max pour les petits fichiers via socket
  });

  // Middleware d'authentification JWT
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token) return next(new Error('Authentication required'));
    try {
      const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
      if (decoded.purpose) return next(new Error('Invalid token')); // jeton de récupération : jamais une session
      // Compte réel et actif (désactivé ou supprimé → plus de temps réel)
      const { findUserFollowingAlias, jetonEncoreValide } = await import('./middleware/auth.js');
      const user = await findUserFollowingAlias(decoded.numeroH);
      if (!user || !user.isActive || !(await jetonEncoreValide(user, decoded))) return next(new Error('Invalid token'));
      socket.user = { numeroH: user.numeroH, prenom: user.prenom, nomFamille: user.nomFamille, role: user.role };
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  // Un salon de discussion n'est rejoint que par ceux qui en font partie :
  // sinon n'importe qui recevait en direct les messages privés des autres.
  async function peutRejoindre(user, room) {
    const m = /^(couple|friend|parent-child)-(.+)$/.exec(String(room || ''));
    if (!m) return false;
    const [, type, id] = m;
    const n = user.numeroH;
    try {
      if (type === 'friend') {
        const { default: Friend } = await import('./models/Friend.js');
        const f = await Friend.findByPk(id);
        return !!f && (f.userNumeroH === n || f.friendNumeroH === n);
      }
      if (type === 'couple') {
        const { default: CoupleLink } = await import('./models/CoupleLink.js');
        const l = await CoupleLink.findByPk(id);
        return !!l && [l.numeroH1, l.numeroH2, l.husbandNumeroH, l.wifeNumeroH].includes(n);
      }
      const { default: ParentChildLink } = await import('./models/ParentChildLink.js');
      const l = await ParentChildLink.findByPk(id);
      return !!l && (l.parentNumeroH === n || l.childNumeroH === n);
    } catch {
      return false;
    }
  }

  // On n'appelle que ses proches : famille, conjoint(e), ami(e) accepté(e).
  // (Avant : n'importe quel inscrit pouvait faire sonner n'importe qui.)
  async function peutAppeler(a, b) {
    if (typeof b !== 'string' || !b || a === b) return false;
    try {
      const { estDeMaFamilleElargie } = await import('./utils/liensFamille.js');
      if (await estDeMaFamilleElargie(a, b)) return true;
    } catch { /* on regarde encore les amis */ }
    try {
      const { default: Friend } = await import('./models/Friend.js');
      return !!(await Friend.findOne({ where: { status: 'accepted', userNumeroH: [a, b], friendNumeroH: [a, b] } }));
    } catch {
      return false;
    }
  }

  io.on('connection', (socket) => {
    const { numeroH, prenom, nomFamille } = socket.user;
    if (!onlineUsers.has(numeroH)) onlineUsers.set(numeroH, new Set());
    onlineUsers.get(numeroH).add(socket.id);

    // Message sans contenu : remplacé par un objet vide (lire « to » dans rien
    // levait une erreur qui arrêtait tout le serveur)
    socket.use((paquet, suite) => {
      if (paquet[1] === null || paquet[1] === undefined) paquet[1] = {};
      suite();
    });

    // Room personnelle
    socket.join(`user-${numeroH}`);

    // Pas d'annonce « en ligne » à tous les connectés : nom et présence de
    // chacun n'ont pas à être envoyés à tout le site

    // Rejoindre la messagerie familiale : les salons de SES arbres familiaux
    // seulement (avant : tous ceux du même nom de famille recevaient les messages).
    // Le nom envoyé par le téléphone est ignoré.
    socket.on('join-family', async () => {
      try {
        const { arbresDe, salonsFamille } = await import('./utils/familleArbre.js');
        for (const salon of salonsFamille(await arbresDe(numeroH))) socket.join(salon);
      } catch { /* pas de temps réel famille : les messages restent lisibles */ }
    });

    // Salon privé (couple-<id>, friend-<id>, parent-child-<id>) : seulement si
    // l'utilisateur fait partie du lien. Jamais le salon personnel d'un autre.
    socket.on('join-room', async (room) => {
      if (await peutRejoindre(socket.user, room)) socket.join(room);
    });

    // ──── Signaling WebRTC ────────────────────────────────────────────────────

    // Vérifié une fois par correspondant ; tous les messages d'un appel attendent
    // la même réponse, donc ils repartent dans l'ordre où ils sont arrivés.
    const autorises = new Map();
    const siAutorise = (to, faire) => {
      if (!autorises.has(to)) autorises.set(to, peutAppeler(numeroH, to));
      autorises.get(to).then((ok) => { if (ok) faire(); });
    };

    // Appel sortant : l'appelant envoie une offre SDP
    socket.on('call-offer', ({ to, offer, callType }) => {
      autorises.delete(to); // nouvel appel : le lien est revérifié
      siAutorise(to, () => envoyerA(to, 'incoming-call', {
        from: numeroH,
        // Nom fixé par le serveur : un appelant ne peut pas se faire passer pour un autre
        callerName: `${prenom || ''} ${nomFamille || ''}`.trim() || 'Membre Moftal',
        offer,
        callType: callType || 'audio'
      }));
    });

    // Réponse de l'appelé
    socket.on('call-answer', ({ to, answer }) => {
      siAutorise(to, () => envoyerA(to, 'call-answered', { from: numeroH, answer }));
      // Décroché ici : ses autres appareils arrêtent de sonner
      socket.to(`user-${numeroH}`).emit('call-ended', { from: to });
    });

    // Échange de candidats ICE
    socket.on('ice-candidate', ({ to, candidate }) => {
      siAutorise(to, () => envoyerA(to, 'ice-candidate', { from: numeroH, candidate }));
    });

    // Fin d'appel
    socket.on('call-end', ({ to }) => {
      siAutorise(to, () => envoyerA(to, 'call-ended', { from: numeroH }));
    });

    // Appel refusé
    socket.on('call-rejected', ({ to }) => {
      siAutorise(to, () => envoyerA(to, 'call-rejected', { from: numeroH }));
      socket.to(`user-${numeroH}`).emit('call-ended', { from: to });
    });

    // ──── Déconnexion ─────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      // Un seul appareil fermé : la personne reste en ligne sur les autres
      const siens = onlineUsers.get(numeroH);
      siens?.delete(socket.id);
      if (!siens?.size) onlineUsers.delete(numeroH);
    });
  });

  return io;
}

export function getIO() {
  return io;
}

export function isUserOnline(numeroH) {
  return onlineUsers.has(numeroH);
}
