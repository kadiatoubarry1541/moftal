import crypto from 'crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { body, validationResult } from 'express-validator';
import { Router } from 'express';
import { Op } from 'sequelize';
import User from '../models/User.js';
import DeceasedMember from '../models/DeceasedMember.js';
import FamilyTreeConfirmation from '../models/FamilyTreeConfirmation.js';
import Notification from '../models/Notification.js';
import { FamilyTree } from '../models/additional.js';
import { addUserToFamilyTree, addDeceasedToFamilyTree, defuntDejaDeclare } from './familyTree.js';
import { normalizeNumeroH, prefixeNumeroH, avecNumeroHLibre, prochainNumeroH } from '../utils/numeroH.js';
import { supprimerCompte, soldeMoftalPay } from '../services/suppressionCompte.js';
import ActivityGroup from '../models/ActivityGroup.js';
import { config } from '../../config.js';
import upload from '../middleware/upload.js';
import { urlDurable } from '../services/stockageDurable.js';
import { enregistrerEnBase } from '../services/fichiersBase.js';
import { authenticate, findUserFollowingAlias, MASTER_ADMIN_NUMEROS, PROVISIONAL_PREFIX, isProvisionalNumeroH, ensureNumeroHAliasTable, estAncienAdmin, estAdminUtilisateur } from '../middleware/auth.js';
import { sendPasswordResetEmail, sendPasswordOtpEmail, sendWelcomeEmail, maskEmail } from '../services/emailService.js';
import { trouverPersonne } from '../utils/trouverPersonne.js';
import { ouvrirSession, signerJeton, listerSessions, fermerSession, fermerAutresSessions } from '../services/sessionsAppareils.js';
import { aEteAjoutee, preparerColonne as preparerColonnePremiereConnexion, empreinteCodePremiereConnexion, donnerCodePremiereConnexion } from '../services/comptesProvisoires.js';
import { refusMotDePasse } from '../utils/motDePasse.js';
import * as doubleAuth from '../services/doubleAuth.js';
import { premiereActiviteBloquee, messageActiviteBloquee } from '../utils/activitesBloquees.js';

const router = Router();

// G0–G90 sont des générations réservées à l'admin uniquement
function isReservedGeneration(generation) {
  if (!generation) return false;
  const match = String(generation).match(/^G(\d+)$/i);
  if (!match) return false;
  const num = parseInt(match[1], 10);
  return num >= 0 && num <= 90;
}

// Génération portée par le NuméroH lui-même (« G0C0P0… » → « G0 ») : un
// NuméroH réservé est refusé même si le champ « generation » envoyé dit autre chose.
function generationDuNumeroH(numeroH) {
  const match = String(numeroH || '').trim().match(/^G(\d+)/i);
  return match ? `G${match[1]}` : null;
}

// Toutes les données utilisateur proviennent uniquement de la base de données PostgreSQL.

// (Plus aucun compte de test créé automatiquement au démarrage : il avait
// un mot de passe connu de tous. Les comptes de test existants se suppriment
// depuis l'espace admin.)

// Fonction pour gérer les confirmations par les parents vivants
async function handleParentConfirmations(user) {
  const confirmations = [];
  const numeroHPere = normalizeNumeroH(user.numeroHPere);
  const numeroHMere = normalizeNumeroH(user.numeroHMere);

  // Si le père est fourni, vérifier s'il est vivant
  if (numeroHPere) {
    const pere = await User.findOne({
      where: {
        numeroH: { [Op.iLike]: numeroHPere },
        type: 'vivant',
        isActive: true
      }
    });

    if (pere) {
      // Père vivant : créer une confirmation
      // Une seule demande en attente par parent (pas de doublon à chaque enregistrement)
      const { confirmation, dejaConfirme } = await FamilyTreeConfirmation.demander(user.numeroH, pere.numeroH, 'pere');
      if (!dejaConfirme) {
        confirmations.push(confirmation);
        // Le parent est prévenu (avant : aucune notification, il ne voyait jamais la demande)
        await Notification.createNotification({
          recipientNumeroH: pere.numeroH,
          type: 'tree_request',
          title: 'Demande d\'accès à l\'arbre familial',
          message: `${[user.prenom, user.nomFamille].filter(Boolean).join(' ') || user.numeroH} vous indique comme père. Touchez cette notification pour confirmer ou refuser.`,
          relatedId: confirmation.id
        }).catch((e) => console.error('Notif tree_request (inscription):', e.message));
      }
    } else {
      // Père décédé ou n'existe pas : accès direct
      // L'utilisateur sera ajouté directement à l'arbre
    }
  }

  // Si la mère est fournie, vérifier si elle est vivante
  if (numeroHMere) {
    const mere = await User.findOne({
      where: {
        numeroH: { [Op.iLike]: numeroHMere },
        type: 'vivant',
        isActive: true
      }
    });

    if (mere) {
      // Mère vivante : créer une confirmation
      // Une seule demande en attente par parent (pas de doublon à chaque enregistrement)
      const { confirmation, dejaConfirme } = await FamilyTreeConfirmation.demander(user.numeroH, mere.numeroH, 'mere');
      if (!dejaConfirme) {
        confirmations.push(confirmation);
        // Le parent est prévenu (avant : aucune notification, il ne voyait jamais la demande)
        await Notification.createNotification({
          recipientNumeroH: mere.numeroH,
          type: 'tree_request',
          title: 'Demande d\'accès à l\'arbre familial',
          message: `${[user.prenom, user.nomFamille].filter(Boolean).join(' ') || user.numeroH} vous indique comme mère. Touchez cette notification pour confirmer ou refuser.`,
          relatedId: confirmation.id
        }).catch((e) => console.error('Notif tree_request (inscription):', e.message));
      }
    } else {
      // Mère décédée ou n'existe pas : accès direct
    }
  }

  // Si les deux parents sont décédés ou n'existent pas, ajouter directement à l'arbre
  const pereVivant = numeroHPere ? await User.findOne({
    where: {
      numeroH: { [Op.iLike]: numeroHPere },
      type: 'vivant',
      isActive: true
    }
  }) : null;

  const mereVivante = numeroHMere ? await User.findOne({
    where: {
      numeroH: { [Op.iLike]: numeroHMere },
      type: 'vivant',
      isActive: true
    }
  }) : null;

  if (!pereVivant && !mereVivante) {
    // Les deux parents sont décédés ou n'existent pas, accès direct
    await addUserToFamilyTree(user.numeroH, user.numeroHPere, user.numeroHMere);
  }

  return confirmations;
}

// Fonction pour créer automatiquement les groupes d'activités et ajouter l'utilisateur
async function createActivityGroupsForUser(user) {
  try {
    const activities = [
      { type: 'Activité1', value: user.activite1 },
      { type: 'Activité2', value: user.activite2 },
      { type: 'Activité3', value: user.activite3 }
    ];

    for (const activity of activities) {
      if (activity.value) {
        // Chercher ou créer un groupe pour cette activité
        let group = await ActivityGroup.findOne({
          where: {
            activity: activity.type,
            name: activity.value,
            isActive: true
          }
        });

        if (!group) {
          // Créer un nouveau groupe pour cette activité
          group = await ActivityGroup.create({
            name: activity.value,
            description: `Organisation pour ${activity.type}: ${activity.value}`,
            activity: activity.type,
            members: [user.numeroH],
            posts: [],
            createdBy: user.numeroH
          });
        } else {
          // Ajouter l'utilisateur au groupe existant s'il n'est pas déjà membre
          // Copie : modifier le tableau en place n'est jamais enregistré
          const members = [...(group.members || [])];
          if (!members.includes(user.numeroH)) {
            members.push(user.numeroH);
            await group.update({ members });
          }
        }
      }
    }
  } catch (error) {
    console.error('Erreur lors de la création des groupes d\'activités:', error);
    // Ne pas bloquer l'enregistrement si la création des groupes échoue
  }
}

// Middleware de validation
const validateUser = [
  // numeroH optionnel pour les défunts (le backend génère le numeroHD automatiquement)
  body('numeroH').if((value, { req }) => req.body.type !== 'defunt' && !req.body.isDeceased).trim().notEmpty().withMessage('Le NumeroH est requis'),
  body('prenom').trim().notEmpty().withMessage('Le prénom est requis'),
  body('nomFamille').trim().notEmpty().withMessage('Le nom de famille est requis'),
  // Un défunt n'a pas de compte : pas de mot de passe
  body('password').if((value, { req }) => req.body.type !== 'defunt' && !req.body.isDeceased).custom((v, { req }) => { const refus = refusMotDePasse(v, [req.body.telephone, req.body.tel1, req.body.email, req.body.prenom, req.body.nomFamille]); if (refus) throw new Error(refus); return true; }),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Email invalide'),
];

