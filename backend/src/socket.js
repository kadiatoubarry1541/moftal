import { Server } from 'socket.io';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

let io = null;
// numeroH → ses connexions ouvertes (téléphone, ordinateur, application…)
const onlineUsers = new Map();

// Appels qui sonnent encore : « appelant→appelé ». L'offre est gardée le temps de
// la sonnerie : la personne qui ouvre Moftal depuis la notification peut répondre.
const appelsEnAttente = new Map();
export const DUREE_SONNERIE_S = 60;
const cleAppel = (de, a) => `${de}→${a}`;

// Appels décrochés : « A|B » → les deux connexions (socket) en ligne. Quand les deux
// téléphones n'arrivent pas à se joindre directement (réseaux d'opérateurs différents),
// leur voix passe par ici, et seulement entre ces deux connexions.
const appelsDecroches = new Map();
const cleDuo = (a, b) => [a, b].sort().join('|');
const VOIX_MAX_OCTETS = 4096;   // un morceau de voix fait environ 1 Ko
const VOIX_MAX_PAR_SECONDE = 30;

/** Fin de la sonnerie. manque = personne n'a répondu : gardé dans les notifications. */
function finirSonnerie(de, a, manque) {
  const appel = appelsEnAttente.get(cleAppel(de, a));
  if (!appel) return;
  clearTimeout(appel.fin);
  appelsEnAttente.delete(cleAppel(de, a));
  if (!manque) return;
  import('./models/Notification.js')
    .then(({ default: Notification }) => Notification.createNotification({
      recipientNumeroH: a, type: 'appel_manque', title: '📵 Appel manqué', message: `${appel.donnees.callerName} vous a appelé.`,
    }))
    .catch((e) => console.error('Appel manqué :', e.message));
}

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

  // On n'appelle que ses proches (famille, conjoint(e), ami(e) accepté(e)) et
  // l'établissement ou le client avec qui une discussion est ouverte.
  // (Avant : n'importe quel inscrit pouvait faire sonner n'importe qui.)
  async function peutAppeler(a, b) {
    if (typeof b !== 'string' || !b || a === b) return false;
    try {
      const { estDeMaFamilleElargie } = await import('./utils/liensFamille.js');
      if (await estDeMaFamilleElargie(a, b)) return true;
    } catch { /* on regarde encore les amis */ }
    try {
      const { default: Friend } = await import('./models/Friend.js');
      if (await Friend.findOne({ where: { status: 'accepted', userNumeroH: [a, b], friendNumeroH: [a, b] } })) return true;
      const { appelProPermis } = await import('./services/conversationsPro.js');
      return await appelProPermis(a, b);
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
    socket.on('call-offer', ({ to, offer, callType, conversationPro }) => {
      // Nouvel appel : le lien est revérifié. Nom fixé par le serveur : un appelant
      // ne peut pas se faire passer pour un autre (ni pour un établissement).
      let nomAppelant = `${prenom || ''} ${nomFamille || ''}`.trim() || 'Membre Moftal';
      autorises.set(to, !conversationPro ? peutAppeler(numeroH, to) : import('./services/conversationsPro.js')
        .then(({ nomPourAppelPro }) => nomPourAppelPro(conversationPro, numeroH, to, nomAppelant))
        .then((nom) => { if (nom) nomAppelant = nom; return !!nom; })
        .catch(() => false));
      siAutorise(to, () => {
        const donnees = {
          id: randomUUID(),
          from: numeroH,
          callerName: nomAppelant,
          offer,
          callType: callType === 'video' ? 'video' : 'audio'
        };
        finirSonnerie(numeroH, to, false); // rappel tout de suite : remplace le précédent
        const fin = setTimeout(() => finirSonnerie(numeroH, to, true), DUREE_SONNERIE_S * 1000);
        fin.unref?.();
        appelsEnAttente.set(cleAppel(numeroH, to), { donnees, adresses: [], fin, a: to, connexion: socket.id });
        envoyerA(to, 'incoming-call', donnees);
        import('./services/notificationMessages.js')
          .then(({ notifierAppel }) => notifierAppel({
            destinataire: to, appelant: numeroH, nom: donnees.callerName, video: donnees.callType === 'video', duree: DUREE_SONNERIE_S,
          }))
          .catch((e) => console.error('Notification d’appel :', e.message));
      });
    });

    // Serveur relais (facultatif, réglé sur le serveur) : fait passer l'appel quand
    // les deux téléphones sont sur des réseaux qui se bloquent l'un l'autre.
    // Donné aux personnes connectées seulement, jamais écrit dans le site.
    socket.on('serveurs-appel', (repondre) => {
      if (typeof repondre !== 'function') return;
      const urls = (process.env.TURN_URLS || '').split(',').map((u) => u.trim()).filter(Boolean);
      repondre(urls.length ? [{ urls, username: process.env.TURN_USERNAME || '', credential: process.env.TURN_PASSWORD || '' }] : []);
    });

    // Moftal vient de s'ouvrir (ou de retrouver le réseau) : l'appel qui sonne
    // encore lui est remis, avec les adresses de connexion déjà reçues
    socket.on('pret-appels', () => {
      for (const { donnees, adresses, a } of appelsEnAttente.values()) {
        if (a !== numeroH) continue;
        socket.emit('incoming-call', donnees);
        for (const candidate of adresses) socket.emit('ice-candidate', { from: donnees.from, candidate });
      }
    });

    // Réponse de l'appelé
    socket.on('call-answer', ({ to, answer }) => {
      // Seulement un appel qui sonnait vraiment : sans cela, aucune voix n'est relayée
      const sonne = appelsEnAttente.get(cleAppel(to, numeroH));
      if (sonne) appelsDecroches.set(cleDuo(to, numeroH), { [to]: sonne.connexion, [numeroH]: socket.id });
      finirSonnerie(to, numeroH, false);
      siAutorise(to, () => envoyerA(to, 'call-answered', { from: numeroH, answer }));
      // Décroché ici : ses autres appareils arrêtent de sonner
      socket.to(`user-${numeroH}`).emit('call-ended', { from: to });
    });

    // Échange de candidats ICE
    socket.on('ice-candidate', ({ to, candidate }) => {
      siAutorise(to, () => {
        const adresses = appelsEnAttente.get(cleAppel(numeroH, to))?.adresses;
        if (adresses && adresses.length < 100) adresses.push(candidate);
        envoyerA(to, 'ice-candidate', { from: numeroH, candidate });
      });
    });

    // Connexion directe impossible : la voix passe par Moftal
    const correspondant = (to) => {
      const appel = appelsDecroches.get(cleDuo(numeroH, String(to)));
      if (!appel || !(numeroH in appel)) return null;
      // Connexion coupée puis revenue (réseau mobile) : cette personne reprend sa place
      if (!appel[numeroH]) { appel[numeroH] = socket.id; clearTimeout(appel.oubli); }
      return appel[numeroH] === socket.id ? appel[to] : null;
    };
    socket.on('voix-relais', ({ to }) => {
      const vers = correspondant(to);
      if (vers) io.to(vers).emit('voix-relais', { from: numeroH });
    });
    let seconde = 0;
    let morceaux = 0;
    socket.on('voix', ({ to, son }) => {
      const vers = correspondant(to);
      if (!vers || !Buffer.isBuffer(son) || son.length > VOIX_MAX_OCTETS) return;
      const t = Math.floor(Date.now() / 1000);
      if (t !== seconde) { seconde = t; morceaux = 0; }
      if ((morceaux += 1) > VOIX_MAX_PAR_SECONDE) return;
      // « volatile » : sur un réseau lent, un morceau en retard est perdu, pas empilé
      io.to(vers).volatile.emit('voix', { from: numeroH, son });
    });

    // Fin d'appel
    socket.on('call-end', ({ to }) => {
      const appel = appelsDecroches.get(cleDuo(numeroH, String(to)));
      if (appel && [socket.id, null].includes(appel[numeroH])) appelsDecroches.delete(cleDuo(numeroH, String(to)));
      siAutorise(to, () => {
        finirSonnerie(numeroH, to, true); // raccroché avant la réponse : appel manqué
        finirSonnerie(to, numeroH, false);
        envoyerA(to, 'call-ended', { from: numeroH });
      });
    });

    // Appel refusé
    socket.on('call-rejected', ({ to }) => {
      finirSonnerie(to, numeroH, false);
      siAutorise(to, () => envoyerA(to, 'call-rejected', { from: numeroH }));
      socket.to(`user-${numeroH}`).emit('call-ended', { from: to });
    });

    // ──── Déconnexion ─────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      for (const [cle, appel] of appelsDecroches) {
        if (appel[numeroH] !== socket.id) continue;
        appel[numeroH] = null;
        clearTimeout(appel.oubli);
        appel.oubli = setTimeout(() => { if (appelsDecroches.get(cle) === appel) appelsDecroches.delete(cle); }, 60_000);
        appel.oubli.unref();
      }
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
