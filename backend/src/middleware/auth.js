import jwt from 'jsonwebtoken';
import { sessionOuverte } from '../services/sessionsAppareils.js';
import User from '../models/User.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import { config } from '../../config.js';
import { estEmployeDeLaGestion, estMembreEcoleDeLaGestion, aUnAccesEmploye } from '../utils/accesEmployes.js';

// NumeroH des comptes administrateurs spéciaux
export const MASTER_ADMIN_NUMEROS = ['G7C7P7R7E7F7 7'];

// Anciens comptes administrateurs, redevenus de simples utilisateurs (décision de
// la propriétaire) : jamais de droits d'admin, même si un rôle admin traîne en base.
export const ANCIENS_ADMINS = ['G0C0P0R0E0F0 0'];
export const estAncienAdmin = (numeroH) => ANCIENS_ADMINS.includes(String(numeroH || '').trim().replace(/\s+/g, ' '));

// Inscription rapide (téléphone + mot de passe) : identifiant provisoire
// jusqu'à la mise à jour du profil, qui attribue le vrai NuméroH.
// Administrateur de la plateforme (rôle admin, ou comptes maîtres G7 / G0)
export const estAdminUtilisateur = (user) => {
  if (!user) return false;
  if (estAncienAdmin(user.numeroH)) return false;
  const role = String(user.role || '').toLowerCase();
  return user.isMasterAdmin === true || role === 'admin' || role === 'super-admin' || role === 'administrator'
    || MASTER_ADMIN_NUMEROS.includes(user.numeroH);
};

export const PROVISIONAL_PREFIX = 'TMP-';
export const isProvisionalNumeroH = (numeroH) => typeof numeroH === 'string' && numeroH.startsWith(PROVISIONAL_PREFIX);

// Quand un compte provisoire complète son profil, son identifiant TMP-… est
// remplacé par le vrai NuméroH. Les autres appareils / l'app de gestion
// (gestions.moftal.com) gardent un jeton avec l'ancien identifiant : on garde la
// correspondance en base pour que ces sessions suivent le compte au lieu de
// rester sur un « Nouveau membre » vide.
let aliasTableReady = false;
export async function ensureNumeroHAliasTable(transaction) {
  if (aliasTableReady && !transaction) return;
  await User.sequelize.query(
    `CREATE TABLE IF NOT EXISTS numero_h_aliases (
       ancien  VARCHAR(100) PRIMARY KEY,
       nouveau VARCHAR(100) NOT NULL,
       created_at TIMESTAMP DEFAULT NOW()
     )`,
    transaction ? { transaction } : {}
  );
  if (!transaction) aliasTableReady = true;
}

export async function findUserFollowingAlias(numeroH) {
  const user = await User.findByNumeroH(numeroH);
  if (user || !isProvisionalNumeroH(numeroH)) return user;
  try {
    await ensureNumeroHAliasTable();
    const rows = await User.sequelize.query(
      'SELECT nouveau FROM numero_h_aliases WHERE ancien = :ancien LIMIT 1',
      { replacements: { ancien: numeroH }, type: 'SELECT' }
    );
    return rows?.[0]?.nouveau ? await User.findByNumeroH(rows[0].nouveau) : null;
  } catch { return null; }
}
// Avant la mise à jour du profil, seules ces actions sont permises :
// se connecter / mettre son profil à jour (/api/auth/), lire ses notifications
// et créer son compte professionnel (validé à 60 % tant que le profil n'est
// pas à jour, 100 % ensuite). Toute autre action demande d'abord de mettre son
// profil à jour.
// (/api/unread : marquer ses messages comme lus — ne crée ni ne modifie aucun contenu)
const PROVISIONAL_ALLOWED_PATHS = ['/api/auth/', '/api/notifications', '/api/professionals/register', '/api/unread'];
// Espace professionnel : une fois son établissement créé ET approuvé par l'admin,
// le pro utilise 100 % de sa gestion interne (tout modifier, ajouter, payer son
// abonnement…) même si son profil personnel n'est pas encore complété. Ces données
// sont celles de l'établissement ; si son NuméroH provisoire est remplacé plus tard,
// tout suit automatiquement (complete-profile met à jour toutes les colonnes).
const PROVISIONAL_PRO_SPACE_ROUTES = [
  /^\/api\/[a-z]+-mgmt\//,             // toutes les gestions internes (école, clinique…)
  /^\/api\/pro-vitrine\//,             // profil public, publications
  /^\/api\/professionals\//,           // compte pro, logo, icône d'app, clients
  /^\/api\/pro-members/,                // membres
  /^\/api\/appointments/,               // rendez-vous
  /^\/api\/withdrawal-requests/,        // retraits Moftal Pay
  /^\/api\/payment\//,                 // abonnement de la gestion
  /^\/api\/djomy\/(initiate|gateway|status\/)/, // paiement Djomy (PaymentModal) : payer / débloquer son abonnement
  /^\/api\/education/,                  // outils de la gestion école
  /^\/api\/upload\/?(\?|$)/,             // envoi d'une photo / vidéo depuis la gestion
  /^\/api\/message-client\//,          // rappels aux clients, dans la messagerie Moftal
  /^\/api\/confreres\//,               // réseau « Mes confrères »
  /^\/api\/installations/,              // app de la gestion déjà installée sur cet appareil ?
  /^\/api\/conversations-pro\/messages/, // répondre à ses clients, au nom de l'établissement
  /^\/api\/exchange\/(orders|products|[a-z]+\/products)(\/(?!.*commander)|\?|$)/, // ses produits et les commandes reçues
  /^\/api\/push\//,                     // notifications de l'établissement sur son téléphone
  /^\/api\/publicites\/soumettre/,       // publicité de son établissement
];

