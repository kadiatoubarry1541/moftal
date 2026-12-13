import type { CSSProperties } from "react";

/**
 * Logo de la Famille / de l'arbre généalogique / de l'Héritage :
 * l'arbre de vie dont les feuilles sont des fiches de membres.
 * À utiliser partout où il est question de l'arbre familial (à la place de l'emoji 🌳).
 */
export const LOGO_ARBRE_FAMILLE = "/icones/famille-arbre.svg";

export default function LogoArbreFamille({
  size = 24,
  className = "",
  style,
}: {
  /** Hauteur en pixels (la largeur suit). */
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <img
      src={LOGO_ARBRE_FAMILLE}
      alt=""
      aria-hidden
      width={Math.round(size * 0.95)}
      height={size}
      className={className}
      style={{ height: size, width: "auto", display: "inline-block", flexShrink: 0, ...style }}
    />
  );
}
