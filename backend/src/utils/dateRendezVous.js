/**
 * Date demandée pour un rendez-vous : une date passée ou illisible est refusée.
 * Un jour de marge : il peut être encore hier chez un client d'un autre pays.
 * Renvoie le message du refus, ou null (une date vide est acceptée).
 */
export function refusDateRendezVous(date, maintenant = new Date()) {
  if (date === undefined || date === null || date === '') return null;
  const jour = String(date).slice(0, 10);
  const d = new Date(`${jour}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== jour) {
    return 'La date du rendez-vous est invalide.';
  }
  const hier = new Date(maintenant.getTime() - 86400000).toISOString().slice(0, 10);
  return jour < hier ? 'Cette date est déjà passée : choisissez une autre date.' : null;
}
