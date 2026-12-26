// Montre le dernier message d'une discussion en faisant défiler SEULEMENT la zone des
// messages. Avant, toute la page descendait avec elle : à chaque relecture automatique
// (toutes les 10 secondes), la page sautait en bas pendant qu'on lisait.
const dernierNombre = new WeakMap<Element, number>();

/** `nombre` : nombre de messages affichés. S'il n'a pas changé, on ne bouge rien. */
export function voirDernierMessage(fin: HTMLElement | null, nombre?: number) {
  if (!fin) return;
  if (nombre !== undefined) {
    if (dernierNombre.get(fin) === nombre) return;
    dernierNombre.set(fin, nombre);
  }
  for (let zone = fin.parentElement; zone && zone !== document.body; zone = zone.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(zone).overflowY)) {
      zone.scrollTo({ top: zone.scrollHeight, behavior: "smooth" });
      return;
    }
  }
}