// @route   POST /api/auth/register
// @desc    Enregistrer un nouvel utilisateur
// @access  Public
router.post('/register', validateUser, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const errList = errors.array();
      console.warn('[register] Validation échouée:', errList.map(e => ({ path: e.path, msg: e.msg })));
      console.warn('[register] Body reçu (clés):', Object.keys(req.body || {}));
      return res.status(400).json({
        success: false,
        message: 'Données invalides',
        errors: errList
      });
    }

    // Extraire les données nécessaires
    const { numeroH, password } = req.body;
    // Sans e-mail : pas d'adresse inventée (« …@example.com ») qui ferait doublon
    const email = String(req.body.email || '').trim();
    req.body.email = email && !/@example\.com$/i.test(email) ? email : null;

    const estDefunt = req.body.type === 'defunt' || Boolean(req.body.isDeceased);

    // Ajouter un défunt dans un arbre exige une session valide : jamais un
    // visiteur anonyme. Le créateur est toujours l'utilisateur connecté.
    if (estDefunt) {
      let sessionValide = false;
      await authenticate(req, res, () => { sessionValide = true; });
      if (!sessionValide) return; // réponse 401/403 déjà envoyée
      req.body.createdBy = req.user.numeroH;
    }

    // Bloquer G0–G90 : générations réservées à l'admin — sur le champ
    // « generation » ET sur le préfixe du NuméroH envoyé (le numéro d'ordre
    // étant réattribué ici, aucun compte principal ne passe par cette route)
    const generationDemandee = req.body.generation || 'G1';
    // (un défunt appartient forcément à une ancienne génération : la règle ne vise que les vivants)
    if (!estDefunt && (isReservedGeneration(generationDemandee)
        || isReservedGeneration(generationDuNumeroH(numeroH)))) {
      return res.status(400).json({
        success: false,
        message: 'Ce numéro est impossible. Notre plateforme existe depuis 2025, aucun vivant ne peut avoir ce numéro.'
      });
    }

    // Hasher le mot de passe
    const saltRounds = config.BCRYPT_ROUNDS;
    const hashedPassword = estDefunt ? null : await bcrypt.hash(password, saltRounds);

    // Créer l'objet utilisateur avec TOUS les champs du formulaire
    // Champs que le formulaire ne choisit jamais (solde, sessions, liens, rôle…)
    const corps = { ...req.body };
    for (const interdit of ['wallet', 'walletCurrency', 'sessionsValidesDepuis', 'children', 'parents',
      'lastLogin', 'userStories', 'isActive', 'isVerified', 'role', 'isAdmin', 'isMasterAdmin', 'treeHidden']) delete corps[interdit];
    const userData = {
      ...corps, // Champs du formulaire
      password: hashedPassword, // Remplacer par le mot de passe hashé
      numeroH: numeroH,
      // Le formulaire d'inscription envoie "telephone" — la colonne réelle en
      // base est "tel1" (sinon le numéro n'est jamais enregistré : la connexion
      // par téléphone ne fonctionnerait alors que pour les comptes déjà
      // renseignés ensuite depuis le profil).
      tel1: (String(req.body.tel1 || req.body.telephone || '').trim()) || undefined,
      genre: req.body.genre || 'AUTRE',
      dateNaissance: req.body.dateNaissance || null,
      generation: req.body.generation || 'G1',
      type: req.body.type || 'vivant',
      isActive: true,
      isVerified: false,
      role: 'user'
    };

    // Timeout 25 s max pour ne jamais bloquer plus d'une minute
    const REGISTER_TIMEOUT_MS = 25000;
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('TIMEOUT')), REGISTER_TIMEOUT_MS)
    );

    try {
      const registerWork = (async () => {
      // Pour les défunts, pas de compte utilisateur → pas de vérification de doublon
      if (!userData.isDeceased && userData.type !== 'defunt') {
        // Le NuméroH n'est jamais refusé : son numéro d'ordre est attribué plus bas.
        if (userData.email && await User.findOne({ where: { email: userData.email } })) {
          return res.status(400).json({
            success: false,
            message: 'Cette adresse email est déjà associée à un compte existant. Utilisez une autre adresse email.'
          });
        }
      }

      // Si l'utilisateur est un défunt, créer un DeceasedMember au lieu d'un User
      if (userData.type === 'defunt' || userData.isDeceased) {
        // Même défunt déjà déclaré : pas de deuxième case dans l'arbre
        const deja = await defuntDejaDeclare(userData, req.user?.numeroH || 'ANONYME');
        if (deja) {
          return res.status(409).json({ success: false, message: `Ce défunt est déjà dans l'arbre (${deja.numeroHD}).`, numeroHD: deja.numeroHD });
        }
        // Toujours générer un numeroHD propre au format DM0001 côté serveur
        const total = await DeceasedMember.count();
        let seq = total + 1;
        let numeroHD = `DM${String(seq).padStart(4, '0')}`;
        while (await DeceasedMember.findOne({ where: { numeroHD } })) {
          seq++;
          numeroHD = `DM${String(seq).padStart(4, '0')}`;
        }

        const deceasedData = {
          numeroHD,
          prenom: userData.prenom,
          nomFamille: userData.nomFamille,
          genre: userData.genre,
          dateNaissance: userData.dateNaissance,
          dateDeces: userData.dateDeces,
          anneeDeces: userData.anneeDeces,
          lieuNaissance: userData.lieuNaissance,
          lieuDeces: userData.lieuDeces,
          numeroHPere: userData.numeroHPere,
          numeroHMere: userData.numeroHMere,
          prenomPere: userData.prenomPere,
          prenomMere: userData.prenomMere,
          pereStatut: userData.pereStatut || 'Mort',
          mereStatut: userData.mereStatut || 'Mort',
          ethnie: userData.ethnie,
          regionOrigine: userData.regionOrigine,
          pays: userData.pays,
          religion: userData.religion,
          statutSocial: userData.statutSocial,
          generation: userData.generation,
          decet: userData.decet,
          ageObtenu: userData.ageObtenu,
          photo: userData.photo,
          video: userData.video,
          preuve: userData.preuve,
          additionalInfo: userData.additionalInfo || null,
          createdBy: req.user.numeroH
        };

        const deceased = await DeceasedMember.create(deceasedData);
        
        // Ajouter le décédé à l'arbre familial
        await addDeceasedToFamilyTree(deceased.numeroHD, deceased.numeroHPere, deceased.numeroHMere, req.user?.numeroH || 'ANONYME');
        
        return res.status(201).json({
          success: true,
          message: 'Décédé enregistré dans l\'arbre généalogique (pas de compte créé)',
          deceased: deceased.toJSON()
        });
      }

      // Un numéro de téléphone = un seul compte (même écrit autrement)
      const telDigits = String(userData.tel1 || '').replace(/[^0-9]/g, '');
      if (telDigits.length >= 6 && await findNumeroHByPhone(telDigits)) {
        return res.status(409).json({ success: false, message: 'Ce numéro de téléphone est déjà associé à un compte existant. Utilisez un autre numéro.' });
      }

      // ✅ CRÉER L'UTILISATEUR EN BASE DE DONNÉES — le numéro d'ordre final du
      // NuméroH est attribué ici : le dernier numéro de ce préfixe + 1.
      const newUser = await avecNumeroHLibre(User.sequelize, prefixeNumeroH(numeroH),
        (numeroLibre) => User.create({ ...userData, numeroH: numeroLibre }));

      // Générer le token et préparer la réponse tout de suite
      const token = await ouvrirSession(req, newUser.numeroH);
      const userWithoutPassword = { ...newUser.dataValues };
      delete userWithoutPassword.password;

      // ✅ RÉPONSE IMMÉDIATE (< 1 s) : l'utilisateur voit tout de suite le succès
      // (si le délai d'attente a déjà répondu, le compte est quand même créé et
      // les tâches ci-dessous doivent quand même tourner)
      if (!res.headersSent) {
        res.status(201).json({
          success: true,
          message: 'Utilisateur créé avec succès',
          user: userWithoutPassword,
          token
        });
      }

      // Tâches lourdes en arrière-plan (ne bloquent plus la réponse)
      setImmediate(() => {
        if (newUser.numeroHPere || newUser.numeroHMere) {
          handleParentConfirmations(newUser).catch(err => console.error('handleParentConfirmations:', err.message));
        }
        createActivityGroupsForUser(newUser).catch(err => console.error('createActivityGroupsForUser:', err.message));
        if (newUser.email) {
          sendWelcomeEmail({ to: newUser.email, toName: newUser.prenom || '', numeroH: newUser.numeroH })
            .catch(err => console.error('sendWelcomeEmail:', err.message));
        }
      });
      })();

      await Promise.race([registerWork, timeoutPromise]);
    } catch (dbError) {
      if (dbError?.message === 'TIMEOUT' && !res.headersSent) {
        // L'enregistrement continue en arrière-plan : on ne dit jamais « rien
        // n'a été enregistré » (la personne recommençait et se voyait refuser
        // son propre téléphone)
        console.error('❌ Inscription: timeout (réponse trop lente)');
        return res.status(503).json({
          success: false,
          code: 'INSCRIPTION_EN_COURS',
          message: "Le serveur est lent : votre inscription est peut-être déjà enregistrée. Essayez d'abord de vous connecter avec votre téléphone et votre mot de passe avant de recommencer."
        });
      }
      // Erreur de contrainte d'unicité (email ou téléphone déjà utilisé)
      if (dbError?.name === 'SequelizeUniqueConstraintError' || dbError?.parent?.code === '23505') {
        const fields = (dbError.errors || []).map(e => e.path).join(', ');
        let msg = 'Un compte existe déjà avec ces informations.';
        if (fields.includes('email'))  msg = 'Cette adresse email est déjà associée à un compte existant. Utilisez une autre adresse email.';
        else if (fields.includes('tel1') || fields.includes('telephone')) msg = 'Ce numéro de téléphone est déjà associé à un compte existant. Utilisez un autre numéro.';
        else if (fields.includes('numero_h')) msg = 'Un problème de génération du NuméroH est survenu. Réessayez.';
        return res.status(409).json({ success: false, message: msg });
      }
      console.error('❌ Erreur base de données lors de l\'inscription:', dbError);
      return res.status(500).json({
        success: false,
        message: 'La base de données est indisponible. Aucune inscription n\'a été enregistrée. Veuillez réessayer plus tard.'
      });
    }

  } catch (error) {
    console.error('Erreur lors de l\'enregistrement:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de l\'enregistrement'
    });
  }
});

// Cherche un compte par numéro de téléphone (compare les 9 derniers chiffres,
// pour tolérer l'indicatif pays et les espaces). Renvoie son NuméroH ou null.
async function findNumeroHByPhone(digits) {
  if (!digits || digits.length < 6) return null;
  // type SELECT → la requête renvoie directement le tableau des lignes
  const rows = await User.sequelize.query(
    `SELECT numero_h FROM users
     WHERE tel1 IS NOT NULL
       AND RIGHT(REGEXP_REPLACE(tel1, '[^0-9]', '', 'g'), 9) = RIGHT(:digits, 9)
     LIMIT 1`,
    { replacements: { digits }, type: 'SELECT' }
  );
  return rows && rows.length > 0 ? rows[0].numero_h : null;
}


// Seul le titulaire du compte (ou un administrateur) peut modifier son profil.
function peutModifierProfil(req, numeroH) {
  if (!req.user || !numeroH) return false;
  const role = String(req.user.role || '').toLowerCase();
  if (req.user.isMasterAdmin || role === 'admin' || role === 'super-admin' || req.user.isAdmin === true) return true;
  return String(req.user.numeroH).trim().toLowerCase() === String(numeroH).trim().toLowerCase();
}
const refusModification = (res) => res.status(403).json({ success: false, message: 'Vous ne pouvez modifier que votre propre profil.' });

