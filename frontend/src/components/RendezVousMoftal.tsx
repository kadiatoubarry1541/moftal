import { useEffect, useState } from "react";
import { config } from "../config/api";
import { localeDate, useTraduction } from "../i18n/traduction";

interface Rdv { id: string; patientName: string; appointmentDate: string | null; appointmentTime: string | null; service: string | null }

/** Rendez-vous acceptés sur Moftal, dans la gestion des métiers sans agenda : rien à recopier. */
export default function RendezVousMoftal({ tenantCode, couleur }: { tenantCode: string; couleur: string }) {
  const { tr } = useTraduction();
  const [liste, setListe] = useState<Rdv[]>([]);
  useEffect(() => {
    fetch(`${config.API_BASE_URL}/appointments/gestion/${encodeURIComponent(tenantCode)}`, { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } })
      .then(r => r.json()).then(d => { if (d.success) setListe(d.rendezVous); }).catch(() => {});
  }, [tenantCode]);
  if (!liste.length) return null;
  return (
    <section style={{ background: "white", color: "#0f172a", border: "1px solid #e2e8f0", borderRadius: 14, padding: 16, margin: "0 0 20px", textAlign: "start" }}>
      <h3 style={{ margin: "0 0 10px", fontSize: 16, fontWeight: 800 }}>📅 {tr("Rendez-vous à venir")} ({liste.length})</h3>
      <div style={{ display: "grid", gap: 8, maxHeight: 320, overflowY: "auto" }}>
        {liste.map(r => (
          <div key={r.id} style={{ borderInlineStart: `4px solid ${couleur}`, background: "#f8fafc", borderRadius: 8, padding: "9px 12px", fontSize: 14 }}>
            <b>{r.appointmentDate ? new Date(`${String(r.appointmentDate).slice(0, 10)}T12:00:00`).toLocaleDateString(localeDate()) : tr("Date à fixer")}{r.appointmentTime ? ` · ${r.appointmentTime}` : ""}</b>
            <div style={{ color: "#334155", overflowWrap: "anywhere" }}>{[r.patientName, r.service].filter(Boolean).join(" — ")}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
