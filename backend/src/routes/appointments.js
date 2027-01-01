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
import { rendezVousVersGestion, annulerRendezVousGestion } from '../services/versGestion.js';

const router = express.Router();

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
    if (dateFinale && heureFinale) {
      const conflit = await Appointment.findOne({
        where: {
          professionalAccountId: appointment.professionalAccountId,
          appointmentDate: dateFinale,
          appointmentTime: heureFinale,
          status: 'accepted',
          id: { [Op.ne]: appointment.id }
        }
      });
      if (conflit) {
        return res.status(409).json({ success: false, message: `Vous avez déjà un rendez-vous accepté le ${dateFinale} à ${heureFinale}. Proposez un autre créneau.` });
      }
    }

    await appointment.update({
      status: 'accepted',
      responseMessage: responseMessage || null,
      responseVideoUrl: responseVideoUrl || null,
      appointmentDate: appointmentDate || appointment.appointmentDate,
      appointmentTime: appointmentTime || appointment.appointmentTime,
      respondedAt: new Date()
    });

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
      title: 'Rendez-vous accepté !',
      message: `${proAccount.name} a accepté votre rendez-vous${dateInfo}.${responseVideoUrl ? ' Une vidéo de réponse est disponible.' : ''}${contactsTexte}`,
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
        responseMessage: responseMessage || null,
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
        url: `/espace-pro/${proAccount.id}`,
      }).catch(() => {});
    }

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
    await appointment.update({
      status: 'rejected',
      responseMessage: responseMessage || 'Rendez-vous refusé',
      respondedAt: new Date()
    });
    await annulerRendezVousGestion(appointment.id);

    await Notification.createNotification({
      recipientNumeroH: appointment.patientNumeroH,
      type: 'appointment_rejected',
      title: 'Rendez-vous refusé',
      message: `${proAccount.name} a refusé votre rendez-vous. ${responseMessage || ''}`,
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
