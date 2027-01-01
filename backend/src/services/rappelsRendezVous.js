// « Votre rendez-vous est demain » : une notification au client et au professionnel,
// la veille d'un rendez-vous accepté. Lancé une fois par jour, avec la vérification
// des abonnements (la base n'est pas réveillée une fois de plus).
import { sequelize } from '../config/database.js';
import Notification from '../models/Notification.js';

export async function rappelerRendezVous() {
  // Conakry est à l'heure UTC : « demain » est celui du serveur, calculé en UTC
  const demain = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const lignes = await sequelize.query(
    `SELECT a.id, a.patient_numero_h AS client, a.patient_name AS nom, a.appointment_time AS heure,
            p.name AS etablissement, p.owner_numero_h AS pro
       FROM appointments a JOIN professional_accounts p ON p.id = a.professional_account_id
      WHERE a.status = 'accepted' AND a.appointment_date = :demain
        AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.type = 'rappel_rendez_vous' AND n.related_id::text = a.id::text)`,
    { replacements: { demain }, type: 'SELECT' }
  );
  for (const r of lignes) {
    const heure = r.heure ? ` à ${String(r.heure).slice(0, 5)}` : '';
    const commun = { type: 'rappel_rendez_vous', title: '⏰ Rendez-vous demain', relatedId: r.id };
    await Notification.createNotification({ ...commun, recipientNumeroH: r.client, message: `Vous avez rendez-vous demain${heure} avec ${r.etablissement}.`, url: '/mes-rendez-vous' })
      .catch((e) => console.error('Rappel client :', e.message));
    await Notification.createNotification({ ...commun, recipientNumeroH: r.pro, message: `${r.nom} a rendez-vous demain${heure} à « ${r.etablissement} ».`, url: '/mes-comptes-pro' })
      .catch((e) => console.error('Rappel professionnel :', e.message));
  }
  return lignes.length;
}