// @route   POST /api/auth/register-quick
// @desc    Inscription rapide : numéro de téléphone OU e-mail + mot de passe.
//          Le compte reçoit un identifiant provisoire (TMP-…) ; le vrai NuméroH,
//          l'email et le reste arrivent avec la mise à jour du profil.
// @access  Public
router.post('/register-quick', [
  body('telephone').optional({ values: 'falsy' }).trim(),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Adresse e-mail invalide'),
  body('password').custom((v, { req }) => { const refus = refusMotDePasse(v, [req.body.telephone, req.body.email]); if (refus) throw new Error(refus); return true; })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
    }
    // Téléphone OU e-mail (au moins l'un des deux)
    const telephone = String(req.body.telephone || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!telephone && !email) {
      return res.status(400).json({ success: false, message: 'Indiquez votre numéro de téléphone ou votre e-mail.' });
    }
    if (telephone) {
      const digits = telephone.replace(/[^0-9]/g, '');
      if (digits.length < 8) {
        return res.status(400).json({ success: false, message: 'Numéro de téléphone invalide.' });
      }
      if (await findNumeroHByPhone(digits)) {
        return res.status(409).json({ success: false, message: 'Ce numéro de téléphone a déjà un compte. Connectez-vous avec ce numéro.' });
      }
    }
    if (email && await User.findOne({ where: { email: { [Op.iLike]: email.replace(/[\\%_]/g, '\\$&') } } })) {
      return res.status(409).json({ success: false, message: 'Cette adresse e-mail a déjà un compte. Connectez-vous avec cet e-mail.' });
    }

    const numeroH = `${PROVISIONAL_PREFIX}${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const hashedPassword = await bcrypt.hash(req.body.password, config.BCRYPT_ROUNDS);
    const newUser = await User.create({
      numeroH,
      password: hashedPassword,
      prenom: 'Nouveau',
      nomFamille: 'membre',
      tel1: telephone || null,
      email: email || null,
      genre: 'AUTRE',
      generation: 'G1',
      type: 'vivant',
      isActive: true,
      isVerified: false,
      role: 'user'
    });

    const user = { ...newUser.dataValues };
    delete user.password;
    res.status(201).json({ success: true, message: 'Compte créé', user, token: await ouvrirSession(req, numeroH), profileIncomplete: true });
  } catch (error) {
    if (error?.name === 'SequelizeUniqueConstraintError' || error?.parent?.code === '23505') {
      const champs = (error.errors || []).map((e) => e.path).join(' ');
      return res.status(409).json({
        success: false,
        message: champs.includes('email')
          ? 'Cette adresse e-mail a déjà un compte. Connectez-vous avec cet e-mail.'
          : 'Ce numéro de téléphone a déjà un compte. Connectez-vous avec ce numéro.'
      });
    }
    console.error('Erreur inscription rapide:', error);
    res.status(500).json({ success: false, message: "Erreur serveur lors de l'inscription." });
  }
});

// @route   POST /api/auth/complete-profile
// @desc    Mise à jour du profil d'un compte créé par inscription rapide :
//          attribue le vrai NuméroH (calculé comme à l'inscription complète) et
//          enregistre l'identité. L'identifiant provisoire est remplacé partout.
// @access  Privé (compte provisoire uniquement)
router.post('/complete-profile', authenticate, [
  body('numeroH').trim().notEmpty().withMessage('NuméroH manquant'),
  body('prenom').trim().notEmpty().withMessage('Le prénom est requis'),
  body('nomFamille').trim().notEmpty().withMessage('Le nom de famille est requis'),
  body('dateNaissance').trim().notEmpty().withMessage('La date de naissance est requise'),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Email invalide')
], async (req, res) => {
  const oldNumeroH = req.user.numeroH;
  if (!isProvisionalNumeroH(oldNumeroH)) {
    // Déjà fait (second appui, page restée ouverte…) : c'est une réussite,
    // on renvoie le profil enregistré — jamais une erreur qui fait croire à un échec.
    const dejaFait = await User.findByNumeroH(oldNumeroH);
    if (!dejaFait) return res.status(404).json({ success: false, message: 'Compte introuvable.' });
    const user = { ...dejaFait.dataValues };
    delete user.password;
    const token = req.sessionId ? signerJeton(oldNumeroH, req.sessionId) : await ouvrirSession(req, oldNumeroH);
    return res.json({ success: true, dejaComplet: true, message: 'Profil à jour', user, token });
  }
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }
  // Le téléphone envoie le préfixe (génération, pays, région, ethnie, famille…) ;
  // le numéro d'ordre final est toujours attribué ici : le dernier + 1.
  const prefixe = prefixeNumeroH(req.body.numeroH);
  const generationReservee = (isReservedGeneration(req.body.generation) || isReservedGeneration(generationDuNumeroH(prefixe)))
    && !MASTER_ADMIN_NUMEROS.includes(normalizeNumeroH(String(req.body.numeroH || '')));
  if (!prefixe || isProvisionalNumeroH(prefixe) || generationReservee) {
    return res.status(400).json({ success: false, message: 'NuméroH invalide.' });
  }

  // Champs du profil acceptés (jamais le mot de passe, le rôle ni le téléphone de connexion)
  const { password: _pw, confirmPassword: _cpw, role: _role, isAdmin: _ia, numeroH: _n, tel1: _t, telephone: _tel, ...profil } = req.body;

  let numeroFinal;
  try {
    numeroFinal = await avecNumeroHLibre(User.sequelize, prefixe, async (newNumeroH) => {
      const t = await User.sequelize.transaction();
      try {
        // Des tables ont une clé étrangère vers users.numero_h : on crée d'abord le
        // compte avec le vrai NuméroH, on y rattache tout, puis on supprime le compte
        // provisoire — le tout dans une seule transaction (tout ou rien).
        const oldRow = await User.findOne({ where: { numeroH: oldNumeroH }, transaction: t });
        const allowed = Object.keys(User.rawAttributes).filter((k) => !['numeroH', 'password', 'role', 'isAdmin', 'tel1', 'isActive', 'isVerified', 'type', 'createdAt', 'updatedAt'].includes(k));
        const updates = {};
        for (const k of allowed) if (profil[k] !== undefined) updates[k] = profil[k];
        // E-mail : modifié seulement s'il est fourni et non vide — sinon on garde
        // celui déjà enregistré sur le compte provisoire (jamais effacé).
        if (typeof updates.email === 'string' && updates.email.trim()) updates.email = updates.email.trim();
        else delete updates.email;
        const base = oldRow.get({ plain: true });
        // Libère téléphone / email (colonnes uniques) sur l'ancien compte
        await User.sequelize.query('UPDATE users SET tel1 = NULL, email = NULL WHERE numero_h = :ancien',
          { replacements: { ancien: oldNumeroH }, transaction: t });
        await User.create({ ...base, ...updates, numeroH: newNumeroH }, { transaction: t });

        // Remplacer l'identifiant provisoire dans toutes les colonnes « numero_h » des autres tables
        const cols = await User.sequelize.query(
          // colonnes nommées « …numero_h… » + toute colonne ayant une clé étrangère vers users
          // + colonnes d'identifiant au nom différent (demandes d'amitié from_user/to_user,
          //   created_by…) : un TMP-… est unique, le remplacer ne touche que ce compte.
          `SELECT table_name, column_name FROM information_schema.columns
           WHERE table_schema = 'public'
             AND (column_name ILIKE '%numero_h%' OR column_name ILIKE '%numeroh%'
                  OR column_name IN ('from_user', 'to_user', 'created_by', 'approved_by', 'granted_by',
                                     'performed_by', 'uploaded_by', 'recipient', 'recipient_id', 'sender_id', 'shared_from'))
             AND data_type IN ('character varying', 'text') AND table_name <> 'users'
           UNION
           SELECT kcu.table_name, kcu.column_name
           FROM information_schema.referential_constraints rc
           JOIN information_schema.key_column_usage kcu
             ON kcu.constraint_name = rc.constraint_name AND kcu.constraint_schema = rc.constraint_schema
           JOIN information_schema.constraint_column_usage ccu
             ON ccu.constraint_name = rc.unique_constraint_name AND ccu.constraint_schema = rc.unique_constraint_schema
           WHERE ccu.table_name = 'users' AND kcu.table_schema = 'public' AND kcu.table_name <> 'users'`,
          { type: 'SELECT', transaction: t }
        );
        for (const c of cols) {
          await User.sequelize.query(
            `UPDATE "${c.table_name}" SET "${c.column_name}" = :nouveau WHERE "${c.column_name}" = :ancien`,
            { replacements: { nouveau: newNumeroH, ancien: oldNumeroH }, transaction: t }
          );
        }
        await User.destroy({ where: { numeroH: oldNumeroH }, transaction: t });
        // Les sessions ouvertes ailleurs avec l'ancien identifiant suivent le vrai NuméroH
        await ensureNumeroHAliasTable(t);
        await User.sequelize.query(
          `INSERT INTO numero_h_aliases (ancien, nouveau) VALUES (:ancien, :nouveau)
           ON CONFLICT (ancien) DO UPDATE SET nouveau = EXCLUDED.nouveau`,
          { replacements: { ancien: oldNumeroH, nouveau: newNumeroH }, transaction: t }
        );
        await t.commit();
        return newNumeroH;
      } catch (error) {
        await t.rollback();
        throw error;
      }
    });
  } catch (error) {
    if (error?.name === 'SequelizeUniqueConstraintError' || error?.parent?.code === '23505') {
      const fields = (error.errors || []).map((e) => e.path).join(', ');
      return res.status(409).json({
        success: false,
        message: fields.includes('email') ? 'Cette adresse email est déjà utilisée par un autre compte.' : 'Ces informations sont déjà utilisées par un autre compte.'
      });
    }
    console.error('Erreur complete-profile:', error);
    return res.status(500).json({ success: false, message: 'Erreur serveur lors de la mise à jour du profil.' });
  }

  const updated = await User.findByNumeroH(numeroFinal);
  const user = { ...updated.dataValues };
  delete user.password;
  const token = req.sessionId ? signerJeton(numeroFinal, req.sessionId) : await ouvrirSession(req, numeroFinal);
  res.json({ success: true, message: 'Profil mis à jour', user, token });

  // Comme après une inscription complète
  setImmediate(() => {
    if (updated.numeroHPere || updated.numeroHMere) {
      handleParentConfirmations(updated).catch((err) => console.error('handleParentConfirmations:', err.message));
    }
    createActivityGroupsForUser(updated).catch((err) => console.error('createActivityGroupsForUser:', err.message));
  });
});

// @route   POST /api/auth/login
// @desc    Connexion utilisateur
// @access  Public
// ── Première connexion ────────────────────────────────────────────────────────
// Une personne ajoutée par son téléphone / e-mail (propriétaire créé par l'admin,
// employé, professeur, parent) n'a pas encore de mot de passe : en se connectant
// la première fois avec ce téléphone / cet e-mail, elle choisit le sien.
async function compteAPremiereConnexion(identifiant) {
  const trouve = await trouverPersonne(identifiant);
  if (!trouve.personne) return null;
  const nh = trouve.personne.numero_h;
  if (!isProvisionalNumeroH(nh)) return null;
  await preparerColonnePremiereConnexion();
  const [u] = await User.sequelize.query(
    'SELECT mot_de_passe_a_choisir FROM users WHERE numero_h = :nh LIMIT 1',
    { replacements: { nh }, type: User.sequelize.QueryTypes.SELECT }
  );
  if (!u?.mot_de_passe_a_choisir) return null;
  return (await aEteAjoutee(nh)) ? nh : null;
}

// POST /api/auth/premiere-connexion/verifier { identifiant } → { premiereConnexion }
router.post('/premiere-connexion/verifier', async (req, res) => {
  try {
    res.json({ success: true, premiereConnexion: !!(await compteAPremiereConnexion(req.body?.identifiant)) });
  } catch (e) {
    console.error('première connexion (vérifier):', e);
    res.json({ success: true, premiereConnexion: false });
  }
});

// POST /api/auth/code-premiere-connexion { numeroH, tenantCode } → { code }
// Nouveau code pour une personne ajoutée par CET établissement qui n'a pas
// encore choisi son mot de passe (code perdu). Responsable de l'établissement
// (propriétaire ou co-responsable « tous les droits ») ou administrateur.
router.post('/code-premiere-connexion', authenticate, async (req, res) => {
  try {
    const numeroH = String(req.body?.numeroH || '').trim();
    const tenantCode = String(req.body?.tenantCode || '').trim();
    if (!numeroH || !tenantCode) return res.status(400).json({ success: false, message: 'Personne et établissement requis.' });
    const q = (sql, rep) => User.sequelize.query(sql, { replacements: rep, type: User.sequelize.QueryTypes.SELECT }).catch(() => []);
    if (!estAdminUtilisateur(req.user)) {
      const [proprio] = await q('SELECT 1 FROM management_tenants WHERE tenant_code = :c AND owner_numero_h = :me LIMIT 1', { c: tenantCode, me: req.user.numeroH });
      const [coResp] = proprio ? [true] : await q(`SELECT 1 FROM management_staff_access WHERE tenant_code = :c AND LOWER(numero_h) = LOWER(:me) AND niveau = 'total' AND is_active = true LIMIT 1`, { c: tenantCode, me: req.user.numeroH });
      if (!proprio && !coResp) return res.status(403).json({ success: false, message: "Seul le responsable de l'établissement peut donner un code." });
      const liens = await Promise.all([
        q('SELECT 1 FROM management_staff_access WHERE tenant_code = :c AND LOWER(numero_h) = LOWER(:nh) LIMIT 1', { c: tenantCode, nh: numeroH }),
        q('SELECT 1 FROM school_members WHERE tenant_code = :c AND LOWER(numero_h) = LOWER(:nh) LIMIT 1', { c: tenantCode, nh: numeroH }),
        q('SELECT 1 FROM madrasa_members WHERE tenant_code = :c AND LOWER(numero_h) = LOWER(:nh) LIMIT 1', { c: tenantCode, nh: numeroH }),
        q('SELECT 1 FROM school_staff WHERE tenant_code = :c AND LOWER(TRIM(numero_h)) = LOWER(:nh) LIMIT 1', { c: tenantCode, nh: numeroH }),
        q('SELECT 1 FROM madrasa_staff WHERE tenant_code = :c AND LOWER(TRIM(numero_h)) = LOWER(:nh) LIMIT 1', { c: tenantCode, nh: numeroH }),
      ]);
      if (!liens.some((r) => r.length)) return res.status(404).json({ success: false, message: "Cette personne n'a pas été ajoutée par votre établissement." });
    }
    const code = await donnerCodePremiereConnexion(numeroH);
    if (!code) return res.status(400).json({ success: false, message: 'Cette personne a déjà choisi son mot de passe : elle se connecte normalement.' });
    res.json({ success: true, code });
  } catch (e) {
    console.error('code-premiere-connexion:', e);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// POST /api/auth/premiere-connexion { identifiant, code, password } → connecté
// Le code à 6 chiffres est remis par l'établissement qui a ajouté la personne :
// sans lui, quiconque connaissait le téléphone prenait le compte.
const essaisPremiere = new Map(); // numeroH → { n, t }
router.post('/premiere-connexion', async (req, res) => {
  try {
    const password = String(req.body?.password || '');
    const code = String(req.body?.code || '').replace(/\s+/g, '');
    const refus = refusMotDePasse(password, [req.body?.identifiant]);
    if (refus) return res.status(400).json({ success: false, message: refus });
    const nh = await compteAPremiereConnexion(req.body?.identifiant);
    if (!nh) return res.status(400).json({ success: false, message: 'Ce compte a déjà un mot de passe : connectez-vous normalement.' });
    if (!/^[0-9]{6}$/.test(code)) {
      return res.status(400).json({ success: false, code: 'CODE_REQUIS', message: "Saisissez le code de première connexion (6 chiffres) que l'établissement vous a donné." });
    }
    const essai = essaisPremiere.get(nh);
    const recent = essai && Date.now() - essai.t < 15 * 60 * 1000;
    if (recent && essai.n >= 5) {
      return res.status(429).json({ success: false, message: "Trop d'essais. Réessayez dans 15 minutes, ou demandez un nouveau code à l'établissement." });
    }
    const [ligne] = await User.sequelize.query(
      'SELECT code_premiere_connexion FROM users WHERE numero_h = :nh LIMIT 1',
      { replacements: { nh }, type: User.sequelize.QueryTypes.SELECT }
    );
    const attendu = Buffer.from(String(ligne?.code_premiere_connexion || ''), 'utf8');
    const donne = Buffer.from(empreinteCodePremiereConnexion(nh, code), 'utf8');
    if (!ligne?.code_premiere_connexion || attendu.length !== donne.length || !crypto.timingSafeEqual(attendu, donne)) {
      essaisPremiere.set(nh, { n: (recent ? essai.n : 0) + 1, t: Date.now() });
      return res.status(400).json({ success: false, code: 'CODE_INCORRECT', message: "Code incorrect. Vérifiez le code donné par l'établissement (ou demandez-lui un nouveau code)." });
    }
    essaisPremiere.delete(nh);
    const user = await User.findByPk(nh);
    if (!user) return res.status(404).json({ success: false, message: 'Compte introuvable.' });
    user.password = await bcrypt.hash(password, config.BCRYPT_ROUNDS);
    await user.save();
    // Le code ne sert qu'une fois
    await User.sequelize.query('UPDATE users SET code_premiere_connexion = NULL WHERE numero_h = :nh', { replacements: { nh } }).catch(() => {});
    const donnees = { ...user.dataValues };
    delete donnees.password;
    res.json({ success: true, message: 'Mot de passe enregistré', user: donnees, token: await ouvrirSession(req, nh), profileIncomplete: true });
  } catch (e) {
    console.error('première connexion:', e);
    res.status(500).json({ success: false, message: 'Erreur serveur : réessayez.' });
  }
});

// ─── Double authentification (administrateurs) ─────────────────────────────
const refusDouble = (res, resultat) => (resultat === 'bloque'
  ? res.status(429).json({ success: false, code: 'DOUBLE_AUTH_BLOQUE', message: "Trop d'essais. Réessayez dans 15 minutes." })
  : res.status(401).json({ success: false, code: 'DOUBLE_AUTH_FAUX', message: 'Code incorrect ou déjà utilisé. Attendez le code suivant et réessayez.' }));

const reserveAdmin = (req, res, next) => (estAdminUtilisateur(req.user) ? next()
  : res.status(403).json({ success: false, message: 'Réservé aux administrateurs.' }));

// Chaque changement redemande le mot de passe : une session volée ne suffit pas.
// 400 et non 401 : la session reste bonne, le site ne doit pas déconnecter.
async function motDePasseConfirme(req, res) {
  const n = req.user.numeroH;
  if (doubleAuth.tropDEssais(n)) { refusDouble(res, 'bloque'); return false; }
  if (await bcrypt.compare(String(req.body?.password || ''), req.user.password || '')) return true;
  doubleAuth.noterEchec(n);
  res.status(400).json({ success: false, message: 'Mot de passe incorrect.' });
  return false;
}
async function codeConfirme(req, res) {
  const resultat = await doubleAuth.verifierCode(req.user.numeroH, req.body?.code);
  if (resultat === 'ok') return true;
  if (resultat === 'bloque') refusDouble(res, resultat);
  else res.status(400).json({ success: false, message: 'Code incorrect ou déjà utilisé. Attendez le code suivant et réessayez.' });
  return false;
}
const actionDouble = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    console.error('double authentification:', e);
    if (!res.headersSent) res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
};

// GET /api/auth/double-auth → { disponible, active, codesRestants }
router.get('/double-auth', authenticate, actionDouble(async (req, res) => {
  if (!estAdminUtilisateur(req.user)) return res.json({ success: true, disponible: false, active: false, codesRestants: 0 });
  res.json({ success: true, disponible: true, ...await doubleAuth.etatDoubleAuth(req.user.numeroH) });
}));

// POST /api/auth/double-auth/preparer { password } → { secret, uri }
router.post('/double-auth/preparer', authenticate, reserveAdmin, actionDouble(async (req, res) => {
  if (!(await motDePasseConfirme(req, res))) return;
  const cle = await doubleAuth.preparer(req.user.numeroH);
  if (!cle) return res.status(409).json({ success: false, message: 'La double authentification est déjà active.' });
  res.json({ success: true, ...cle });
}));

// POST /api/auth/double-auth/activer { code } → { codes } (montrés une seule fois)
router.post('/double-auth/activer', authenticate, reserveAdmin, actionDouble(async (req, res) => {
  if ((await doubleAuth.etatDoubleAuth(req.user.numeroH)).active) return res.status(409).json({ success: false, message: 'La double authentification est déjà active.' });
  if (!(await codeConfirme(req, res))) return;
  const codes = await doubleAuth.activerAvecCodes(req.user.numeroH);
  // Un appareil inconnu déjà connecté ne garde pas son accès (après l'activation,
  // qui est déjà enregistrée : les codes doivent être montrés quoi qu'il arrive)
  await fermerAutresSessions(req.user.numeroH, req.sessionId).catch((e) => console.error('double-auth, sessions:', e.message));
  const token = req.sessionId ? signerJeton(req.user.numeroH, req.sessionId) : await ouvrirSession(req, req.user.numeroH);
  res.json({ success: true, codes, token });
}));

// POST /api/auth/double-auth/codes { password, code } → 10 nouveaux codes de secours
router.post('/double-auth/codes', authenticate, reserveAdmin, actionDouble(async (req, res) => {
  if (!(await doubleAuth.etatDoubleAuth(req.user.numeroH)).active) return res.status(409).json({ success: false, message: "La double authentification n'est pas active." });
  if (!(await motDePasseConfirme(req, res)) || !(await codeConfirme(req, res))) return;
  res.json({ success: true, codes: await doubleAuth.activerAvecCodes(req.user.numeroH) });
}));

// POST /api/auth/double-auth/desactiver { password, code }
router.post('/double-auth/desactiver', authenticate, reserveAdmin, actionDouble(async (req, res) => {
  if (!(await doubleAuth.etatDoubleAuth(req.user.numeroH)).active) return res.status(409).json({ success: false, message: "La double authentification n'est pas active." });
  if (!(await motDePasseConfirme(req, res)) || !(await codeConfirme(req, res))) return;
  await doubleAuth.desactiver(req.user.numeroH);
  res.json({ success: true });
}));

router.post('/login', [
  body('numeroH').isString().trim().notEmpty().withMessage('Le NumeroH, téléphone ou email est requis'),
  body('password').isString().notEmpty().withMessage('Le mot de passe est requis')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Données invalides',
        errors: errors.array()
      });
    }

    // Le champ "numeroH" accepte en fait un NuméroH, un numéro de téléphone
    // ou un email — on détecte lequel avant de chercher l'utilisateur.
    const { numeroH, password } = req.body;

    try {
      const rawIdentifiant = numeroH.trim();
      let user = null;

      if (rawIdentifiant.includes('@')) {
        // Connexion par email
        // %, _ et \ pris à la lettre (iLike ne sert qu'à ignorer la casse)
        user = await User.findOne({ where: { email: { [Op.iLike]: rawIdentifiant.replace(/[\\%_]/g, '\\$&') } } });
      } else {
        const digitsOnly = rawIdentifiant.replace(/[^0-9]/g, '');
        const strippedOfPunctuation = rawIdentifiant.replace(/[\s\-().+]/g, '');
        const looksLikePhone = digitsOnly.length >= 6 && digitsOnly === strippedOfPunctuation;
        if (looksLikePhone) {
          // Connexion par téléphone — tolère indicatif pays et formats différents
          // en comparant seulement les 9 derniers chiffres (numéro guinéen).
          try {
            const numeroHParTel = await findNumeroHByPhone(digitsOnly);
            if (numeroHParTel) user = await User.findByNumeroH(numeroHParTel);
          } catch (phoneErr) {
            console.error('Login phone lookup error:', phoneErr.message);
          }
        }
      }

      // Normaliser : espaces + remplacer lettre O par chiffre 0
      const normalizedNumeroH = numeroH
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/O/g, '0')
        .replace(/o/g, '0');

      if (!user) user = await User.findByNumeroH(normalizedNumeroH);

      if (!user && normalizedNumeroH !== numeroH.trim()) {
        const originalTrimmed = numeroH.trim().replace(/\s+/g, ' ');
        user = await User.findByNumeroH(originalTrimmed);
      }

      // Fallback SQL brut si Sequelize ne trouve pas (problème modèle/colonne)
      if (!user) {
        try {
          // type SELECT → la requête renvoie directement le tableau des lignes
          const rows = await User.sequelize.query(
            'SELECT * FROM users WHERE LOWER(numero_h) = LOWER(:n) LIMIT 1',
            { replacements: { n: normalizedNumeroH }, type: 'SELECT' }
          );
          if (rows && rows.length > 0) {
            const r = rows[0];
            user = {
              numeroH: r.numero_h, password: r.password, role: r.role,
              type: r.type, isActive: r.is_active, isVerified: r.is_verified,
              prenom: r.prenom, nomFamille: r.nom_famille, genre: r.genre,
              generation: r.generation, photo: r.photo,
              update: (data) => User.sequelize.query(
                'UPDATE users SET last_login=NOW() WHERE numero_h=:n',
                { replacements: { n: r.numero_h } }
              ).catch(() => {})
            };
          }
        } catch(sqlErr) {
          console.error('Login SQL fallback error:', sqlErr.message);
        }
      }

      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'NuméroH, téléphone, email ou mot de passe incorrect',
        });
      }

      if (user.type === 'defunt' || user.isDeceased) {
        return res.status(403).json({
          success: false,
          message: 'Les décédés n\'ont pas de compte. Leurs informations sont dans l\'arbre généalogique.',
          numeroHExists: false
        });
      }

      const isPasswordValid = await bcrypt.compare(password, user.password || '');
      if (!isPasswordValid) {
        // Même réponse que pour un compte inexistant : on ne révèle pas qui a un compte
        return res.status(401).json({
          success: false,
          message: 'NuméroH, téléphone, email ou mot de passe incorrect',
        });
      }

      if (!user.isActive) {
        return res.status(401).json({
          success: false,
          message: 'Compte désactivé'
        });
      }

      // Administrateur avec la double authentification : le mot de passe seul n'ouvre rien
      if (estAdminUtilisateur(user) && (await doubleAuth.etatDoubleAuth(user.numeroH)).active) {
        if (!req.body.codeDouble) {
          return res.json({ success: false, code: 'DOUBLE_AUTH', message: 'Saisissez le code à 6 chiffres de votre application, ou un code de secours.' });
        }
        const resultat = await doubleAuth.verifierCode(user.numeroH, req.body.codeDouble);
        if (resultat !== 'ok') return refusDouble(res, resultat);
      }

      // Mise à jour lastLogin en arrière-plan, sans bloquer la réponse
      user.update({ lastLogin: new Date() }).catch(() => {});

      const token = await ouvrirSession(req, user.numeroH);

      const userWithoutPassword = { ...user.dataValues };
      delete userWithoutPassword.password;

      res.json({
        success: true,
        message: 'Connexion réussie',
        user: userWithoutPassword,
        token
      });

    } catch (dbError) {
      console.error('❌ Erreur base de données lors de la connexion:', dbError);
      return res.status(500).json({
        success: false,
        message: 'La base de données est indisponible. Connexion impossible pour le moment. Veuillez réessayer plus tard.'
      });
    }

  } catch (error) {
    console.error('💥 Erreur lors de la connexion:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la connexion'
    });
  }
});


// ─── Mot de passe oublié : protections ─────────────────────────────────────
// Empreinte secrète du code (HMAC avec la clé du serveur) : le code lui-même
// n'est jamais renvoyé au navigateur.
function empreinteCode(numeroH, jti, code) {
  return crypto.createHmac('sha256', config.JWT_SECRET).update(`${numeroH}|${jti}|${code}`).digest('hex');
}
// Version du mot de passe actuel : le jeton de réinitialisation n'est valable
// que tant que le mot de passe n'a pas changé (il ne sert donc qu'une fois).
// (Avant : basé sur user.updatedAt, toujours vide ici → la réinitialisation
// échouait toujours avec « lien déjà utilisé ».)
function versionMotDePasse(user) {
  return crypto.createHmac('sha256', config.JWT_SECRET).update(`pwv|${user.password || ''}`).digest('hex').slice(0, 24);
}
const demandesRecuperation = new Map(); // numeroH → heure de la dernière demande
const essaisCode = new Map();           // jti → { n: nombre d'essais, t: heure }
const codesParCompte = new Map();       // numeroH → heures des derniers codes envoyés
setInterval(() => {
  const limite = Date.now() - 15 * 60 * 1000; // un code expire après 10 min
  for (const [k, t] of demandesRecuperation) if (t < limite) demandesRecuperation.delete(k);
  for (const [k, v] of essaisCode) if (v.t < limite) essaisCode.delete(k);
  for (const [k, l] of codesParCompte) if (!l.some((t) => t > Date.now() - 60 * 60 * 1000)) codesParCompte.delete(k);
  for (const [k, v] of essaisPremiere) if (v.t < limite) essaisPremiere.delete(k);
}, 10 * 60 * 1000).unref();

// @route   POST /api/auth/forgot-password/verify
// @desc    Vérifier l'identité : NumeroH obligatoire, NumeroH parent et code arbre facultatifs
// @access  Public
router.post('/forgot-password/verify', [
  body('numeroH').trim().notEmpty().withMessage('Le NumeroH, le téléphone ou l\'email est requis')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Données invalides', errors: errors.array() });
    }
    const { numeroH, parentNumeroH, familyCode } = req.body;
    // Comme pour la connexion : NuméroH, numéro de téléphone ou email
    const identifiant = String(numeroH).trim();
    const digitsOnly = identifiant.replace(/[^0-9]/g, '');
    let user = null;
    if (identifiant.includes('@')) {
      user = await User.findOne({ where: { email: { [Op.iLike]: identifiant } } });
    } else if (digitsOnly.length >= 6 && digitsOnly === identifiant.replace(/[\s\-().+]/g, '')) {
      const n = await findNumeroHByPhone(digitsOnly);
      if (n) user = await User.findByNumeroH(n);
    }
    const normalizedNumeroH = user ? user.numeroH : normalizeNumeroH(identifiant);
    if (!user) user = await User.findByNumeroH(normalizedNumeroH);
    if (!user) {
      return res.status(400).json({ success: false, message: 'Compte introuvable. Vérifiez votre NuméroH, téléphone ou email.' });
    }
    // Récupération réservée à un compte complet : profil à jour ET email.
    // Le numéro de téléphone seul ne permet jamais de récupérer un compte.
    if (isProvisionalNumeroH(user.numeroH)) {
      return res.status(400).json({
        success: false,
        noEmail: true,
        message: "Ce compte n'a pas encore été mis à jour : il ne peut pas être récupéré. " +
          "Le numéro de téléphone seul ne permet pas de récupérer un compte ; il faut un profil à jour avec une adresse email."
      });
    }
    // Le code de récupération est envoyé par email : sans email, pas de récupération
    if (!user.email) {
      return res.status(400).json({
        success: false,
        noEmail: true,
        message: "Ce compte n'a pas d'adresse email : le mot de passe ne peut pas être récupéré. " +
          "Le numéro de téléphone seul ne permet pas de récupérer un compte. Une fois reconnecté, ajoutez un email dans votre profil."
      });
    }
    if (user.type === 'defunt' || user.isDeceased) {
      return res.status(403).json({ success: false, message: 'Ce compte ne peut pas réinitialiser un mot de passe.' });
    }
    if (!MASTER_ADMIN_NUMEROS.includes(user.numeroH) && isReservedGeneration(user.generation)) {
      return res.status(400).json({ success: false, message: 'Ce numéro est impossible. Notre plateforme existe depuis 2025, aucun vivant ne peut avoir ce numéro.' });
    }

    // Vérification parent (facultative — si fournie, elle doit correspondre)
    if (parentNumeroH && parentNumeroH.trim()) {
      const normalizedParent = normalizeNumeroH(parentNumeroH);
      const pereNorm = user.numeroHPere ? normalizeNumeroH(user.numeroHPere) : '';
      const mereNorm = user.numeroHMere ? normalizeNumeroH(user.numeroHMere) : '';
      const parentMatch = (pereNorm && pereNorm === normalizedParent) || (mereNorm && mereNorm === normalizedParent);
      if (!parentMatch) {
        return res.status(400).json({ success: false, message: 'Le NumeroH du parent ne correspond pas.' });
      }
    }

    // Vérification arbre familial (facultative — si fournie, elle doit correspondre)
    if (familyCode && familyCode.trim()) {
      const codeStr = String(familyCode).trim().toUpperCase();
      const { Op } = await import('sequelize');
      const familyTree = await FamilyTree.findOne({
        where: { familyCode: { [Op.iLike]: codeStr } }
      });
      if (!familyTree) {
        return res.status(400).json({ success: false, message: 'Code de l\'arbre familial introuvable.' });
      }
      const treeMembers = familyTree.members || [];
      const userInTree = treeMembers.includes(normalizedNumeroH) ||
                         treeMembers.includes(user.numeroH) ||
                         familyTree.rootMember === user.numeroH;
      if (!userInTree) {
        return res.status(400).json({ success: false, message: 'Vous n\'appartenez pas à cet arbre familial.' });
      }
    }

    // Un code par minute au plus, et 5 codes par heure au plus pour un même compte.
    // Avant, un nouveau code chaque minute donnait 5 essais de plus à chaque fois
    // (environ 7 000 essais par jour) et remplissait la boîte mail de la personne.
    const derniereDemande = demandesRecuperation.get(user.numeroH) || 0;
    if (Date.now() - derniereDemande < 60 * 1000) {
      return res.status(429).json({ success: false, message: 'Un code vient d\'être envoyé. Attendez une minute avant d\'en demander un nouveau.' });
    }
    const heure = Date.now() - 60 * 60 * 1000;
    const recents = (codesParCompte.get(user.numeroH) || []).filter((t) => t > heure);
    if (recents.length >= 5) {
      return res.status(429).json({ success: false, message: 'Trop de codes demandés pour ce compte. Réessayez dans une heure.' });
    }
    codesParCompte.set(user.numeroH, [...recents, Date.now()]);
    demandesRecuperation.set(user.numeroH, Date.now());

    // Code à 6 chiffres (tirage cryptographique)
    const otpCode = String(crypto.randomInt(100000, 1000000));

    // Le jeton renvoyé au navigateur ne contient JAMAIS le code (un JWT se lit
    // sans clé) : seulement son empreinte secrète, vérifiable par le serveur seul.
    const jti = crypto.randomBytes(12).toString('hex');
    const otpToken = jwt.sign(
      { numeroH: user.numeroH, purpose: 'forgot_password_otp', jti, h: empreinteCode(user.numeroH, jti, otpCode) },
      config.JWT_SECRET,
      { expiresIn: '10m' }
    );

    // Envoi du code par email si l'utilisateur a une adresse email — on attend le
    // résultat réel avant de répondre, pour ne jamais annoncer "envoyé" à tort.
    let emailSent = false;
    let maskedEmail = null;
    if (user.email) {
      maskedEmail = maskEmail(user.email);
      const fullName = `${user.prenom || ''} ${user.nomFamille || ''}`.trim() || user.numeroH;
      emailSent = await sendPasswordOtpEmail({
        to: user.email,
        toName: fullName,
        code: otpCode,
      }).catch(err => { console.error('sendPasswordOtpEmail:', err.message); return false; });
    }

    res.json({ success: true, otpToken, emailSent, maskedEmail });
  } catch (err) {
    console.error('forgot-password/verify:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   POST /api/auth/forgot-password/verify-code
// @desc    Vérifier le code OTP envoyé par email → retourne le token de réinitialisation
// @access  Public
router.post('/forgot-password/verify-code', [
  body('otpToken').notEmpty().withMessage('Token OTP requis'),
  body('code').trim().isLength({ min: 6, max: 6 }).withMessage('Code à 6 chiffres requis')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Données invalides', errors: errors.array() });
    }
    const { otpToken, code } = req.body;
    let payload;
    try {
      payload = jwt.verify(otpToken, config.JWT_SECRET, { algorithms: ['HS256'] });
    } catch (e) {
      return res.status(400).json({ success: false, message: 'Code expiré. Recommencez la procédure.' });
    }
    if (payload.purpose !== 'forgot_password_otp' || !payload.numeroH || !payload.jti || !payload.h) {
      return res.status(400).json({ success: false, message: 'Code expiré. Recommencez la procédure.' });
    }
    // 5 essais au plus par code : impossible de deviner le code en essayant tout
    const essais = (essaisCode.get(payload.jti)?.n || 0) + 1;
    essaisCode.set(payload.jti, { n: essais, t: Date.now() });
    if (essais > 5) {
      return res.status(429).json({ success: false, message: 'Trop d\'essais. Recommencez la procédure pour recevoir un nouveau code.' });
    }
    const attendu = Buffer.from(payload.h, 'hex');
    const donne = Buffer.from(empreinteCode(payload.numeroH, payload.jti, String(code).trim()), 'hex');
    if (attendu.length !== donne.length || !crypto.timingSafeEqual(attendu, donne)) {
      return res.status(400).json({ success: false, message: `Code incorrect. Vérifiez le code reçu par email (${5 - essais} essai(s) restant(s)).` });
    }
    essaisCode.set(payload.jti, { n: 99, t: Date.now() }); // un code ne sert qu'une fois
    // Compte de consultation (ancien administrateur) : son mot de passe ne se change pas
    if (estAncienAdmin(payload.numeroH)) {
      return res.status(403).json({ success: false, message: 'Ce compte est un compte de consultation : il ne peut pas être modifié.' });
    }
    const user = await User.findByNumeroH(payload.numeroH);
    if (!user) {
      return res.status(400).json({ success: false, message: 'Compte introuvable.' });
    }
    // Code correct → générer le token de réinitialisation, lié à l'état actuel du
    // compte (pwv) pour qu'il devienne invalide dès qu'il a servi une fois.
    const resetToken = jwt.sign(
      { numeroH: payload.numeroH, purpose: 'forgot_password', pwv: versionMotDePasse(user) },
      config.JWT_SECRET,
      { expiresIn: '15m' }
    );
    res.json({ success: true, token: resetToken });
  } catch (err) {
    console.error('forgot-password/verify-code:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   POST /api/auth/forgot-password/reset
// @desc    Réinitialiser le mot de passe avec le token obtenu après vérification
// @access  Public
router.post('/forgot-password/reset', [
  body('token').notEmpty().withMessage('Token requis'),
  body('newPassword').isString().withMessage('Nouveau mot de passe requis')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Données invalides', errors: errors.array() });
    }
    const { token, newPassword } = req.body;
    let payload;
    try {
      payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
    } catch (e) {
      return res.status(400).json({ success: false, message: 'Lien expiré ou invalide. Recommencez la procédure « Mot de passe oublié ».' });
    }
    if (payload.purpose !== 'forgot_password' || !payload.numeroH) {
      return res.status(400).json({ success: false, message: 'Token invalide.' });
    }
    if (estAncienAdmin(payload.numeroH)) {
      return res.status(403).json({ success: false, message: 'Ce compte est un compte de consultation : il ne peut pas être modifié.' });
    }

    const user = await User.findByNumeroH(payload.numeroH);
    if (!user) {
      return res.status(400).json({ success: false, message: 'Compte introuvable.' });
    }
    // Le lien/token n'est valable qu'une seule fois : s'il a déjà servi (le compte a
    // changé depuis), on le refuse même s'il n'a pas encore expiré.
    if (payload.pwv !== versionMotDePasse(user)) {
      return res.status(400).json({ success: false, message: 'Ce lien a déjà été utilisé. Recommencez la procédure « Mot de passe oublié ».' });
    }
    const refus = refusMotDePasse(newPassword, [user.tel1, user.email, user.prenom, user.nomFamille, user.numeroH]);
    if (refus) return res.status(400).json({ success: false, message: refus });
    user.password = await bcrypt.hash(newPassword, config.BCRYPT_ROUNDS);
    await user.save();
    // Mot de passe oublié (peut-être volé) : tous les appareils sont déconnectés
    await fermerAutresSessions(user.numeroH);
    res.json({ success: true, message: 'Mot de passe modifié. Vous pouvez vous connecter.' });
  } catch (err) {
    console.error('forgot-password/reset:', err);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// @route   GET /api/auth/last-numero
// @desc    Récupérer le dernier numéro utilisé pour un préfixe donné
// @access  Public
router.get('/last-numero', async (req, res) => {
  try {
    const { prefix } = req.query;
    
    if (!prefix) {
      return res.status(400).json({
        success: false,
        message: 'Le préfixe est requis'
      });
    }
    
    try {
      // Même calcul que l'inscription (« préfixe 12 » → 11 déjà attribués)
      const prochain = await prochainNumeroH(User.sequelize, String(prefix));
      const maxNumber = Number(prochain.slice(prochain.lastIndexOf(' ') + 1)) - 1;

      res.json({
        success: true,
        lastNumber: maxNumber,
        prefix: prefix
      });
      
    } catch (dbError) {
      console.warn('⚠️ Base de données indisponible pour last-numero:', dbError.message);
      // Retourner 0 si la base n'est pas disponible
      res.json({
        success: true,
        lastNumber: 0,
        prefix: prefix
      });
    }
  } catch (error) {
    console.error('Erreur récupération dernier numéro:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur'
    });
  }
});

// @route   GET /api/auth/me
// @desc    Obtenir les informations complètes de l'utilisateur connecté (rafraîchit la session)
// @access  Private
router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await User.findByNumeroH(req.user.numeroH);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
    }
    const userWithoutPassword = { ...user.dataValues };
    delete userWithoutPassword.password;
    // Renouvelle le token à chaque visite pour maintenir la session active.
    // Même appareil = même session ; une ancienne connexion (d'avant la liste des
    // appareils) y est inscrite à cette occasion.
    const newToken = req.sessionId
      ? signerJeton(user.numeroH, req.sessionId)
      : await ouvrirSession(req, user.numeroH);
    res.json({ success: true, user: userWithoutPassword, token: newToken });
  } catch (error) {
    console.error('Erreur GET /auth/me:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/auth/logout
// @desc    Déconnexion utilisateur
// @access  Private
router.post('/logout', async (req, res) => {
  // La session de cet appareil est fermée en base (si le jeton est lisible)
  try {
    const auth = String(req.headers.authorization || '');
    const decoded = auth.startsWith('Bearer ') ? jwt.verify(auth.slice(7).trim(), config.JWT_SECRET, { algorithms: ['HS256'] }) : null;
    if (decoded?.sid && decoded?.numeroH) {
      const user = await findUserFollowingAlias(decoded.numeroH);
      if (user) await fermerSession(user.numeroH, decoded.sid);
    }
  } catch { /* jeton expiré ou illisible : rien à fermer */ }
  res.json({
    success: true,
    message: 'Déconnexion réussie'
  });
});

// @route   GET /api/auth/sessions
// @desc    Appareils connectés à mon compte (celui-ci est marqué « actuel »)
// @access  Private
router.get('/sessions', authenticate, async (req, res) => {
  try {
    const sessions = await listerSessions(req.user.numeroH);
    res.json({
      success: true,
      // Ancienne connexion pas encore inscrite : elle le sera à la prochaine visite
      appareilActuelInscrit: !!req.sessionId,
      sessions: sessions.map((s) => ({
        id: s.id,
        appareil: s.appareil,
        connecteLe: s.cree_le,
        derniereActivite: s.derniere_activite,
        actuel: s.id === req.sessionId,
      })),
    });
  } catch (error) {
    console.error('Erreur GET /auth/sessions:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   DELETE /api/auth/sessions/:id
// @desc    Déconnecter un de mes appareils à distance
// @access  Private
router.delete('/sessions/:id', authenticate, async (req, res) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Appareil introuvable.' });
    }
    const ferme = await fermerSession(req.user.numeroH, req.params.id);
    if (!ferme) return res.status(404).json({ success: false, message: 'Appareil introuvable ou déjà déconnecté.' });
    res.json({ success: true, message: 'Appareil déconnecté.', actuel: req.params.id === req.sessionId });
  } catch (error) {
    console.error('Erreur DELETE /auth/sessions:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   POST /api/auth/sessions/deconnecter-autres
// @desc    Déconnecter tous mes autres appareils (téléphone perdu, prêté…)
// @access  Private
router.post('/sessions/deconnecter-autres', authenticate, async (req, res) => {
  try {
    const numeroH = req.user.numeroH;
    const nombre = await fermerAutresSessions(numeroH, req.sessionId);
    // Les connexions d'avant la liste des appareils sont aussi refusées désormais
    // (à la seconde près, comme la date d'émission d'un jeton)…
    const depuis = new Date(Math.floor(Date.now() / 1000) * 1000);
    await User.sequelize.query('UPDATE users SET sessions_valides_depuis = :depuis WHERE numero_h = :nh',
      { replacements: { depuis, nh: numeroH } });
    // …et cet appareil-ci reçoit un jeton neuf pour rester connecté
    const token = req.sessionId ? signerJeton(numeroH, req.sessionId) : await ouvrirSession(req, numeroH);
    res.json({ success: true, message: 'Tous vos autres appareils ont été déconnectés.', nombre, token });
  } catch (error) {
    console.error('Erreur POST /auth/sessions/deconnecter-autres:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/auth/profile
// @desc    Mettre à jour le profil utilisateur
// @access  Private
router.put('/profile', authenticate, async (req, res) => {
  try {
    const { numeroH } = req.body;
    
    if (!numeroH) {
      return res.status(400).json({
        success: false,
        message: 'NumeroH requis'
      });
    }

    if (!peutModifierProfil(req, numeroH)) return refusModification(res);
    const user = await User.findByNumeroH(numeroH);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }

    // Mettre à jour les champs autorisés
    const allowedFields = [
      'prenom', 'nomFamille', 'email', 'tel1', 'genre',
      'dateNaissance', 'age', 'generation', 'ethnie', 'regionOrigine', 'pays',
      'nationalite', 'religion', 'preuve', 'prenomPere', 'famillePere', 'numeroHPere',
      'prenomMere', 'familleMere', 'numeroHMere', 'treeVisibility',
      'activite1', 'activite2', 'activite3', 'specialite', 'statutMatrimonial',
      'lieu1', 'lieu2', 'lieu3', 'languesAutre', 'handicap',
      'prefecture', 'sousPrefecture'
    ];
    // Noms envoyés par le formulaire → vraies colonnes du modèle User
    const alias = { region: 'regionOrigine', telephone: 'tel1', nomFamillePere: 'famillePere', nomFamilleMere: 'familleMere' };
    
    const updates = {};
    const champsIgnores = [];
    Object.keys(req.body).forEach((cle) => {
      if (cle === 'numeroH' || cle === 'motDePasseActuel' || req.body[cle] === undefined) return;
      const champ = alias[cle] || cle;
      if (!allowedFields.includes(champ) || !User.rawAttributes[champ]) {
        champsIgnores.push(cle);
        return;
      }
      // Le nom réel de la colonne l'emporte sur son alias s'ils sont envoyés tous les deux
      if (alias[cle] && req.body[champ] !== undefined) return;
      updates[champ] = req.body[cle];
    });

    // Une adresse e-mail = un seul compte : message clair au lieu d'une erreur serveur
    if (updates.email !== undefined) {
      const email = String(updates.email || '').trim();
      updates.email = email || null;
      // Changer l'e-mail (qui sert à récupérer le compte) demande le mot de passe :
      // sinon un téléphone volé ou une session volée suffisait pour mettre son
      // propre e-mail puis prendre le compte avec « Mot de passe oublié ».
      // Un administrateur qui corrige le profil d'un autre n'en a pas besoin.
      const emailChange = (email || '').toLowerCase() !== String(user.email || '').trim().toLowerCase();
      const parSoiMeme = String(req.user.numeroH).toLowerCase() === String(user.numeroH).toLowerCase();
      if (emailChange && parSoiMeme) {
        const mdp = String(req.body.motDePasseActuel || '');
        if (!mdp || !user.password || !(await bcrypt.compare(mdp, user.password))) {
          return res.status(403).json({
            success: false,
            code: 'MOT_DE_PASSE_REQUIS',
            message: "Mot de passe incorrect : il est obligatoire pour changer d'adresse e-mail."
          });
        }
      }
      if (email) {
        const autre = await User.findOne({ where: { email: { [Op.iLike]: email.replace(/[\\%_]/g, '\\$&') }, numeroH: { [Op.ne]: user.numeroH } } });
        if (autre) {
          return res.status(409).json({ success: false, message: 'Cette adresse email est déjà associée à un autre compte.' });
        }
      }
    }

    // Un numéro de téléphone = un seul compte (même écrit autrement)
    const nouveauTel = String(updates.tel1 || updates.telephone || '').replace(/[^0-9]/g, '');
    if (nouveauTel.length >= 6) {
      const titulaire = await findNumeroHByPhone(nouveauTel);
      if (titulaire && titulaire !== user.numeroH) {
        return res.status(409).json({ success: false, message: 'Ce numéro de téléphone est déjà associé à un autre compte.' });
      }
    }

    // Générations G0–G90 réservées : refusées ici comme à l'inscription
    if ('generation' in updates && !MASTER_ADMIN_NUMEROS.includes(user.numeroH)
        && isReservedGeneration(updates.generation) && updates.generation !== user.generation) {
      return res.status(400).json({ success: false, message: 'Ce numéro est impossible. Notre plateforme existe depuis 2025, aucun vivant ne peut avoir ce numéro.' });
    }

    // Activité bloquée par l'administrateur (ex. faux « Président ») : refusée
    if (['activite1', 'activite2', 'activite3'].some((c) => c in updates)) {
      const bloquee = await premiereActiviteBloquee(user.numeroH, [updates.activite1, updates.activite2, updates.activite3]);
      if (bloquee) return res.status(403).json({ success: false, message: messageActiviteBloquee(bloquee) });
    }

    // Parents réellement changés (le formulaire renvoie souvent tous les champs)
    const memeNumero = (a, b) => normalizeNumeroH(a || '') === normalizeNumeroH(b || '');
    const parentsChanges = ('numeroHPere' in updates && !memeNumero(updates.numeroHPere, user.numeroHPere))
      || ('numeroHMere' in updates && !memeNumero(updates.numeroHMere, user.numeroHMere));

    await user.update(updates);

    // Parents renseignés/corrigés depuis le profil : même règle qu'à l'inscription.
    // Un parent vivant doit CONFIRMER avant que la personne entre dans son arbre
    // (avant, déclarer n'importe quel NuméroH comme père suffisait pour entrer dans
    // l'arbre d'une autre famille, lire ses messages et gérer son Moftal Pay).
    if (parentsChanges) {
      try {
        await handleParentConfirmations(user);
      } catch (treeErr) {
        console.error('Confirmation des parents (profil):', treeErr.message);
      }
    }

    const userWithoutPassword = { ...user.dataValues };
    delete userWithoutPassword.password;

    // Ne jamais annoncer comme enregistré un champ qui ne l'a pas été
    res.json({
      success: true,
      message: champsIgnores.length
        ? `Profil mis à jour, sauf : ${champsIgnores.join(', ')} (non enregistrable)`
        : 'Profil mis à jour avec succès',
      champsIgnores,
      user: userWithoutPassword
    });
  } catch (error) {
    console.error('Erreur lors de la mise à jour du profil:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la mise à jour du profil'
    });
  }
});

// @route   POST /api/auth/profile/photo
// @desc    Mettre à jour la photo de profil
// @access  Private
router.post('/profile/photo', authenticate, (req, res) => {
  // Wrapper multer pour attraper ses erreurs et renvoyer du JSON propre
  upload.single('photo')(req, res, async (multerErr) => {
    if (multerErr) {
      console.error('Erreur multer upload photo:', multerErr);
      return res.status(400).json({
        success: false,
        message: multerErr.message || 'Erreur lors de l\'upload du fichier'
      });
    }

    try {
      const { numeroH } = req.body;

      if (!numeroH) {
        return res.status(400).json({
          success: false,
          message: 'NumeroH requis'
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'Aucun fichier fourni'
        });
      }

      if (!peutModifierProfil(req, numeroH)) return refusModification(res);
      const user = await User.findByNumeroH(numeroH);

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'Utilisateur non trouvé'
        });
      }

      const photoUrl = await enregistrerEnBase(req.file, { proprietaire: numeroH, usage: 'photo-profil' });

      await user.update({ photo: photoUrl });

      const userWithoutPassword = { ...user.dataValues };
      delete userWithoutPassword.password;

      res.json({
        success: true,
        message: 'Photo de profil mise à jour avec succès',
        photoUrl,
        user: userWithoutPassword
      });
    } catch (error) {
      console.error('Erreur lors de la mise à jour de la photo:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la mise à jour de la photo'
      });
    }
  });
});

// @route   POST /api/auth/profile/vitrine-photo1
// @route   POST /api/auth/profile/vitrine-photo2
// @desc    Mettre à jour l'une des 2 photos de la vitrine de profil (badge)
// @access  Private
function registerVitrinePhotoRoute(slot) {
  router.post(`/profile/vitrine-${slot}`, authenticate, (req, res) => {
    upload.single('photo')(req, res, async (multerErr) => {
      if (multerErr) {
        return res.status(400).json({ success: false, message: multerErr.message || 'Erreur lors de l\'upload du fichier' });
      }
      try {
        const { numeroH } = req.body;
        if (!numeroH) return res.status(400).json({ success: false, message: 'NumeroH requis' });
        if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });
        if (!peutModifierProfil(req, numeroH)) return refusModification(res);

        const user = await User.findByNumeroH(numeroH);
        if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });

        const photoUrl = await enregistrerEnBase(req.file, { proprietaire: numeroH, usage: `vitrine-${slot}` });
        const field = slot === 'photo1' ? 'vitrinePhoto1' : 'vitrinePhoto2';
        await user.update({ [field]: photoUrl });

        const userWithoutPassword = { ...user.dataValues };
        delete userWithoutPassword.password;

        res.json({ success: true, message: 'Photo de vitrine mise à jour avec succès', photoUrl, user: userWithoutPassword });
      } catch (error) {
        console.error('Erreur lors de la mise à jour de la photo de vitrine:', error);
        res.status(500).json({ success: false, message: 'Erreur serveur lors de la mise à jour de la photo de vitrine' });
      }
    });
  });
}
registerVitrinePhotoRoute('photo1');
registerVitrinePhotoRoute('photo2');

// @route   POST /api/auth/profile/vitrine-video
// @desc    Mettre à jour la courte vidéo (5s max, vérifié côté client) de la vitrine de profil
// @access  Private
router.post('/profile/vitrine-video', authenticate, (req, res) => {
  upload.single('video')(req, res, async (multerErr) => {
    if (multerErr) {
      return res.status(400).json({ success: false, message: multerErr.message || 'Erreur upload vidéo' });
    }
    try {
      const { numeroH } = req.body;
      if (!numeroH) return res.status(400).json({ success: false, message: 'NumeroH requis' });
      if (!req.file) return res.status(400).json({ success: false, message: 'Aucun fichier fourni' });

      if (!peutModifierProfil(req, numeroH)) return refusModification(res);
      const user = await User.findByNumeroH(numeroH);
      if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });

      const videoUrl = await urlDurable(req.file, 'vitrines');
      await user.update({ vitrineVideo: videoUrl });

      const userWithoutPassword = { ...user.dataValues };
      delete userWithoutPassword.password;

      res.json({ success: true, message: 'Vidéo de vitrine mise à jour avec succès', videoUrl, user: userWithoutPassword });
    } catch (error) {
      console.error('Erreur upload vidéo de vitrine:', error);
      res.status(500).json({ success: false, message: 'Erreur serveur lors de la mise à jour de la vidéo de vitrine' });
    }
  });
});

// Favoris de la page Services : enregistrés en base pour la personne (plus
// seulement dans le téléphone) — ils la suivent sur tous ses appareils.
const MAX_FAVORIS_SERVICES = 4;
let colonneFavorisPrete = null;
const preparerColonneFavoris = () => {
  if (!colonneFavorisPrete) {
    colonneFavorisPrete = User.sequelize.query(
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS favoris_services JSONB'
    ).catch((e) => { colonneFavorisPrete = null; throw e; });
  }
  return colonneFavorisPrete;
};

// @route   GET /api/auth/me/favoris-services
// @access  Private
router.get('/me/favoris-services', authenticate, async (req, res) => {
  try {
    await preparerColonneFavoris();
    const [ligne] = await User.sequelize.query(
      'SELECT favoris_services FROM users WHERE numero_h = :nh',
      { replacements: { nh: req.user.numeroH }, type: 'SELECT' }
    );
    const favoris = Array.isArray(ligne?.favoris_services) ? ligne.favoris_services : null;
    // null = jamais enregistrés (le téléphone peut envoyer ceux qu'il gardait)
    res.json({ success: true, favoris });
  } catch (error) {
    console.error('Erreur GET favoris-services:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/auth/me/favoris-services
// @access  Private
router.put('/me/favoris-services', authenticate, async (req, res) => {
  try {
    const liste = req.body?.favoris;
    if (!Array.isArray(liste) || liste.length > MAX_FAVORIS_SERVICES
        || !liste.every((f) => typeof f === 'string' && /^\/[\w\-/]{0,99}$/.test(f))) {
      return res.status(400).json({ success: false, message: `Choisissez au plus ${MAX_FAVORIS_SERVICES} services.` });
    }
    const favoris = [...new Set(liste)];
    await preparerColonneFavoris();
    await User.sequelize.query(
      'UPDATE users SET favoris_services = CAST(:favoris AS JSONB) WHERE numero_h = :nh',
      { replacements: { favoris: JSON.stringify(favoris), nh: req.user.numeroH } }
    );
    res.json({ success: true, favoris });
  } catch (error) {
    console.error('Erreur PUT favoris-services:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/auth/me/visibility
// @desc    Définir ce que les autres voient de moi dans l'arbre (name_only | name_photo | name_photo_numeroH)
// @access  Private
router.put('/me/visibility', authenticate, async (req, res) => {
  try {
    const { treeVisibility } = req.body;
    const allowed = ['name_only', 'name_photo', 'name_photo_numeroH'];
    if (!treeVisibility || !allowed.includes(treeVisibility)) {
      return res.status(400).json({
        success: false,
        message: 'treeVisibility requis : name_only, name_photo ou name_photo_numeroH'
      });
    }
    const user = await User.findByNumeroH(req.user.numeroH);
    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
    await user.update({ treeVisibility });
    const out = { ...user.dataValues };
    delete out.password;
    res.json({ success: true, user: out, message: 'Visibilité mise à jour' });
  } catch (error) {
    console.error('Erreur mise à jour visibilité:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   GET /api/auth/me/tree-hidden
// @desc    Liste des numeroH masqués dans mon arbre (je ne les vois plus)
// @access  Private
router.get('/me/tree-hidden', authenticate, async (req, res) => {
  try {
    const user = await User.findByNumeroH(req.user.numeroH);
    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
    const list = Array.isArray(user.treeHidden) ? user.treeHidden : [];
    res.json({ success: true, treeHidden: list });
  } catch (error) {
    console.error('Erreur GET tree-hidden:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/auth/me/tree-hidden
// @desc    Mettre à jour la liste des personnes masquées dans mon arbre
// @access  Private
router.put('/me/tree-hidden', authenticate, async (req, res) => {
  try {
    const { treeHidden } = req.body;
    const user = await User.findByNumeroH(req.user.numeroH);
    if (!user) return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
    const list = Array.isArray(treeHidden) ? treeHidden.filter(Boolean).map(String) : [];
    await user.update({ treeHidden: list });
    res.json({ success: true, treeHidden: list, message: 'Liste mise à jour' });
  } catch (error) {
    console.error('Erreur PUT tree-hidden:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   PUT /api/auth/change-password
// @desc    Changer son mot de passe depuis son compte (mot de passe actuel requis)
// @access  Private
router.put('/change-password', authenticate, [
  body('currentPassword').notEmpty().withMessage('Mot de passe actuel requis'),
  body('newPassword').isString().withMessage('Nouveau mot de passe requis')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Données invalides', errors: errors.array() });
    }
    const { currentPassword, newPassword } = req.body;

    const user = await User.findByNumeroH(req.user.numeroH);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Utilisateur non trouvé' });
    }

    const passwordMatch = await bcrypt.compare(currentPassword, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ success: false, message: 'Mot de passe actuel incorrect' });
    }

    const refus = refusMotDePasse(newPassword, [user.tel1, user.email, user.prenom, user.nomFamille, user.numeroH]);
    if (refus) return res.status(400).json({ success: false, message: refus });
    user.password = await bcrypt.hash(newPassword, config.BCRYPT_ROUNDS);
    await user.save();

    // Les autres appareils sont déconnectés ; celui-ci garde sa session avec un jeton neuf
    await fermerAutresSessions(user.numeroH, req.sessionId);
    const token = req.sessionId ? signerJeton(user.numeroH, req.sessionId) : await ouvrirSession(req, user.numeroH);
    res.json({ success: true, message: 'Mot de passe modifié avec succès. Vos autres appareils ont été déconnectés.', token });
  } catch (error) {
    console.error('Erreur lors du changement de mot de passe:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// @route   DELETE /api/auth/account
// @desc    Supprimer son propre compte (confirmation par mot de passe requise)
// @access  Private
router.delete('/account', authenticate, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password || typeof password !== 'string' || !password.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Votre mot de passe est requis pour confirmer la suppression'
      });
    }

    const user = await User.findByNumeroH(req.user.numeroH);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Utilisateur non trouvé'
      });
    }

    // Ne pas permettre à l'admin principal de supprimer son compte
    if (user.numeroH === 'G7C7P7R7E7F7 7') {
      return res.status(403).json({
        success: false,
        message: 'Le compte administrateur ne peut pas être supprimé'
      });
    }

    // Vérifier que le mot de passe fourni correspond bien au compte
    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({
        success: false,
        message: 'Mot de passe incorrect'
      });
    }

    // Argent encore sur Moftal Pay : à retirer avant (sinon il serait perdu)
    const solde = await soldeMoftalPay(user.numeroH);
    if (solde > 0) {
      return res.status(409).json({
        success: false,
        message: `Il vous reste ${solde.toLocaleString('fr-FR')} GNF sur Moftal Pay : retirez-les avant de supprimer votre compte.`
      });
    }

    await supprimerCompte(user);

    res.json({
      success: true,
      message: 'Votre compte a été supprimé avec succès'
    });
  } catch (error) {
    console.error('Erreur lors de la suppression du compte:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la suppression du compte'
    });
  }
});

export default router;