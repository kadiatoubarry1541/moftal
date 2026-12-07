/**
 * Les icônes de Moftal sont enregistrées dans le projet (public/icones/) et
 * dessinées par le site : les mêmes sur tous les appareils.
 *
 * Certains textes ne sont pas dessinés par le site mais par l'appareil
 * lui-même, avec SES icônes à lui : listes déroulantes (<select>), fenêtres
 * alert / confirm / prompt, notifications du téléphone. Pour que Moftal
 * n'affiche jamais d'autres icônes que les siennes, on retire les icônes de
 * ces textes-là (le texte reste).
 */
const ICONES = /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}←-⇿⌀-⏿■-◿☀-➿⬀-⯿⃣️‍])+/gu;

export function sansIcones(texte: unknown): string {
  return String(texte ?? '')
    .replace(ICONES, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+|[ \t]+$/gm, '');
}