async function ownsApprovedProAccount(numeroH) {
  try {
    const n = await ProfessionalAccount.count({ where: { ownerNumeroH: numeroH, status: 'approved', isActive: true } });
    return n > 0;
  } catch { return false; }
}

/** Session ouverte avant le dernier changement de mot de passe : refusée. */
export function sessionRevoquee(user, decoded) {
  const depuis = user?.sessionsValidesDepuis ? new Date(user.sessionsValidesDepuis).getTime() : 0;
  return !!depuis && (!decoded?.iat || decoded.iat * 1000 < depuis);
}

/**
 * Jeton encore accepté ? Refusé si le mot de passe a changé depuis, ou si cet
 * appareil a été déconnecté à distance (liste « Appareils connectés »).
 */
export async function jetonEncoreValide(user, decoded) {
  if (sessionRevoquee(user, decoded)) return false;
  if (decoded?.sid && !(await sessionOuverte(decoded.sid))) return false;
  return true;
}

// Alias pour authenticateToken (compatibilité)
export const authenticateToken = async (req, res, next) => {
  return authenticate(req, res, next);
};

// Middleware pour vérifier l'authentification
export const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Authentification requise - Token manquant'
      });
    }

    const token = authHeader.substring(7).trim();

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Token invalide ou vide'
      });
    }

    try {
      const decoded = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
      // Un jeton de récupération de mot de passe (ou tout jeton « à usage »)
      // n'est jamais une session : il ne donne accès à aucun compte.
      if (decoded.purpose) {
        return res.status(401).json({ success: false, message: 'Token invalide' });
      }

      const user = await findUserFollowingAlias(decoded.numeroH);

      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'Utilisateur non trouvé'
        });
      }

      if (!user.isActive) {
        return res.status(401).json({
          success: false,
          message: 'Compte désactivé'
        });
      }

      if (sessionRevoquee(user, decoded)) {
        return res.status(401).json({
          success: false,
          message: 'Mot de passe changé : reconnectez-vous.',
          expired: true
        });
      }
      if (decoded.sid && !(await sessionOuverte(decoded.sid))) {
        return res.status(401).json({
          success: false,
          message: 'Cet appareil a été déconnecté. Reconnectez-vous.',
          expired: true
        });
      }

      req.user = user;
      req.sessionId = decoded.sid || null;
      // Ancien compte administrateur : simple utilisateur, quoi qu'en dise la base,
      // et compte de consultation seulement : il se connecte et regarde, mais ne
      // peut rien modifier (ni son profil, ni publier, ni ajouter, ni supprimer).
      if (estAncienAdmin(user.numeroH)) {
        user.role = 'user';
        if ('isAdmin' in user) user.isAdmin = false;
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          return res.status(403).json({
            success: false,
            code: 'COMPTE_CONSULTATION',
            message: 'Ce compte est un compte de consultation : vous pouvez regarder, mais rien modifier.'
          });
        }
      }
      req.userId = user.numeroH;

      // Compte créé avec seulement téléphone + mot de passe : il peut se
      // connecter et consulter le site, mais doit compléter son profil (ce qui
      // lui attribue son vrai NuméroH) avant de publier, se lier ou modifier
      // quoi que ce soit — sinon ces données seraient rattachées à un
      // identifiant provisoire.
      if (isProvisionalNumeroH(user.numeroH) && req.method !== 'GET'
          && !PROVISIONAL_ALLOWED_PATHS.some((p) => (req.originalUrl || '').startsWith(p))
          // Liens d'un établissement : la route vérifie elle-même qui a le droit
          && !/^\/api\/(liens|paiement-pro|annonces-pro)\//.test(req.originalUrl || '')
          // Payer un établissement depuis son site : un client inscrit avec son seul téléphone aussi
          && !(/^\/api\/djomy\/(initiate|gateway)/.test(req.originalUrl || '') && req.body?.purpose === 'paiement_pro')
          && !/^\/api\/djomy\/status\//.test(req.originalUrl || '')
          && !(PROVISIONAL_PRO_SPACE_ROUTES.some((r) => r.test(req.originalUrl || ''))
               && await ownsApprovedProAccount(user.numeroH))
          // Employé ajouté par le propriétaire : il travaille dans cette gestion
          // même si son propre profil n'est pas encore complété.
          && !(await estEmployeDeLaGestion(user.numeroH, req.originalUrl))
          // Enseignant, parent ou élève ajouté par l'école : pareil, dans cette école
          && !(await estMembreEcoleDeLaGestion(user.numeroH, req.originalUrl))
          // Envoi d'un fichier ou d'un rappel à un client par un employé, depuis sa gestion
          && !(/^\/api\/(upload\/?(\?|$)|message-client\/)/.test(req.originalUrl || '') && await aUnAccesEmploye(user.numeroH))) {
        return res.status(403).json({
          success: false,
          code: 'PROFILE_INCOMPLETE',
          message: 'Mettez votre profil à jour (1 minute) pour pouvoir faire cette action.'
        });
      }

      // Donner les droits master admin aux comptes admins reconnus (via JWT uniquement)
      if (MASTER_ADMIN_NUMEROS.includes(user.numeroH)) {
        req.user.isMasterAdmin = true;
        req.user.bypassRestrictions = true;
        req.user.canViewAll = true;
        req.user.canEditAll = true;
        req.user.canDeleteAll = true;
      }

      next();
    } catch (jwtError) {
      if (jwtError.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          message: 'Token expiré - veuillez vous reconnecter',
          expired: true
        });
      }

      return res.status(401).json({
        success: false,
        message: 'Token invalide - veuillez vous reconnecter'
      });
    }
  } catch (error) {
    console.error('Erreur d\'authentification:', error);
    return res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'authentification'
    });
  }
};

