import BoutonRetour from "../components/BoutonRetour";
import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { config } from "../config/api";
import { useTraduction, trHors } from "../i18n/traduction";
import BarreAppMembre from "../components/ecole/BarreAppMembre";
import { MoftalMark } from "../components/GestionBrand";
import { cheminConnexion } from "../utils/connexionRetour";
import { DonnerAvis } from "../components/AvisVerifies";
import { useMesAvis } from "../utils/mesAvis";
import type { SuiviParent } from "../types/enseignement";

interface Props { mode: "school" | "madrasa"; }

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

function fmtDate(d: string, locale = "fr-FR") { return d ? new Date(d).toLocaleDateString(locale) : "—"; }
function fmtMoney(n: number, locale = "fr-FR") { return (Number(n) || 0).toLocaleString(locale) + " GNF"; }

export default function EspaceParentEcole({ mode }: Props) {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const { tr, locale } = useTraduction();
  const mesAvis = useMesAvis();
  const isMadrasa = mode === "madrasa";
  const apiName = isMadrasa ? "madrasa-mgmt" : "school-mgmt";
  const color = isMadrasa ? "#0891b2" : "#1a8f1a";
  const colorDark = isMadrasa ? "#0e7490" : "#156315";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SuiviParent | null>(null);
  const [tab, setTab] = useState<"grades" | "attendance" | "fees" | "bulletins">("grades");
  const [payingFeeId, setPayingFeeId] = useState<number | null>(null);
  const [payMethod, setPayMethod] = useState("OM");
  const [payPhone, setPayPhone] = useState("");
  const [paying, setPaying] = useState(false);
  const [payMsg, setPayMsg] = useState("");
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  const showToast = (msg: string, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); };

  // Enfant affiché (un parent peut en suivre plusieurs) — null = premier enfant relié
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!localStorage.getItem("token")) { navigate(cheminConnexion(), { replace: true }); return; }
    setLoading(true); setError(null);
    const qs = selectedStudentId ? `?student_id=${selectedStudentId}` : "";
    fetch(`${config.API_BASE_URL}/${apiName}/${tenantCode}/my-access${qs}`, { headers: auth() })
      .then(async r => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.success === false) { setError(trHors(d.message || "Accès refusé.")); return; }
        setData(d);
      })
      .catch(e => setError(trHors("Impossible de joindre le serveur : {erreur}", { erreur: String(e?.message || e) })))
      .finally(() => setLoading(false));
  }, [apiName, tenantCode, navigate, mode, selectedStudentId, reloadKey]);

  const payFee = async (feeId: number) => {
    if (!payPhone.trim()) { showToast(tr("Numéro de téléphone requis"), false); return; }
    setPaying(true); setPayMsg("");
    try {
      // Frais d'une madrasa : enregistré dans madrasa_fees, pas dans school_fees
      const purpose = isMadrasa ? "madrasa_fee" : "school_fee";
      const r = await fetch(`${config.API_BASE_URL}/djomy/initiate`, {
        method: "POST", headers: auth(),
        body: JSON.stringify({ paymentMethod: payMethod, payerPhone: payPhone, purpose, relatedId: feeId, description: isMadrasa ? "Frais madrasa" : "Frais scolaire" })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) { showToast(tr(d.message || "Erreur de paiement"), false); setPaying(false); return; }
      setPayMsg(tr("Confirmez le paiement sur votre téléphone..."));
      const txId = d.transactionId;
      let attempts = 0;
      const poll = setInterval(async () => {
        attempts++;
        let status = "";
        try {
          const sr = await fetch(`${config.API_BASE_URL}/djomy/status/${txId}`, { headers: auth() });
          const sd = await sr.json().catch(() => ({}));
          status = sd.status || sd.data?.status || "";
        } catch { /* nouvel essai au prochain tour */ }
        if (status === "SUCCESS") {
          clearInterval(poll);
          setPaying(false); setPayingFeeId(null); setPayMsg("");
          showToast(tr("Paiement réussi !"));
          // Relire les frais depuis le serveur (statut enregistré en base)
          setReloadKey(k => k + 1);
        } else if (status === "FAILED" || status === "CANCELLED" || status === "EXPIRED") {
          clearInterval(poll);
          setPaying(false);
          setPayMsg(tr("Paiement refusé ou annulé. Vous pouvez réessayer."));
        } else if (attempts >= 20) {
          clearInterval(poll);
          setPaying(false);
          setPayMsg(tr("Paiement pas encore confirmé. Ne payez pas une deuxième fois : rouvrez cette page dans 5 minutes pour voir si le frais est payé."));
        }
      }, 4000);
    } catch {
      showToast(tr("Erreur de connexion"), false);
      setPaying(false);
    }
  };

  if (loading && !data) return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#f8fafc" }}>
      <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
      <div style={{ width: 40, height: 40, border: "3px solid #e2e8f0", borderTopColor: color, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  if (error || !data) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#f8fafc" }}>
      <div style={{ textAlign: "center", maxWidth: 400, padding: "0 24px" }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>{tr("Espace parent inaccessible")}</h2>
        <p style={{ fontSize: 13, color: "#ef4444", background: "#fef2f2", borderRadius: 8, padding: "10px 16px", marginBottom: 16 }}>{error ? tr(error) : tr("Vous n'êtes pas encore relié(e) à un apprenant dans cet établissement. Contactez l'école pour vous inscrire.")}</p>
        <button onClick={() => setReloadKey(k => k + 1)} style={{ padding: "8px 20px", background: color, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>{tr("🔄 Réessayer")}</button>
        <div>
          <button onClick={() => { if (window.location.hostname.startsWith("gestions.")) window.location.href = "https://moftal.com/compte"; else navigate("/compte"); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 10, padding: "8px 12px", background: "transparent", color: "#475569", border: "none", fontSize: 13, cursor: "pointer" }}>
            <MoftalMark /> {tr("Retour sur Moftal")}
          </button>
        </div>
      </div>
    </div>
  );

  const student = data.student;
  const children: { id: number; prenom: string; nom: string; niveau?: string; classe?: string }[] = data.children || [];
  const grades = data.grades || [];
  const attendance = data.attendance || [];
  const fees = data.fees || [];
  const bulletins = data.bulletins || [];
  const presentCount = attendance.filter((a) => a.est_present !== false && a.statut !== "absent").length;
  const absentCount = attendance.length - presentCount;

  const TABS: { id: typeof tab; label: string; icon: string; count?: number }[] = [
    { id: "grades", label: tr("Notes"), icon: "📊", count: grades.length },
    { id: "attendance", label: tr("Présences"), icon: "📋", count: attendance.length },
    { id: "fees", label: tr("Frais"), icon: "💰", count: fees.filter((f) => !f.est_paye).length },
    { id: "bulletins", label: tr("Bulletins"), icon: "📄", count: bulletins.length },
  ];

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}`}</style>
      {toast && (
        <div style={{ position: "fixed", top: 20, insetInlineEnd: 20, zIndex: 9999, padding: "12px 20px", borderRadius: 10, background: toast.ok ? color : "#ef4444", color: "white", fontSize: 13, fontWeight: 600, boxShadow: "0 4px 20px rgba(0,0,0,0.15)", animation: "fadeIn 0.2s ease" }}>
          {toast.ok ? "✓ " : "⚠ "}{tr(toast.msg)}
        </div>
      )}
      <BarreAppMembre mode={mode} tenantCode={tenantCode || ""} nom={data.tenant?.name} logoUrl={data.tenant?.logo_url} actif="parent" />
      <header style={{ background: color, color: "white", padding: "16px 24px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{tr("👪 Espace Parent")}</h1>
          {student && <p style={{ margin: "6px 0 0", fontSize: 14, opacity: 0.9 }}>{student.prenom} {student.nom} {student.niveau ? `· ${tr(student.niveau)}` : ""}{student.classe ? ` · ${student.classe}` : ""}</p>}
        </div>
      </header>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "20px 16px" }}>
        {children.length > 1 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            {children.map(c => {
              const actif = student?.id === c.id;
              return (
                <button key={c.id} onClick={() => { if (!actif) { setPayingFeeId(null); setPayMsg(""); setSelectedStudentId(c.id); } }}
                  style={{ padding: "8px 14px", borderRadius: 20, border: `1.5px solid ${actif ? color : "#e2e8f0"}`, background: actif ? color : "white", color: actif ? "white" : "#475569", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                  {c.prenom} {c.nom}
                </button>
              );
            })}
          </div>
        )}
        {!student ? (
          <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>🔍</div>
            <p style={{ color: "#94a3b8", fontSize: 13 }}>{tr("Aucun apprenant relié à votre compte pour le moment.")}</p>
          </div>
        ) : (
          <>
            {!isMadrasa && <div style={{ marginBottom: 16 }}><DonnerAvis key={student.id} source="eleve" sourceId={student.id} mes={mesAvis} /></div>}
            <div style={{ display: "flex", gap: 4, background: "white", borderRadius: 10, padding: 5, border: "1px solid #e2e8f0", marginBottom: 20, overflowX: "auto" }}>
              {TABS.map(t => (
                <button key={t.id} onClick={() => setTab(t.id)} style={{ flex: 1, minWidth: 90, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontSize: 12, fontWeight: tab === t.id ? 700 : 500, background: tab === t.id ? color : "transparent", color: tab === t.id ? "white" : "#64748b", whiteSpace: "nowrap" }}>
                  {t.icon} {t.label}
                  {!!t.count && <span style={{ background: tab === t.id ? "rgba(255,255,255,0.25)" : "#ef4444", color: "white", fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 10 }}>{t.count}</span>}
                </button>
              ))}
            </div>

            {tab === "grades" && (
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden" }}>
                {grades.length === 0 ? <div style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucune note enregistrée")}</div> : (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <tbody>
                      {grades.map((g) => (
                        <tr key={g.id} style={{ borderBottom: "1px solid #f8fafc" }}>
                          <td style={{ padding: "11px 16px", fontWeight: 600, color: "#0f172a" }}>{tr(g.matiere)}</td>
                          <td style={{ padding: "11px 16px", color: "#64748b" }}>{tr(g.periode)}</td>
                          <td style={{ padding: "11px 16px", textAlign: "end", fontWeight: 800, color: color }}>{g.note}/{g.note_max}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {tab === "attendance" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div style={{ background: "white", borderRadius: 10, border: "1px solid #e2e8f0", padding: "14px 16px", borderInlineStart: `3px solid ${color}` }}>
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>{tr("Présences")}</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color }}>{presentCount}</div>
                  </div>
                  <div style={{ background: "white", borderRadius: 10, border: "1px solid #e2e8f0", padding: "14px 16px", borderInlineStart: "3px solid #ef4444" }}>
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>{tr("Absences")}</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: "#ef4444" }}>{absentCount}</div>
                  </div>
                </div>
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden" }}>
                  {attendance.length === 0 ? <div style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun historique de présence")}</div> : attendance.map((a) => {
                    const present = a.est_present !== false && a.statut !== "absent";
                    return (
                      <div key={a.id} style={{ display: "flex", justifyContent: "space-between", padding: "10px 16px", borderBottom: "1px solid #f8fafc", fontSize: 13 }}>
                        <span style={{ color: "#475569" }}>{fmtDate(a.date_presence, locale)}</span>
                        <span style={{ color: present ? color : "#ef4444", fontWeight: 700 }}>{present ? tr("✓ Présent") : tr("✗ Absent")}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === "fees" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {fees.length === 0 ? (
                  <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun frais enregistré")}</div>
                ) : fees.map((f) => (
                  <div key={f.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 20px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                      <div>
                        <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{tr(f.type_frais)}</div>
                        <div style={{ fontSize: 16, fontWeight: 800, color: colorDark, marginTop: 2 }}>{fmtMoney(+f.montant, locale)}</div>
                      </div>
                      {f.est_paye ? (
                        <span style={{ padding: "4px 12px", background: "#f0fdf0", color: "#1a8f1a", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>{tr("✓ Payé")}</span>
                      ) : (
                        <button onClick={() => { setPayingFeeId(payingFeeId === f.id ? null : f.id); setPayMsg(""); }} style={{ padding: "8px 16px", background: color, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                          {tr("💳 Payer en ligne")}
                        </button>
                      )}
                    </div>
                    {payingFeeId === f.id && (
                      <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid #f1f5f9", display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ display: "flex", gap: 8 }}>
                          {[{ id: "OM", label: "Orange Money" }, { id: "MOMO", label: "MTN MoMo" }].map(m => (
                            <button key={m.id} onClick={() => setPayMethod(m.id)} style={{ flex: 1, padding: "8px", borderRadius: 8, border: `1.5px solid ${payMethod === m.id ? color : "#e2e8f0"}`, background: payMethod === m.id ? `${color}11` : "white", color: payMethod === m.id ? colorDark : "#64748b", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>{m.label}</button>
                          ))}
                        </div>
                        <input value={payPhone} onChange={e => setPayPhone(e.target.value)} placeholder={tr("Numéro de téléphone (622 00 00 00)")} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, outline: "none" }} />
                        {payMsg && <p style={{ fontSize: 12, color: "#d97706", margin: 0 }}>{payMsg}</p>}
                        <button onClick={() => payFee(f.id)} disabled={paying} style={{ padding: "10px", background: paying ? "#94a3b8" : color, color: "white", border: "none", borderRadius: 8, cursor: paying ? "not-allowed" : "pointer", fontSize: 13, fontWeight: 700 }}>
                          {paying ? tr("Traitement...") : tr("Payer {montant}", { montant: fmtMoney(+f.montant - (+(f.montant_paye || 0)), locale) })}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === "bulletins" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {bulletins.length === 0 ? (
                  <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun bulletin publié pour le moment")}</div>
                ) : bulletins.map((b, i) => (
                  <div key={i} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{tr(b.periode)} — {b.annee_scolaire}</div>
                      <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{b.mention ? tr(b.mention) : ""}</div>
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 800, color }}>{b.moyenne_generale}/20</div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
