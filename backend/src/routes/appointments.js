import express from 'express';
import { Op } from 'sequelize';
import { authenticate } from '../middleware/auth.js';
import Appointment from '../models/Appointment.js';
import ProfessionalAccount from '../models/ProfessionalAccount.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { sendAppointmentAcceptedEmail, sendAppointmentRejectedEmail } from '../services/emailService.js';
import { contactsDe } from '../utils/contactsPro.js';
import { abonnementAJour } from '../middleware/gestionAccessGuard.js';
import { refusDateRendezVous } from '../utils/dateRendezVous.js';
import { positionDe } from '../utils/positionPro.js';
import { SECTEURS } from '../utils/liensEtablissement.js';
import { lireReglages, enregistrerReglages, verifierReglages, joursLibres, estLibre, unParUn } from '../utils/creneaux.js';
import { verifierGestion } from '../middleware/verifierGestion.js';
import { rendezVousVersGestion, annulerRendezVousGestion } from '../services/versGestion.js';

const router = express.Router();

/** Écrit à la place de la réponse du pro quand c'est le client qui annule. */
const ANNULE_PAR_CLIENT = 'Annulé par le client';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const A_VENIR_MAX = 3; // rendez-vous à venir par client chez le même pro, en réservation directe
const prendRendezVous = (compte) => compte?.status === 'approved' && compte.isActive && compte.subscriptionStatus !== 'blocked';
const leJour = (d) => String(d).slice(0, 10).split('-').reverse().join('/');

const refusImpaye = (res) => res.status(402).json({
  success: false, message: 'Votre abonnement est terminé : réglez-le pour répondre à vos clients. Leurs demandes sont gardées.',
});