/** Zakat / page Zaka : uniquement profil religion Islam ou administrateur */
export const requireMuslimOrAdmin = (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentification requise'
      });
    }
    const role = (req.user.role || '').toLowerCase();
    const isAdminUser =
      role === 'admin' ||
      role === 'super-admin' ||
      req.user.isAdmin === true ||
      MASTER_ADMIN_NUMEROS.includes(req.user.numeroH);
    if (isAdminUser) {
      next();
      return;
    }
    if (req.user.religion === 'Islam') {
      next();
      return;
    }
    return res.status(403).json({
      success: false,
      message: 'Accès réservé aux comptes enregistrés comme musulmans'
    });
  } catch (e) {
    console.error('requireMuslimOrAdmin:', e);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
};

// Middleware pour vérifier que l'utilisateur est admin
export const requireAdmin = async (req, res, next) => {
  try {
    // S'assurer que l'utilisateur est authentifié
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentification requise'
      });
    }
    
    // Super admin (G7) : passe les vérifications de rôle
    if (req.user.numeroH === 'G7C7P7R7E7F7 7') {
      next();
      return;
    }

    // Vérifier le rôle
    if (req.user.role !== 'admin' && req.user.role !== 'super-admin') {
      return res.status(403).json({
        success: false,
        message: 'Accès refusé - Privilèges administrateur requis'
      });
    }
    
    next();
  } catch (error) {
    console.error('Erreur de vérification admin:', error);
    return res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la vérification des privilèges'
    });
  }
};

// Middleware pour vérifier que l'utilisateur est super-admin
export const requireSuperAdmin = async (req, res, next) => {
  try {
    // S'assurer que l'utilisateur est authentifié
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentification requise'
      });
    }
    
    // Vérifier le rôle
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({
        success: false,
        message: 'Accès refusé - Privilèges super-administrateur requis'
      });
    }
    
    next();
  } catch (error) {
    console.error('Erreur de vérification super-admin:', error);
    return res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la vérification des privilèges'
    });
  }
};

// Middleware spécial pour l'administrateur principal - Accès complet sans restriction
export const requireMasterAdmin = async (req, res, next) => {
  try {
    // S'assurer que l'utilisateur est authentifié
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentification requise'
      });
    }
    
    // Vérifier si c'est le compte administrateur principal
    const masterAdminNumeroH = 'G7C7P7R7E7F7 7';

    if (req.user.numeroH === masterAdminNumeroH) {
      // Accès complet sans restriction
      req.user.isMasterAdmin = true;
      req.user.canViewAll = true;
      req.user.canEditAll = true;
      req.user.canDeleteAll = true;
      req.user.canManageUsers = true;
      req.user.canManageContent = true;
      req.user.canManageSystem = true;
      req.user.bypassRestrictions = true;
      next();
      return;
    }
    
    return res.status(403).json({
      success: false,
      message: 'Accès refusé - Privilèges administrateur principal requis'
    });
  } catch (error) {
    console.error('Erreur de vérification master-admin:', error);
    return res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la vérification des privilèges'
    });
  }
};

// Middleware pour bypasser toutes les restrictions pour l'admin principal
export const bypassAllRestrictions = async (req, res, next) => {
  try {
    if (req.user && req.user.numeroH === 'G7C7P7R7E7F7 7') {
      // L'administrateur principal peut tout faire
      req.user.isMasterAdmin = true;
      req.user.canViewAll = true;
      req.user.canEditAll = true;
      req.user.canDeleteAll = true;
      req.user.canManageUsers = true;
      req.user.canManageContent = true;
      req.user.canManageSystem = true;
      req.user.bypassRestrictions = true;
    }
    next();
  } catch (error) {
    console.error('Erreur bypass restrictions:', error);
    next(); // Continuer même en cas d'erreur
  }
};











