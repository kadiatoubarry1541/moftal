import { useEffect } from "react";

/**
 * Barres d'onglets qui défilent de côté : l'onglet touché se place au milieu de sa
 * barre. Il ne reste plus à moitié caché, et on voit qu'il y a d'autres onglets autour.
 */
export function useOngletVisible() {
  useEffect(() => {
    const placer = (e: MouseEvent) => {
      const onglet = (e.target as Element | null)?.closest?.("button, a, [role='tab']");
      if (!onglet) return;
      let barre = onglet.parentElement;
      while (barre && barre !== document.body) {
        // Une barre d'onglets est basse : jamais un tableau, un arbre ou une galerie
        if (barre.scrollWidth > barre.clientWidth + 4 && barre.clientHeight <= 110
          && /auto|scroll/.test(getComputedStyle(barre).overflowX)) break;
        barre = barre.parentElement;
      }
      if (!barre || barre === document.body) return;
      const cadre = barre;
      requestAnimationFrame(() => {
        if (!onglet.isConnected) return;
        const o = onglet.getBoundingClientRect();
        const c = cadre.getBoundingClientRect();
        cadre.scrollBy({ left: o.left + o.width / 2 - (c.left + c.width / 2), behavior: "smooth" });
      });
    };
    document.addEventListener("click", placer);
    return () => document.removeEventListener("click", placer);
  }, []);
}