// POST /api/appointments/book - Prendre un rendez-vous (écrit ou vidéo)
router.post('/book', authenticate, async (req, res) => {
  try {
    const { professionalAccountId, type, appointmentDate, appointmentTime, service, videoUrl } = req.body;

    if (!professionalAccountId) {
      return res.status(400).json({ success: false, message: 'ID du professionnel requis' });
    }

    const proAccount = await ProfessionalAccount.findByPk(professionalAccountId);
    if (!proAccount || proAccount.status !== 'approved') {
      return res.status(404).json({ success: false, message: 'Professionnel non trouvé ou non approuvé' });
    }
    // Compte désactivé ou bloqué par l'admin : plus de nouveaux rendez-vous
    if (!proAccount.isActive || proAccount.subscriptionStatus === 'blocked') {
      return res.status(403).json({ success: false, message: 'Ce professionnel ne prend pas de rendez-vous pour le moment.' });
    }

    if (type === 'written' && (!appointmentDate || !appointmentTime || !service)) {
      return res.status(400).json({ success: false, message: 'Date, heure et service requis pour un rendez-vous écrit' });
    }

    if (type === 'video' && !videoUrl) {
      return res.status(400).json({ success: false, message: 'Vidéo requise pour un rendez-vous vidéo' });
    }

    const refusDate = refusDateRendezVous(appointmentDate);
    if (refusDate) return res.status(400).json({ success: false, message: refusDate });

    if (req.body.creneau) return await reserverCreneau(req, res, proAccount);

    const user = req.user;
    const appointment = await Appointment.create({
      professionalAccountId,
      patientNumeroH: req.userId,
      patientName: `${user.prenom || ''} ${user.nomFamille || ''}`.trim() || req.userId,
      type: type || 'written',
      appointmentDate: appointmentDate || null,
      appointmentTime: appointmentTime || null,
      service: service || null,
      videoUrl: videoUrl || null,
      status: 'pending'
    });

    // Notifier le professionnel — sans le détail si son abonnement n'est pas payé
    const aJour = await abonnementAJour(proAccount);
    await Notification.createNotification({
      recipientNumeroH: proAccount.ownerNumeroH,
      type: 'new_appointment',
      title: 'Nouveau rendez-vous',
      message: !aJour ? `Un client demande un rendez-vous à « ${proAccount.name} ». Réglez votre abonnement pour le voir et lui répondre.` : `${appointment.patientName} a demandé un rendez-vous ${type === 'video' ? '(vidéo)' : `le ${appointmentDate} à ${appointmentTime} - Service: ${service}`}`,
      relatedId: appointment.id
    });

    res.status(201).json({ success: true, message: 'Rendez-vous envoyé', appointment });
  } catch (error) {
    console.error('Erreur prise rendez-vous:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/appointments/gestion/:tenantCode - Rendez-vous acceptés, affichés dans la gestion
// des métiers qui n'ont pas leur propre agenda : lus à la source, donc jamais à recopier.
router.get('/gestion/:tenantCode', authenticate, verifierGestion, async (req, res) => {
  try {
    const compte = await ProfessionalAccount.findOne({ where: { tenant_code: req.params.tenantCode, status: 'approved' }, attributes: ['id'] });
    const rendezVous = compte ? await Appointment.findAll({
      where: { professionalAccountId: compte.id, status: 'accepted', [Op.or]: [{ appointmentDate: null }, { appointmentDate: { [Op.gte]: new Date().toISOString().slice(0, 10) } }] },
      attributes: ['id', 'patientName', 'appointmentDate', 'appointmentTime', 'service'],
      order: [['appointmentDate', 'ASC NULLS LAST'], ['appointmentTime', 'ASC']], limit: 100,
    }) : [];
    res.json({ success: true, rendezVous });
  } catch (error) {
    console.error('Rendez-vous, gestion :', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** Le client a choisi une heure libre : confirmé tout de suite (en attente si l'abonnement du pro n'est pas payé). */
async function reserverCreneau(req, res, compte) {
  const jour = String(req.body.appointmentDate || '');
  const heure = String(req.body.appointmentTime || '');
  const service = String(req.body.service || '').trim().slice(0, 255);
  if (!jour || !heure || !service) return res.status(400).json({ success: false, message: 'Date, heure et service requis pour un rendez-vous écrit' });
  if (compte.ownerNumeroH === req.userId) return res.status(403).json({ success: false, message: 'Vous ne pouvez pas prendre rendez-vous chez vous-même.' });
  const aJour = await abonnementAJour(compte);
  const { refus, appointment } = await unParUn(compte.id, async (transaction) => {
    const reglages = await lireReglages(compte.id, transaction);
    if (!reglages?.actif || !(await estLibre(compte, reglages, jour, heure, transaction))) {
      return { refus: "Cette heure n'est plus libre. Choisissez-en une autre." };
    }
    const miens = await Appointment.count({
      where: { professionalAccountId: compte.id, patientNumeroH: req.userId, status: ['pending', 'accepted'], appointmentDate: { [Op.gte]: new Date().toISOString().slice(0, 10) } },
      transaction,
    });
    if (miens >= A_VENIR_MAX) return { refus: `Vous avez déjà ${A_VENIR_MAX} rendez-vous à venir ici. Annulez-en un pour en prendre un autre.` };
    return { appointment: await Appointment.create({
      professionalAccountId: compte.id, patientNumeroH: req.userId,
      patientName: `${req.user.prenom || ''} ${req.user.nomFamille || ''}`.trim() || req.userId,
      type: 'written', appointmentDate: jour, appointmentTime: heure, service,
      status: aJour ? 'accepted' : 'pending', respondedAt: aJour ? new Date() : null,
    }, { transaction }) };
  });
  if (refus) return res.status(409).json({ success: false, message: refus });

  await Notification.createNotification({
    recipientNumeroH: compte.ownerNumeroH, type: 'new_appointment', relatedId: appointment.id,
    title: aJour ? '📅 Nouveau rendez-vous confirmé' : 'Nouveau rendez-vous',
    message: aJour ? `${appointment.patientName} vient le ${leJour(jour)} à ${heure} — ${service}.`
      : `Un client demande un rendez-vous à « ${compte.name} ». Réglez votre abonnement pour le voir et lui répondre.`,
    url: `/espace-pro/${compte.id}?rdv=1`,
  }).catch((e) => console.error('Créneau, notification :', e.message));
  if (aJour) await annoncerAcceptation(compte, appointment, true).catch((e) => console.error('Créneau, annonce :', e.message));
  return res.status(201).json({ success: true, confirme: aJour, message: aJour ? 'Rendez-vous confirmé' : 'Rendez-vous envoyé', appointment });
}

// GET /api/appointments/creneaux/:proId - Heures libres (public : aucune information sur les clients)
router.get('/creneaux/:proId', async (req, res) => {
  try {
    const compte = UUID.test(req.params.proId) ? await ProfessionalAccount.findByPk(req.params.proId) : null;
    const reglages = prendRendezVous(compte) ? await lireReglages(compte.id) : null;
    res.json(reglages?.actif
      ? { success: true, actif: true, duree: reglages.duree, jours: await joursLibres(compte, reglages) }
      : { success: true, actif: false, jours: [] });
  } catch (error) {
    console.error('Créneaux :', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET / PUT /api/appointments/reglages/:proId - Les heures de travail du professionnel
const monCompte = async (req, res, next) => {
  try {
    const compte = UUID.test(req.params.proId) ? await ProfessionalAccount.findByPk(req.params.proId) : null;
    if (!compte || compte.ownerNumeroH !== req.userId) return res.status(403).json({ success: false, message: 'Non autorisé' });
    req.compte = compte;
    next();
  } catch { res.status(500).json({ success: false, message: 'Erreur serveur' }); }
};
router.get('/reglages/:proId', authenticate, monCompte, async (req, res) => {
  try {
    // « possible » : une boutique ou un restaurant travaille par commande, pas par rendez-vous
    res.json({ success: true, possible: SECTEURS[req.compte.type]?.rendezVous === true, reglages: await lireReglages(req.compte.id) });
  } catch { res.status(500).json({ success: false, message: 'Erreur serveur' }); }
});
router.put('/reglages/:proId', authenticate, monCompte, async (req, res) => {
  try {
    if (!(await abonnementAJour(req.compte))) return res.status(402).json({ success: false, message: 'Votre abonnement est terminé : réglez-le pour changer vos heures.' });
    const { reglages, erreur } = verifierReglages(req.body);
    if (erreur) return res.status(400).json({ success: false, message: erreur });
    await enregistrerReglages(req.compte.id, reglages);
    res.json({ success: true, reglages });
  } catch (error) {
    console.error('Réglages des créneaux :', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/appointments/annuler/:id - Le client annule : l'heure redevient libre
router.post('/annuler/:id', authenticate, async (req, res) => {
  try {
    const rdv = UUID.test(req.params.id) ? await Appointment.findByPk(req.params.id) : null;
    if (!rdv || rdv.patientNumeroH !== req.userId) return res.status(404).json({ success: false, message: 'Rendez-vous non trouvé' });
    const passe = rdv.appointmentDate && String(rdv.appointmentDate).slice(0, 10) < new Date().toISOString().slice(0, 10);
    if (passe || !['pending', 'accepted'].includes(rdv.status)) return res.status(409).json({ success: false, message: 'Ce rendez-vous ne peut plus être annulé.' });
    await rdv.update({ status: 'rejected', responseMessage: ANNULE_PAR_CLIENT, respondedAt: new Date() });
    await annulerRendezVousGestion(rdv.id);
    const compte = await ProfessionalAccount.findByPk(rdv.professionalAccountId);
    if (compte) {
      const quand = rdv.appointmentDate ? ` du ${leJour(rdv.appointmentDate)}${rdv.appointmentTime ? ` à ${rdv.appointmentTime}` : ''}` : '';
      await Notification.createNotification({
        recipientNumeroH: compte.ownerNumeroH, type: 'appointment_cancelled', title: 'Rendez-vous annulé', relatedId: rdv.id,
        message: (await abonnementAJour(compte)) ? `${rdv.patientName} a annulé son rendez-vous${quand}.` : 'Un client a annulé son rendez-vous.',
        url: `/espace-pro/${compte.id}?rdv=1`,
      }).catch((e) => console.error('Annulation, notification :', e.message));
    }
    res.json({ success: true, appointment: rdv });
  } catch (error) {
    console.error('Annulation rendez-vous :', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/appointments/my-appointments - Mes rendez-vous (patient)
router.get('/my-appointments', authenticate, async (req, res) => {
  try {
    const appointments = await Appointment.getForPatient(req.userId);

    // Enrichir avec les infos du professionnel
    const ids = [...new Set(appointments.map((a) => a.professionalAccountId))];
    const pros = new Map((ids.length ? await ProfessionalAccount.findAll({ where: { id: ids } }) : []).map((p) => [String(p.id), p]));
    const enriched = appointments.map((apt) => {
      const pro = pros.get(String(apt.professionalAccountId));
      if (!pro) return { ...apt.toJSON(), professional: null };
      // Contacts du pro : seulement pour un rendez-vous accepté
      const contacts = apt.status === 'accepted' ? contactsDe(pro) : null;
      // Le point exact de l'établissement : seulement pour un rendez-vous accepté
      const position = apt.status === 'accepted' ? positionDe(pro) : null;
      return {
        ...apt.toJSON(),
        professional: {
          id: pro.id, name: pro.name, type: pro.type, photo: pro.photo || null,
          ...(contacts ? { phone: contacts.phone, email: contacts.email } : {}),
          ...(apt.status === 'accepted' ? { address: pro.address || null, city: pro.city || null } : {}),
          ...(position ? { position } : {}),
        },
      };
    });

    res.json({ success: true, appointments: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/appointments/professional/:proId - Rendez-vous pour un professionnel
router.get('/professional/:proId', authenticate, async (req, res) => {
  try {
    const proAccount = await ProfessionalAccount.findByPk(req.params.proId);
    if (!proAccount || proAccount.ownerNumeroH !== req.userId) {
      return res.status(403).json({ success: false, message: 'Non autorisé' });
    }

    const { status } = req.query;
    let appointments;
    if (status === 'pending') {
      appointments = await Appointment.getPendingForProfessional(req.params.proId);
    } else {
      appointments = await Appointment.getForProfessional(req.params.proId);
    }

    // Abonnement non payé : les demandes en attente sont comptées, pas montrées.
    // (Un rendez-vous déjà accepté reste visible : un client compte dessus.)
    if (!(await abonnementAJour(proAccount))) {
      const visibles = appointments.filter((a) => a.status !== 'pending');
      return res.json({ success: true, impaye: true, demandesEnAttente: appointments.length - visibles.length, appointments: visibles });
    }

    res.json({ success: true, appointments });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

/** Rendez-vous accepté (par le pro, ou pris directement sur une heure libre) : gestion, client prévenu, contacts. */
async function annoncerAcceptation(proAccount, appointment, direct = false) {
  // Dans sa gestion interne aussi : rendez-vous et fiche du client, sans rien recopier
  const dansGestion = await rendezVousVersGestion(proAccount, appointment);

  // Notifier le patient — avec les contacts du pro (rendez-vous accepté)
  const dateInfo = appointment.appointmentDate && appointment.appointmentTime
    ? ` le ${appointment.appointmentDate} à ${appointment.appointmentTime}`
    : '';
  const contacts = contactsDe(proAccount);
  const contactsTexte = contacts
    ? ` Contacts : ${[contacts.phone && `📞 ${contacts.phone}`, contacts.email && `✉️ ${contacts.email}`].filter(Boolean).join(' · ')}.`
    : '';

  await Notification.createNotification({
    recipientNumeroH: appointment.patientNumeroH,
    type: 'appointment_accepted',
    title: direct ? 'Rendez-vous confirmé !' : 'Rendez-vous accepté !',
    message: `${direct ? `Votre rendez-vous avec ${proAccount.name} est confirmé` : `${proAccount.name} a accepté votre rendez-vous`}${dateInfo}.${appointment.responseVideoUrl ? ' Une vidéo de réponse est disponible.' : ''}${contactsTexte}`,
    relatedId: appointment.id
  });

  // Email au patient
  const patient = await User.findByNumeroH(appointment.patientNumeroH);
  if (patient?.email) {
    sendAppointmentAcceptedEmail({
      to: patient.email,
      toName: appointment.patientName,
      proName: proAccount.name,
      appointmentDate: appointment.appointmentDate,
      appointmentTime: appointment.appointmentTime,
      service: appointment.service,
      responseMessage: appointment.responseMessage || null,
      proPhone: contacts?.phone || null,
      proEmail: contacts?.email || null
    }).catch(() => {});
  }

  // Sans position de l'établissement, le client ne peut pas être guidé : on le rappelle au pro
  const positionManquante = !positionDe(proAccount);
  if (positionManquante) {
    await Notification.createNotification({
      recipientNumeroH: proAccount.ownerNumeroH,
      type: 'position_manquante',
      title: '📍 Indiquez la position de votre établissement',
      message: `Votre client ne peut pas être guidé jusqu'à ${proAccount.name}. Ouvrez « Paramètres » dans votre espace pro et touchez « Je suis dans mon établissement ».`,
      relatedId: proAccount.id,
      url: `/espace-pro/${proAccount.id}?rdv=1`,
    }).catch(() => {});
  }
  return { positionManquante, dansGestion };
}

// POST /api/appointments/accept/:id - Accepter un rendez-vous
router.post('/accept/:id', authenticate, async (req, res) => {
  try {
    const appointment = await Appointment.findByPk(req.params.id);
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Rendez-vous non trouvé' });
    }

    const proAccount = await ProfessionalAccount.findByPk(appointment.professionalAccountId);
    if (!proAccount || proAccount.ownerNumeroH !== req.userId) {
      return res.status(403).json({ success: false, message: 'Non autorisé' });
    }

    if (!(await abonnementAJour(proAccount))) return refusImpaye(res);

    // Seule une demande en attente peut être acceptée
    if (appointment.status !== 'pending') {
      return res.status(409).json({ success: false, message: `Ce rendez-vous n'est plus en attente (statut : ${appointment.status}).` });
    }

    const { responseMessage, responseVideoUrl, appointmentDate, appointmentTime } = req.body;

    // Pas deux rendez-vous acceptés sur le même créneau pour ce professionnel
    const dateFinale = appointmentDate || appointment.appointmentDate;
    const heureFinale = appointmentTime || appointment.appointmentTime;
    const reglages = await lireReglages(proAccount.id);
    const places = reglages?.actif ? reglages.places : 1;
    const pris = await unParUn(proAccount.id, async (transaction) => {
      if (dateFinale && heureFinale) {
        const dejaLa = await Appointment.count({
          where: {
            professionalAccountId: appointment.professionalAccountId,
            appointmentDate: dateFinale,
            appointmentTime: heureFinale,
            status: 'accepted',
            id: { [Op.ne]: appointment.id }
          },
          transaction
        });
        if (dejaLa >= places) return true;
      }
      await appointment.update({
        status: 'accepted',
        responseMessage: responseMessage || null,
        responseVideoUrl: responseVideoUrl || null,
        appointmentDate: dateFinale,
        appointmentTime: heureFinale,
        respondedAt: new Date()
      }, { transaction });
      return false;
    });
    if (pris) {
      return res.status(409).json({ success: false, message: `Vous avez déjà un rendez-vous accepté le ${dateFinale} à ${heureFinale}. Proposez un autre créneau.` });
    }

    const { positionManquante, dansGestion } = await annoncerAcceptation(proAccount, appointment);
    res.json({ success: true, message: 'Rendez-vous accepté', appointment, positionManquante, dansGestion });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/appointments/reject/:id - Rejeter un rendez-vous
router.post('/reject/:id', authenticate, async (req, res) => {
  try {
    const appointment = await Appointment.findByPk(req.params.id);
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Rendez-vous non trouvé' });
    }

    const proAccount = await ProfessionalAccount.findByPk(appointment.professionalAccountId);
    if (!proAccount || proAccount.ownerNumeroH !== req.userId) {
      return res.status(403).json({ success: false, message: 'Non autorisé' });
    }

    if (!(await abonnementAJour(proAccount))) return refusImpaye(res);

    // Déjà refusé (double appui) : le client n'est pas prévenu deux fois
    if (appointment.status === 'rejected') {
      return res.status(409).json({ success: false, message: 'Ce rendez-vous est déjà refusé.' });
    }

    const { responseMessage } = req.body;
    const etaitAccepte = appointment.status === 'accepted';
    await appointment.update({
      status: 'rejected',
      responseMessage: responseMessage || 'Rendez-vous refusé',
      respondedAt: new Date()
    });
    await annulerRendezVousGestion(appointment.id);

    await Notification.createNotification({
      recipientNumeroH: appointment.patientNumeroH,
      type: 'appointment_rejected',
      title: etaitAccepte ? 'Rendez-vous annulé' : 'Rendez-vous refusé',
      message: `${proAccount.name} a ${etaitAccepte ? 'annulé' : 'refusé'} votre rendez-vous. ${responseMessage || ''}`,
      relatedId: appointment.id
    });

    // Email au patient
    const patient = await User.findByNumeroH(appointment.patientNumeroH);
    if (patient?.email) {
      sendAppointmentRejectedEmail({
        to: patient.email,
        toName: appointment.patientName,
        proName: proAccount.name,
        responseMessage: responseMessage || null
      }).catch(() => {});
    }

    res.json({ success: true, message: 'Rendez-vous refusé', appointment });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

export default router;
