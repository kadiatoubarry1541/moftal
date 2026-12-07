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
const ICONES = /(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u{E0020}-\u{E007F}\u2190-\u21FF\u2300-\u23FF\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF]|\u20E3|\uFE0F|\u200D)+/gu;

export function sansIcones(texte: unknown): string {
  return String(texte ?? '')
    .replace(ICONES, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+|[ \t]+$/gm, '');
}
