import { useTraduction } from "../i18n/traduction";

/** Vente venue d'une commande payée sur Moftal (note écrite par le serveur). */
// eslint-disable-next-line react-refresh/only-export-components -- petite aide liée à ce composant
export const estVenteMoftal = (v: { notes?: string | null }) => /^Commande Moftal N° /.test(v.notes || "");

/** À la place des boutons « modifier » : la fiche suit la commande toute seule. */
export default function VenteMoftal({ notes }: { notes?: string | null }) {
  const { tr } = useTraduction();
  const numero = /^Commande Moftal N° (\w+)/.exec(notes || "")?.[1];
  return (
    <a href="?paiements=1" style={{ display: "inline-block", marginTop: 6, fontSize: 12, fontWeight: 700, color: "#166534", background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8, padding: "6px 10px", textDecoration: "none" }}>
      📦 {tr("Commande Moftal {n} · voir", { n: numero })}
    </a>
  );
}
