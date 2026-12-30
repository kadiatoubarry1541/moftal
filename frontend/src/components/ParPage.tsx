import { Fragment, useState, type ReactNode } from "react";
import { useTraduction } from "../i18n/traduction";

const PAS = 100;

/** Longue liste (ventes, commandes, dons…) : 100 lignes à la fois, pour rester rapide sur téléphone. */
export function ParPage<T>({ lignes, children }: { lignes: T[]; children: (ligne: T, i: number) => ReactNode }) {
  const { tr } = useTraduction();
  const [max, setMax] = useState(PAS);
  const reste = lignes.length - max;
  return (
    <>
      {lignes.slice(0, max).map((l, i) => <Fragment key={(l as { id?: number }).id ?? i}>{children(l, i)}</Fragment>)}
      {reste > 0 && (
        <button type="button" onClick={() => setMax(m => m + PAS)}
          style={{ width: "100%", padding: "12px 16px", minHeight: 44, border: "1px solid #e2e8f0", background: "#f8fafc", color: "#334155", borderRadius: 10, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
          {tr("Voir plus ({n})", { n: reste })}
        </button>
      )}
    </>
  );
}
