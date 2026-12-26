import { Op } from 'sequelize';
import User from '../models/User.js';
import { MASTER_ADMIN_NUMEROS } from '../middleware/auth.js';
import { notifier } from './notifier.js';

/** Notification à tous les administrateurs. Ne bloque jamais l'action qui l'envoie. */
export async function prevenirAdmins(message, titre) {
  try {
    const admins = await User.findAll({
      where: { [Op.or]: [{ role: { [Op.in]: ['admin', 'super-admin'] } }, { numeroH: MASTER_ADMIN_NUMEROS }], isActive: true },
      attributes: ['numeroH']
    });
    for (const a of admins) await notifier(a.numeroH, 'general', message, titre);
  } catch (e) { console.warn('Notification aux admins non envoyée :', e.message); }
}
