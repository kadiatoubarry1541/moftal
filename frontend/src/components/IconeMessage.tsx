/** Logo de la messagerie Moftal : un vrai dessin, pas un emoji. Un emoji est dessiné par
    chaque appareil (téléphone, ordinateur…) à sa façon ; ce logo est le même partout. */
export function IconeMessage({ taille = 30, bulle = "#ffffff", points = "#0d9488", className = "" }: {
  taille?: number;
  bulle?: string;
  points?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 32 32" width={taille} height={taille} className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <path fill={bulle} d="M16 4C8.8 4 3 8.7 3 14.6c0 3.4 1.9 6.4 4.9 8.3-.2 1.6-.9 3.1-2 4.3-.4.4-.1 1.1.5 1 2.7-.3 5-1.3 6.8-2.7.9.1 1.8.2 2.8.2 7.2 0 13-4.7 13-10.7S23.2 4 16 4z" />
      <circle cx="10.3" cy="14.8" r="1.9" fill={points} />
      <circle cx="16" cy="14.8" r="1.9" fill={points} />
      <circle cx="21.7" cy="14.8" r="1.9" fill={points} />
    </svg>
  );
}
