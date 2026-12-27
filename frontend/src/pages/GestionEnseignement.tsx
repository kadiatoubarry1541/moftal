import { useState, useEffect, useCallback, useRef } from "react";
import AccesRefuseGestion from "../components/AccesRefuseGestion";
import { useParams, useNavigate } from "react-router-dom";
import { useEcranTelephone } from "../hooks/useEcranTelephone";
import { config } from "../config/api";
import { getSessionUser, isAdmin, getPhotoUrl } from "../utils/auth";
import { compressImage } from "../utils/compressImage";
import DynamicAppManifest from "../components/DynamicAppManifest";
import { TenantLogo, MoftalMark, TenantCodeCard } from "../components/GestionBrand";
import { goToMoftal } from "../utils/goToMoftal";
import InstallAppButton from "../components/InstallAppButton";
import ParametresEspacePro from "../components/ParametresEspacePro";
import { normaliserLogo } from "../utils/logoImage";
import { imprimerRecu } from "../utils/imprimerRecu";
import { ouvrirDocument } from "../utils/documentImprimable";
import { BoutonRapport } from "../components/RapportMois";
import { envoyerRappel, gnfTexte, dateTexte } from "../utils/rappelMessage";
import { PointageCours, BibliothequeGestion } from "../components/ecole/CoursEtBibliotheque";
import PhotosSite from "../components/ecole/PhotosSite";
import CoordonneesSite from "../components/CoordonneesSite";
import NotificationsApp from "../components/ecole/NotificationsApp";
import ParametreLangue from "../components/ParametreLangue";
import EnvoiLien from "../components/EnvoiLien";
import ValeursSite from "../components/ValeursSite";
import { lienAppGestion } from "../utils/lienAppGestion";
import { droitsMembreEcole, cheminAppEcole } from "../utils/appEcole";
import { BandeauSauvegarde, PanneauSauvegarde, ProposerSauvegarde } from "../components/SauvegardeEtablissement";
import { useSauvegarde } from "../hooks/useSauvegarde";
import { useTraduction, trHors, langueCourante } from "../i18n/traduction";
import { cheminConnexion } from "../utils/connexionRetour";
import type {
  Apprenant, AvisEnseignement, Bulletin, ChampTexte, DemandeInscription, EtablissementEnseignement, FormEnseignement,
  Frais, Groupe, LignePresence, ResumePresence, MembreEcole, MembreEquipe, Note, ParametresEnseignement, PresenceEnregistree,
  ReponseAjoutEquipe, ReponseEnseignement, StatsEnseignement,
} from "../types/enseignement";
import { echap } from "../utils/echapperHtml";

interface Props { mode: "school" | "madrasa"; }

// Personne ajoutée qui n'a pas encore de mot de passe : le code à lui donner
// pour sa première connexion (sans lui, personne d'autre ne peut prendre son compte)
function afficherCodePremiereConnexion(code?: string | null) {
  if (code) alert(trHors("Code de première connexion à donner à cette personne : {code}\n\nElle se connecte avec son téléphone / e-mail, saisit ce code et choisit son mot de passe.", { code }));
}

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Section = "dashboard" | "apprenants" | "parents" | "staff" | "groupes" | "presences" | "cours" | "notes" | "frais" | "bulletins" | "bibliotheque" | "inscriptions" | "avis" | "photos" | "notifications" | "sauvegarde" | "settings";

// Dates et montants dans la langue choisie (chiffres latins en arabe)
const localeCourante = () => langueCourante() === "ar" ? "ar-u-nu-latn" : "fr-FR";
function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeCourante()) : "—"; }
function fmtMoney(n: number | string) { return (Number(n) || 0).toLocaleString(localeCourante()) + " GNF"; }

function printFeeReceipt(f: Frais, tenant: EtablissementEnseignement | null, color: string) {
  imprimerRecu({
    titre: trHors("Reçu de paiement"), numero: f.id, date: f.date_paiement || new Date(), etablissement: tenant || {}, couleur: color,
    client: `${f.student_prenom || ""} ${f.student_nom || ""}`.trim(),
    details: f.echeance ? [{ label: trHors("Échéance"), valeur: new Date(f.echeance).toLocaleDateString(localeCourante()) }] : [],
    lignes: [{ libelle: trHors(f.type_frais || "Frais de scolarité"), montant: +f.montant || 0 }],
    total: +f.montant || 0, paye: f.montant_paye != null ? +f.montant_paye : (f.est_paye ? +f.montant : 0),
  });
}

// Montant déjà encaissé sur un frais (avances comprises)
const payeDe = (f: Frais) => f.montant_paye != null && f.montant_paye !== "" ? +f.montant_paye || 0 : (f.est_paye ? +f.montant || 0 : 0);

const logoHtml = (url?: string | null) => url ? `<img src="${echap(/^(data:|https?:)/.test(url) ? url : window.location.origin + (url.startsWith("/") ? "" : "/") + url)}" alt="" style="width:60px;height:60px;object-fit:contain;vertical-align:middle;margin-inline-end:12px">` : "";

function printBulletin(b: Bulletin, orgName: string, color: string, logoUrl?: string | null, notes: Note[] = []) {
  const ar = langueCourante() === "ar";
  // Détail des notes de la période, matière par matière
  const lignesNotes = notes.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0"><thead><tr style="background:#f1f5f9">
<th style="text-align:start;padding:8px;border:1px solid #e2e8f0">${trHors("Matière")}</th><th style="padding:8px;border:1px solid #e2e8f0">${trHors("Note")}</th><th style="text-align:start;padding:8px;border:1px solid #e2e8f0">${trHors("Commentaire")}</th></tr></thead><tbody>
${notes.map(n => `<tr><td style="padding:8px;border:1px solid #e2e8f0">${echap(trHors(n.matiere || ""))}</td><td style="padding:8px;border:1px solid #e2e8f0;text-align:center;font-weight:700">${echap(n.note)}/${echap(n.note_max || 20)}</td><td style="padding:8px;border:1px solid #e2e8f0">${echap(n.commentaire || "")}</td></tr>`).join("")}
</tbody></table>` : "";
  const html = `<!DOCTYPE html><html lang="${ar ? "ar" : "fr"}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="UTF-8"><title>${echap(trHors("Bulletin {nom}", { nom: b.student_nom }))}</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',Arial,sans-serif;color:#1e293b;padding:40px;background:white}.header{display:flex;justify-content:space-between;border-bottom:3px solid ${color};padding-bottom:20px;margin-bottom:24px}.title{font-size:22px;font-weight:700;color:${color}}.box{background:#f8fafc;border-radius:8px;padding:14px;margin:16px 0}.moy{font-size:36px;font-weight:800;color:${color};text-align:center;padding:24px;background:#f8fafc;border-radius:10px;margin:20px 0}@media print{@page{margin:20px}}</style></head><body>
<div class="header"><div class="title">${logoHtml(logoUrl)}${echap(orgName)}</div><div style="text-align:end;font-size:12px;color:#64748b">${echap(trHors(b.periode || ""))} — ${echap(b.annee_scolaire)}</div></div>
<h2 style="margin-bottom:16px">${trHors("Bulletin de progression")}</h2>
<div class="box"><strong>${echap(b.student_prenom)} ${echap(b.student_nom)}</strong><br><span style="color:#64748b;font-size:13px">${echap(trHors(b.niveau || b.classe || ""))}</span></div>
${lignesNotes}<div class="moy">${b.moyenne_generale != null ? `${echap(b.moyenne_generale)}/20` : "—"}<div style="font-size:14px;font-weight:600;margin-top:8px">${echap(trHors(b.mention || ""))}</div></div>
<div style="margin-top:60px;display:flex;justify-content:flex-end"><div style="width:200px;border-top:1px dashed #cbd5e1;padding-top:8px;text-align:center;font-size:12px;color:#64748b">${trHors("Signature & Cachet")}</div></div>
</body></html>`;
  ouvrirDocument(html, `bulletin-${b.student_prenom || ""}-${b.student_nom || ""}-${b.periode || ""}`);
}

const PERIODES = ["Trim 1", "Trim 2", "Trim 3", "Sem 1", "Sem 2", "Annuel"];

// Année scolaire en cours : elle commence en septembre
function anneeScolaireEnCours() {
  const d = new Date();
  const y = d.getFullYear();
  return d.getMonth() >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

const inp = "w-full border rounded-lg px-3 py-2 text-sm focus:outline-none";
const inpSt = { borderColor: "#e2e8f0", color: "#0f172a" };
const lbl = { fontSize: 11, fontWeight: 600 as const, color: "#64748b", textTransform: "uppercase" as const, letterSpacing: "0.04em" };

// Personnel = employés de l'établissement : chacun a son accès à la gestion
const ACCES_GESTION: { v: string; label: string; court: string }[] = [
  { v: "aucun",   label: "Espace enseignant seulement (pas la gestion)", court: "" },
  { v: "limite",  label: "Gestion : limité (voir et ajouter)",            court: "Gestion : limité" },
  { v: "complet", label: "Gestion : complet (sauf paramètres)",           court: "Gestion : complet" },
  { v: "total",   label: "Gestion : tous les droits (co-responsable)",    court: "Co-responsable" },
];

export default function GestionEnseignement({ mode }: Props) {
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const { tr, isAr, locale } = useTraduction();

  const isMadrasa = mode === "madrasa";
  // Texte selon l'établissement : madrasa ou école (les deux traduits)
  const M = (madrasa: string, ecole: string, vars?: Record<string, string | number | null | undefined>) => tr(isMadrasa ? madrasa : ecole, vars);
  const apiName     = isMadrasa ? "madrasa-mgmt" : "school-mgmt";
  const groupEP     = isMadrasa ? "halaqas"      : "classrooms";
  const teacherFld  = isMadrasa ? "enseignant_id" : "professeur_id";

  const V = isMadrasa ? {
    color: "#0891b2", colorDark: "#0e7490",
    emoji: "📖",
    apprenants: "Apprenants", apprenant: "Apprenant",
    groupes: "Halaqas",  groupe: "Halaqa",
    staffLabel: "Personnel", staffSingular: "Enseignant",
    cycles: [{ cycle: "", niveaux: ["Iqra", "Qa'idah", "Débutant", "Juz' Amma", "Hizb", "Hafiz"] }],
    matieres: ["Coran", "Tajwid", "Hadith", "Fiqh", "Arabe", "Histoire islamique", "Morale"],
    roles: ["Directeur", "Cheikh", "Enseignant", "Surveillant", "Administratif", "Autre"],
    fraisTypes: ["Inscription", "Frais mensuels", "Frais annuels", "Examen", "Tenue islamique", "Autre"],
    sourate: true,
  } : {
    color: "#1a8f1a", colorDark: "#156315",
    emoji: "🏫",
    apprenants: "Apprenants", apprenant: "Apprenant",
    groupes: "Classes", groupe: "Classe",
    staffLabel: "Personnel", staffSingular: "Professeur",
    // Parcours complet en Guinée, de la maternelle à l'université
    cycles: [
      { cycle: "Maternelle",  niveaux: ["Petite section", "Moyenne section", "Grande section"] },
      { cycle: "Primaire",    niveaux: ["CP1", "CP2", "CE1", "CE2", "CM1", "CM2"] },
      { cycle: "Collège",     niveaux: ["7ème année", "8ème année", "9ème année", "10ème année"] },
      { cycle: "Lycée",       niveaux: ["11ème année", "12ème année", "Terminale"] },
      { cycle: "Université",  niveaux: ["Licence 1", "Licence 2", "Licence 3", "Master 1", "Master 2", "Doctorat"] },
      { cycle: "Formation professionnelle", niveaux: ["Formation professionnelle / technique"] },
    ],
    // Franco-arabe : les matières arabes et religieuses à côté des matières françaises
    matieres: ["Mathématiques", "Français", "Sciences", "Histoire-Géo", "Anglais", "Arts", "EPS", "Arabe", "Coran", "Éducation islamique", "Autre"],
    roles: ["Directeur(trice)", "Professeur", "Surveillant", "Administratif", "Autre"],
    fraisTypes: ["Inscription", "Mensualité", "Cantine", "Transport", "Fournitures", "Examen", "Autre"],
    sourate: false,
  };

  const niveaux = V.cycles.flatMap(c => c.niveaux);
  // Options groupées par cycle ; un ancien niveau déjà enregistré reste affiché
  const optionsNiveaux = (courant?: string) => (
    <>
      {courant && !niveaux.includes(courant) && <option value={courant}>{tr(courant)}</option>}
      {V.cycles.map(c => c.cycle
        ? <optgroup key={c.cycle} label={tr(c.cycle)}>{c.niveaux.map(n => <option key={n} value={n}>{tr(n)}</option>)}</optgroup>
        : c.niveaux.map(n => <option key={n} value={n}>{tr(n)}</option>))}
    </>
  );

  const NAV: { id: Section; label: string; icon: string }[] = [
    { id: "dashboard",   label: tr("Tableau de bord"),       icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" },
    { id: "apprenants",  label: tr(V.apprenants),             icon: "M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" },
    ...(!isMadrasa ? [{ id: "parents" as Section, label: tr("Parents"), icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" }] : []),
    { id: "staff",       label: tr(V.staffLabel),             icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" },
    { id: "groupes",     label: tr(V.groupes),                icon: "M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" },
    { id: "presences",   label: tr("Présences"),              icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" },
    { id: "cours",       label: tr("Pointage des cours"),     icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" },
    { id: "notes",       label: tr("Notes / Progression"),    icon: "M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" },
    { id: "frais",       label: tr("Frais"),                  icon: "M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" },
    { id: "bulletins",   label: tr("Bulletins"),              icon: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" },
    { id: "bibliotheque", label: tr("Bibliothèque"),          icon: "M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" },
    ...(!isMadrasa ? [
      { id: "inscriptions" as Section, label: tr("Inscriptions"),          icon: "M12 4v16m8-8H4" },
      { id: "avis"         as Section, label: tr("Avis parents/apprenants"),   icon: "M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.783-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" },
    ] : []),
    { id: "photos",        label: tr("🌐 Mon site"),  icon: "M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" },
    { id: "notifications", label: tr("Notifications"),   icon: "M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" },
    { id: "sauvegarde",  label: tr("Sauvegarde"),             icon: "M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" },
    { id: "settings",    label: tr("Paramètres"),             icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z" },
  ];

  const [section, setSection]     = useState<Section>("dashboard");
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768);
  const isMobile = useEcranTelephone(setCollapsed);
  const [tenant, setTenant]       = useState<EtablissementEnseignement | null>(null);
  const [stats, setStats]         = useState<StatsEnseignement | null>(null);
  const [students, setStudents]   = useState<Apprenant[]>([]);
  const [staff, setStaff]         = useState<MembreEquipe[]>([]);
  const [groupes, setGroupes]     = useState<Groupe[]>([]);
  const [attendance, setAttendance] = useState<LignePresence[]>([]);
  const [grades, setGrades]       = useState<Note[]>([]);
  const [fees, setFees]           = useState<Frais[]>([]);
  const [bulletins, setBulletins] = useState<Bulletin[]>([]);
  const [enrollRequests, setEnrollRequests] = useState<DemandeInscription[]>([]);
  // Année scolaire affichée (notes et bulletins) — école seulement
  const [anneeVue, setAnneeVue] = useState(anneeScolaireEnCours());
  const [reviews, setReviews] = useState<AvisEnseignement[]>([]);
  const [search, setSearch]       = useState("");
  const [niveauFilter, setNiveauFilter] = useState("");
  const [attendDate, setAttendDate] = useState(new Date().toISOString().split("T")[0]);
  const [selectedGroup, setSelectedGroup] = useState("");
  const [attendanceView, setAttendanceView] = useState<"appel"|"historique">("appel");
  const [attendanceSummary, setAttendanceSummary] = useState<ResumePresence[]>([]);
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState<string | null>(null);
  const [modal, setModal]         = useState<string | null>(null);
  const [form, setForm]           = useState<FormEnseignement>({});
  const [toast, setToast]         = useState<{ msg: string; ok: boolean } | null>(null);
  const [settingsForm, setSettingsForm] = useState<ParametresEnseignement>({});
  const [settingsSaving, setSettingsSaving] = useState(false);
  // Parents reliés à un élève (un parent peut suivre plusieurs enfants)
  const [parentsDe, setParentsDe] = useState<Apprenant | null>(null);
  const [membres, setMembres]     = useState<MembreEcole[]>([]);
  // Envoyer le lien de l'application à une personne ajoutée (enseignant, employé, parent)
  const [lienPour, setLienPour] = useState<{ prenom: string; telephone?: string | null; email?: string | null; role: string } | null>(null);
  const [nhParent, setNhParent]   = useState("");
  const [parentsBusy, setParentsBusy] = useState(false);
  // Fichier de sauvegarde de l'établissement sur l'appareil (hors connexion)
  const sauvegarde = useSauvegarde(`${config.API_BASE_URL}/${apiName}/${tenantCode}`,
    { code: tenantCode || "", nom: tenant?.name || tenantCode || "", secteur: isMadrasa ? "madrasa" : "ecole" });

  // Dernière écriture gardée sur l'appareil (sans connexion) : le message le dit
  const enAttenteRef = useRef(0);
  const showToast = (msg: string, ok = true) => {
    const horsLigne = ok && Date.now() - enAttenteRef.current < 2000;
    if (horsLigne) enAttenteRef.current = 0;
    setToast({ msg: horsLigne ? `${msg} — ${tr("hors ligne : gardé sur l'appareil, envoyé dès le retour de la connexion")}` : msg, ok });
    setTimeout(() => setToast(null), horsLigne ? 4500 : 3000);
  };

  // Appel au serveur : renvoie toujours un objet (jamais d'exception), avec un
  // message clair si la connexion est coupée ou si le serveur ne répond pas.
  // Sans connexion, la couche hors ligne (utils/offlineSync) lit la copie gardée
  // sur l'appareil et met les enregistrements en file d'attente.
  const appel = useCallback(async <T = ReponseEnseignement>(path: string, init?: RequestInit): Promise<T> => {
    let r: Response;
    try { r = await fetch(`${config.API_BASE_URL}/${apiName}/${tenantCode!}${path}`, { ...init, headers: auth() }); }
    catch { return { success: false, message: "Connexion coupée : rien n'a été enregistré. Réessayez." } as T; }
    const d = await r.json().catch(() => ({ success: false, message: "Le serveur ne répond pas. Réessayez dans un instant." }));
    if (init?.method && init.method !== "GET" && d?.queued) enAttenteRef.current = Date.now();
    return d as T;
  }, [tenantCode, apiName]);

  const get  = useCallback((path: string) => appel(path), [appel]);
  const post = useCallback(<T = ReponseEnseignement>(path: string, body: unknown) => appel<T>(path, { method: "POST", body: JSON.stringify(body) }), [appel]);
  const put  = useCallback((path: string, body: unknown) => appel(path, { method: "PUT", body: JSON.stringify(body) }), [appel]);
  const del  = useCallback((path: string) => appel(path, { method: "DELETE" }), [appel]);

  useEffect(() => {
    const user = getSessionUser();
    if (!user) { navigate(cheminConnexion(), { replace: true }); return; }
    Promise.all([get("/info"), get("/dashboard")])
      .then(([info, dash]) => {
        if (!info.tenant) { setError(trHors(info.message || "Accès refusé.")); return; }
        setTenant(info.tenant);
        setSettingsForm({ name: info.tenant.name, address: info.tenant.address || "", phone: info.tenant.phone || "", email: info.tenant.email || "", description: info.tenant.description || "", horaires: info.tenant.horaires || "", phone_urgence: info.tenant.phone_urgence || "" });
        setStats(dash);
        if (navigator.onLine) prechargerHorsLigne();
      })
      .catch(e => setError(trHors("Impossible de joindre le serveur : {err}", { err: String(e?.message || e) })))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- prechargerHorsLigne est recréée à chaque affichage : la mettre ici relancerait le chargement en boucle
  }, [get, navigate]);

  // Employé qui est aussi enseignant ou parent ici : ses espaces, dans l'application
  const [droitsMembre, setDroitsMembre] = useState<{ enseignant: boolean; parent: boolean } | null>(null);
  useEffect(() => {
    if (!tenant || !tenantCode) return;
    let fini = false;
    droitsMembreEcole(mode, tenantCode).then(d => { if (!fini) setDroitsMembre(d); });
    return () => { fini = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [!!tenant, tenantCode, mode]);

  // Le propriétaire et le co-responsable (« total ») choisissent l'accès de chacun
  const peutDonnerAcces = !tenant?.acces_employe || tenant.acces_employe === "total";

  // Avec internet : chaque liste est lue une fois pour être gardée sur l'appareil
  // (utils/offlineSync), ainsi toute la gestion reste utilisable sans connexion,
  // même les rubriques pas encore ouvertes
  const prechargerHorsLigne = () => {
    const jourConakry = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Conakry" }).format(new Date());
    const listes = ["/students", "/staff", "/grades", "/fees", "/bulletins", "/members", "/bibliotheque",
      `/attendance?date=${new Date().toISOString().split("T")[0]}`, `/pointages?jour=${jourConakry}`,
      ...(isMadrasa ? [] : ["/enroll-requests", "/reviews"])];
    listes.forEach(l => { void get(l); });
    get(`/${groupEP}`).then(d => {
      if (isMadrasa) return;
      (d[groupEP] || []).forEach((g: Groupe) => { void get(`/attendance/summary?classroom_id=${g.id}`); });
    });
  };

  const loadSection = useCallback((s: Section) => {
    setSection(s); setSearch(""); setNiveauFilter("");
    if (window.innerWidth < 768) setCollapsed(true);
    if (s === "dashboard")   { get("/dashboard").then(d => { if (d && d.success !== false) setStats(d); }); }
    const loadG = () => get(`/${groupEP}`).then(d => setGroupes(d[groupEP] || []));
    if (s === "apprenants")  { get("/students").then(d => d.students && setStudents(d.students)); loadG(); }
    if (s === "staff")       { get("/staff").then(d => d.staff && setStaff(d.staff)); }
    if (s === "parents")     { get("/students").then(d => d.students && setStudents(d.students)); get("/members").then(d => d?.success && setMembres(d.members || [])); }
    if (s === "photos")      { loadG(); get("/staff").then(d => d.staff && setStaff(d.staff)); }
    if (s === "groupes")     { loadG(); get("/staff").then(d => d.staff && setStaff(d.staff)); }
    if (s === "presences")   { loadG(); get("/students").then(d => d.students && setStudents(d.students)); }
    if (s === "notes")       { get("/grades").then(d => d.grades && setGrades(d.grades)); get("/students").then(d => d.students && setStudents(d.students)); }
    if (s === "frais")       { get("/fees").then(d => d.fees && setFees(d.fees)); get("/students").then(d => d.students && setStudents(d.students)); }
    if (s === "bulletins")   { get("/bulletins").then(d => d.bulletins && setBulletins(d.bulletins)); }
    if (s === "inscriptions") { get("/enroll-requests").then(d => d.success && setEnrollRequests(d.requests)); }
    if (s === "avis")        { get("/reviews").then(d => d.success && setReviews(d.reviews)); }
  }, [get, groupEP]);

  useEffect(() => {
    // (pas pendant l'appel : les présences cochées non enregistrées resteraient perdues)
    const relire = () => { if (section !== "presences") loadSection(section); };
    window.addEventListener("moftal-offline-synced", relire);
    return () => window.removeEventListener("moftal-offline-synced", relire);
  }, [loadSection, section]);

  const loadAttendance = useCallback((date: string, groupId: string) => {
    if (!groupId) return;
    const g = groupes.find(x => String(x.id) === groupId);
    if (!g) return;
    get(`/attendance?date=${date}`).then(d => {
      const existing: PresenceEnregistree[] = d.attendance || [];
      const gs = students.filter(s => s.is_active !== false && (!isMadrasa && s.classroom_id
        ? String(s.classroom_id) === String(g.id)
        : s.niveau === g.niveau));
      setAttendance(gs.map(s => {
        const rec = existing.find(r => r.student_id === s.id);
        return rec ? { student_id: s.id, prenom: s.prenom, nom: s.nom, statut: rec.statut }
                   : { student_id: s.id, prenom: s.prenom, nom: s.nom, statut: "present" };
      }));
    });
  }, [get, groupes, students, isMadrasa]);

  // L'appel se recharge quand la classe, la date ou la liste des élèves change
  // (les élèves arrivent parfois après le choix de la classe)
  useEffect(() => {
    if (section === "presences" && selectedGroup) loadAttendance(attendDate, selectedGroup);
  }, [section, selectedGroup, attendDate, loadAttendance]);

  // Historique de la classe choisie (rechargé quand on change de classe)
  useEffect(() => {
    if (section !== "presences" || attendanceView !== "historique" || !selectedGroup || isMadrasa) return;
    setAttendanceSummary([]);
    get(`/attendance/summary?classroom_id=${selectedGroup}`).then(d => { if (d.success) setAttendanceSummary(d.summary || []); });
  }, [section, attendanceView, selectedGroup, get, isMadrasa]);

  // Logo converti en PNG 512 px : s'affiche partout et sert d'icône d'application
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    normaliserLogo(file)
      .then(logo => setSettingsForm((f) => ({ ...f, logo_url: logo })))
      .catch(err => alert(tr(err.message)));
  };

  const handleSettingsSave = async () => {
    setSettingsSaving(true);
    try {
      const d = await put("/settings", settingsForm);
      if (d.success) { setTenant(d.tenant); showToast(tr("Paramètres enregistrés")); }
      else showToast(tr(d.message || "Erreur"), false);
    } catch { showToast(tr("Erreur de connexion"), false); }
    finally { setSettingsSaving(false); }
  };

  const submit = async () => {
    setSaving(true);
    try {
      if (modal === "add-apprenant") {
        if (!form.nom || !form.prenom) { showToast(tr("Nom et prénom obligatoires"), false); return; }
        // Le matricule est celui que l'établissement donne déjà à ses apprenants
        if (!isMadrasa && !String(form.numero_matricule || "").trim()) { showToast(tr("Saisissez le matricule de l'apprenant."), false); return; }
        const corps = { ...form, niveau: form.niveau || niveaux[0], ...(isMadrasa ? {} : { classroom_id: form.classroom_id || null }) };
        // Un NuméroH introuvable sur la fiche (parent, élève) est signalé
        const avertir = (d: ReponseEnseignement) => { if (Array.isArray(d.avertissements) && d.avertissements.length) setTimeout(() => showToast(tr(String(d.avertissements[0])), false), 3100); };
        if (form.id) {
          const d = await put(`/students/${form.id}`, corps);
          if (d.success) { setStudents(p => p.map(x => x.id === form.id ? { ...x, ...form } as Apprenant : x)); setModal(null); setForm({}); showToast(M("Apprenant modifié(e)", "Apprenant modifié(e)")); avertir(d); get("/students").then(r => r.students && setStudents(r.students)); }
          else showToast(tr(d.message || "Erreur"), false);
        } else {
          const d = await post("/students", corps);
          if (d.student) { setStudents(p => [d.student, ...p]); setModal(null); setForm({}); showToast(M("Apprenant ajouté(e)", "Apprenant ajouté(e)")); avertir(d); get("/students").then(r => r.students && setStudents(r.students)); }
          else showToast(tr(d.message || "Erreur"), false);
        }
      } else if (modal === "add-parent") {
        // Un parent = un numéro : s'il existe déjà, ses nouveaux enfants s'ajoutent à sa fiche
        const ident = (form.telephone || "").trim();
        if (!ident) { showToast(tr("Indiquez le téléphone (ou le NuméroH) du parent"), false); return; }
        if (!(form.matricules || "").trim()) { showToast(tr("Indiquez le matricule d'au moins un enfant"), false); return; }
        const tel = !/[a-z]/i.test(ident) && ident.replace(/[^0-9]/g, "").length >= 8;
        const d = await post("/members/add", { ...(tel ? { telephone: ident } : { numero_h: ident }), role: "parent", matricules: form.matricules, nom_parent: form.nom_parent });
        if (!d.success) { showToast(tr(d.message || "Erreur"), false); return; }
        { const nomParent = (form.nom_parent || "").trim() || (d.user && d.user.prenom !== "Nouveau" ? `${d.user.prenom || ""} ${d.user.nom || ""}`.trim() : "");
          showToast(nomParent ? tr("Parent relié ({nom})", { nom: nomParent }) : tr("Parent relié")); }
        setLienPour({ prenom: (form.nom_parent || "").split(" ")[0] || "", telephone: tel ? ident : null, role: tr("parent") });
        setModal(null); setForm({});
        get("/members").then(r => r?.success && setMembres(r.members || []));
      } else if (modal === "add-staff") {
        // Le téléphone ou l'e-mail suffit : l'enseignant complète son profil lui-même
        if (!form.telephone?.trim() && !form.email?.trim() && !form.numero_h?.trim() && !(form.nom && form.prenom)) {
          showToast(tr("Indiquez au moins le téléphone, l'e-mail ou le nom de l'enseignant"), false); return;
        }
        if (form.id) {
          const d = await put(`/staff/${form.id}`, { ...form, role: form.role || V.roles[1] });
          if (d.success) { setStaff(p => p.map(x => x.id === form.id ? { ...x, ...form } : x)); setModal(null); setForm({}); showToast(M("Enseignant modifié(e)", "Professeur modifié(e)")); afficherCodePremiereConnexion(d.codePremiereConnexion); }
          else showToast(tr(d.message || "Erreur"), false);
        } else {
          const d = await post<ReponseAjoutEquipe>("/staff", { ...form, role: form.role || V.roles[1] });
          if (d.staff) {
            setStaff(p => [{ ...d.staff, acces_gestion: form.acces_gestion || "aucun" }, ...p]); setModal(null); setForm({}); showToast(M("Enseignant ajouté(e)", "Professeur ajouté(e)"));
            if (d.staff.telephone || d.staff.email) setLienPour({ prenom: d.staff.prenom, telephone: d.staff.telephone, email: d.staff.email, role: tr(d.staff.role || "Enseignant") });
            afficherCodePremiereConnexion(d.codePremiereConnexion);
          }
          else showToast(tr(d.message || "Erreur"), false);
        }
      } else if (modal === "add-groupe") {
        if (!form.nom) { showToast(tr("Nom obligatoire"), false); return; }
        const body: Omit<Partial<Groupe>, "enseignants"> & { enseignants?: number[] } = { nom: form.nom, niveau: form.niveau || niveaux[0], capacite: +(form.capacite || 20) };
        // Sans enseignant choisi : l'enseignant de la classe est retiré
        body[teacherFld] = form.enseignant_id || null;
        if (!isMadrasa) body.enseignants = [...new Set([...(form.enseignants || []).map(Number), ...(form.enseignant_id ? [Number(form.enseignant_id)] : [])])];
        // Photo de la salle (facultative) : montrée sur le site
        if (typeof form.photo_url === "string" && form.photo_url.startsWith("data:")) body.photo_url = form.photo_url;
        if (form.id) {
          const d = await put(`/${groupEP}/${form.id}`, body);
          if (d.success) { setModal(null); setForm({}); showToast(M("Halaqa modifiée", "Classe modifiée")); get(`/${groupEP}`).then(r => setGroupes(r[groupEP] || [])); }
          else showToast(tr(d.message || "Erreur"), false);
        } else {
          const d = await post(`/${groupEP}`, body);
          const created = d[isMadrasa ? "halaqa" : "classroom"];
          if (created) { setModal(null); setForm({}); showToast(M("Halaqa créé(e)", "Classe créé(e)")); get(`/${groupEP}`).then(r => setGroupes(r[groupEP] || [])); }
          else showToast(tr(d.message || "Erreur"), false);
        }
      } else if (modal === "edit-schedule") {
        const d = await put(`/${groupEP}/${form.id}/schedule`, { emploi_du_temps: form.emploi_du_temps || [] });
        if (d.success) { setGroupes(p => p.map(x => x.id === form.id ? { ...x, emploi_du_temps: form.emploi_du_temps } : x)); setModal(null); setForm({}); showToast(tr("Emploi du temps enregistré")); }
        else showToast(tr(d.message || "Erreur"), false);
      } else if (modal === "add-note") {
        if (!form.student_id || !form.matiere || form.note == null || form.note === "" || isNaN(parseFloat(String(form.note)))) { showToast(tr("Apprenant, matière et note obligatoires"), false); return; }
        const body = { ...form, note: parseFloat(String(form.note)), note_max: parseFloat(String(form.note_max || 20)), ...(isMadrasa ? {} : { annee_scolaire: String(form.annee_scolaire || anneeVue).trim() }) };
        if (!isMadrasa && !/^\d{4}-\d{4}$/.test(String(body.annee_scolaire))) { showToast(tr("Année scolaire au format 2025-2026"), false); return; }
        if (!(body.note_max > 0) || body.note < 0 || body.note > body.note_max) { showToast(tr("La note doit être entre 0 et {max}", { max: body.note_max > 0 ? body.note_max : 20 }), false); return; }
        const el = students.find(x => String(x.id) === String(form.student_id));
        const nomEleve = el ? { student_prenom: el.prenom, student_nom: el.nom } : {};
        if (form.id) {
          const d = await put(`/grades/${form.id}`, body);
          if (d.success) { setGrades(p => p.map(x => x.id === form.id ? { ...x, ...body } : x)); setModal(null); setForm({}); showToast(tr("Note modifiée")); }
          else showToast(tr(d.message || "Erreur"), false);
        } else {
          const d = await post("/grades", body);
          if (d.grade) { setGrades(p => [{ ...nomEleve, ...d.grade }, ...p]); setModal(null); setForm({}); showToast(tr("Note enregistrée")); }
          else showToast(tr(d.message || "Erreur"), false);
        }
      } else if (modal === "add-frais" && form.id) {
        if (!form.montant || +form.montant <= 0) { showToast(tr("Montant obligatoire"), false); return; }
        const d = await put(`/fees/${form.id}`, { montant: parseInt(String(form.montant)), type_frais: form.type_frais || V.fraisTypes[1], echeance: form.echeance || null });
        if (d.success) {
          setFees(p => p.map(x => {
            if (x.id !== form.id) return x;
            const montant = parseInt(String(form.montant));
            return { ...x, montant, type_frais: form.type_frais || V.fraisTypes[1], echeance: form.echeance || null, est_paye: (+x.montant_paye || 0) >= montant };
          }));
          setModal(null); setForm({}); showToast(tr("Frais modifié"));
        } else showToast(tr(d.message || "Erreur"), false);
      } else if (modal === "versement") {
        const v = parseInt(String(form.versement));
        if (!v || v <= 0) { showToast(tr("Montant du versement invalide."), false); return; }
        const d = await put(`/fees/${form.id}/pay`, { versement: v });
        if (d.success) {
          setFees(fs => fs.map((x) => {
            if (x.id !== form.id) return x;
            const du = +x.montant || 0;
            const paye = Math.min(du, (+x.montant_paye || 0) + v);
            // Valeurs du serveur quand il a répondu (pas pour une opération gardée hors ligne)
            const serveur = !d.queued && d.fee ? { montant_paye: d.fee.montant_paye, est_paye: d.fee.est_paye, date_paiement: d.fee.date_paiement } : {};
            return { ...x, montant_paye: paye, est_paye: paye >= du, date_paiement: new Date().toISOString(), ...serveur };
          }));
          setModal(null); setForm({}); showToast(tr("Paiement enregistré"));
        } else showToast(tr(d.message || "Erreur : rien n'a été enregistré"), false);
      } else if (modal === "add-frais") {
        if (!form.student_id || !form.montant) { showToast(tr("Apprenant et montant obligatoires"), false); return; }
        const d = await post("/fees", { ...form, montant: parseInt(String(form.montant)), type_frais: form.type_frais || V.fraisTypes[1] });
        const el = students.find(x => String(x.id) === String(form.student_id));
        if (d.fee) { setFees(p => [{ student_prenom: el?.prenom, student_nom: el?.nom, telephone_parent: el?.telephone_parent, ...d.fee } as Frais, ...p]); setModal(null); setForm({}); showToast(tr("Frais ajouté")); }
        else showToast(tr(d.message || "Erreur"), false);
      } else if (modal === "save-presence") {
        const d = await post("/attendance", { date: attendDate, ...(isMadrasa ? {} : { classroom_id: selectedGroup }), records: attendance.map(r => ({ student_id: r.student_id, statut: r.statut })) });
        if (d.success) { setModal(null); showToast(tr("Présences enregistrées")); }
        else showToast(tr(d.message || "Les présences n'ont pas été enregistrées"), false);
      } else if (modal === "gen-bulletin") {
        if (!form.periode) { showToast(tr("Période obligatoire"), false); return; }
        const d = await post("/bulletins/generate", { periode: form.periode, annee: (form.annee || anneeVue).trim(), publish: !!form.publish });
        if (d.success) { showToast(tr("{n} bulletin(s) généré(s)", { n: d.generated })); setModal(null); get("/bulletins").then(b => b.bulletins && setBulletins(b.bulletins)); }
        else showToast(tr(d.message || "Erreur"), false);
      }
    } catch {
      showToast(tr("Connexion coupée : rien n'a été enregistré. Réessayez."), false);
    } finally { setSaving(false); }
  };

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#f8fafc" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 40, height: 40, border: `3px solid #e2e8f0`, borderTopColor: V.color, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 12px" }} />
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        <p style={{ color: "#64748b", fontSize: 14 }}>{M("Chargement de l'espace madrasa…", "Chargement de l'espace école…")}</p>
      </div>
    </div>
  );

  if (!tenant) return <AccesRefuseGestion message={error} couleur={V.color} emoji={V.emoji} />;

  const currentUser = getSessionUser();
  // Espaces de référence (propriétaire « ADMIN-G7 ») : ce sont ceux de l'administrateur,
  // il les utilise comme un pro (Paramètres, bouton « Installer l'application »…)
  const isAdminViewing = isAdmin(currentUser) && tenant.owner_numero_h !== "ADMIN-G7" && currentUser?.numeroH !== tenant.owner_numero_h;
  const currentNav = NAV.find(n => n.id === section)!;

  const filteredStudents = students.filter(s => {
    const q = search.toLowerCase();
    return (!q || `${s.nom} ${s.prenom} ${s.numero_matricule || ""}`.toLowerCase().includes(q)) && (!niveauFilter || s.niveau === niveauFilter);
  });

  const niveauColor = (n: string) => {
    if (!isMadrasa) return "#1a8f1a";
    const map: Record<string, string> = { "Iqra": "#0891b2", "Qa'idah": "#0369a1", "Débutant": "#7c3aed", "Juz' Amma": "#1a8f1a", "Hizb": "#d97706", "Hafiz": "#dc2626" };
    return map[n] || "#64748b";
  };
  const niveauBg = (n: string) => {
    if (!isMadrasa) return "#f0fdf0";
    const map: Record<string, string> = { "Iqra": "#ecfeff", "Qa'idah": "#eff6ff", "Débutant": "#f5f3ff", "Juz' Amma": "#f0fdf0", "Hizb": "#fffbeb", "Hafiz": "#fef2f2" };
    return map[n] || "#f8fafc";
  };

  const chargerMembres = async () => {
    const d = await get("/members");
    if (d?.success) setMembres(d.members || []);
    else showToast(tr(d?.message || "Impossible de charger les parents."), false);
  };

  const ouvrirParents = (s: Apprenant) => { setParentsDe(s); setNhParent(""); chargerMembres(); };

  const parentsDeLEleve = parentsDe
    ? membres.filter((m) => (Array.isArray(m.enfants) ? m.enfants : []).some((e) => Number(e.id) === Number(parentsDe.id)))
    : [];

  const lierParent = async () => {
    if (!parentsDe || !nhParent.trim()) return;
    setParentsBusy(true);
    try {
      const v = nhParent.trim();
      const tel = !/[a-z]/i.test(v) && v.replace(/[^0-9]/g, "").length >= 8;
      const d = await post("/members/add", { ...(tel ? { telephone: v } : { numero_h: v }), role: "parent", linked_student_id: parentsDe.id });
      if (!d.success) { showToast(tr(d.message || "Erreur"), false); return; }
      showToast(d.user && !d.queued && (d.user.prenom || d.user.nom) ? tr("Parent relié ({nom})", { nom: [d.user.prenom, d.user.nom].filter(Boolean).join(" ") }) : tr("Parent relié"));
      afficherCodePremiereConnexion(d.codePremiereConnexion);
      setNhParent(""); await chargerMembres();
    } catch { showToast(tr("Erreur de connexion. Réessayez."), false); }
    finally { setParentsBusy(false); }
  };

  // Retirer en tapant le NuméroH ou le numéro de téléphone du parent
  const chiffres9 = (v: string | null | undefined) => String(v || "").replace(/[^0-9]/g, "").slice(-9);
  const retirerParIdentifiant = () => {
    const v = nhParent.trim();
    if (!v) return;
    const tel = !/[a-z]/i.test(v) && chiffres9(v).length >= 8 ? chiffres9(v) : "";
    const mail = v.includes("@") ? v.toLowerCase() : "";
    const m = parentsDeLEleve.find((p) =>
      tel ? chiffres9(p.telephone_compte) === tel
      : mail ? String(p.email_compte || "").trim().toLowerCase() === mail
      : String(p.numero_h || "").trim().toLowerCase() === v.toLowerCase());
    if (!m) {
      const qui = parentsDe?.prenom || tr("cet apprenant");
      showToast(tel ? tr("Aucun parent de {qui} avec ce numéro de téléphone.", { qui }) : mail ? tr("Aucun parent de {qui} avec cet e-mail.", { qui }) : tr("Aucun parent de {qui} avec ce NuméroH.", { qui }), false);
      return;
    }
    void delierParent(m).then(() => setNhParent(""));
  };

  const delierParent = async (m: MembreEcole) => {
    if (!parentsDe) return;
    const nomParent = [m.prenom, m.nom].filter(Boolean).join(" ") || m.nom_display || m.numero_h;
    if (!confirm(tr("Retirer {eleve} du suivi de {parent} ? Ses autres enfants restent reliés.", { eleve: `${parentsDe.prenom} ${parentsDe.nom}`, parent: nomParent }))) return;
    setParentsBusy(true);
    try {
      const d = await del(`/members/${m.id}/students/${parentsDe.id}`);
      if (!d.success) { showToast(tr(d.message || "Erreur"), false); return; }
      showToast(tr("Enfant retiré de ce parent"));
      await chargerMembres();
    } catch { showToast(tr("Erreur de connexion. Réessayez."), false); }
    finally { setParentsBusy(false); }
  };

  const PARENTS = parentsDe ? (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={e => { if (e.target === e.currentTarget) setParentsDe(null); }}>
      <div style={{ background: "white", borderRadius: 16, padding: "24px 24px", width: "100%", maxWidth: 480, maxHeight: "88vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{tr("👪 Parents de {nom}", { nom: `${parentsDe.prenom} ${parentsDe.nom}` })}</h3>
          <button onClick={() => setParentsDe(null)} aria-label={tr("Fermer")} style={{ background: "none", border: "none", fontSize: 22, cursor: "pointer", color: "#94a3b8" }}>×</button>
        </div>
        {parentsDeLEleve.length === 0
          ? <p style={{ fontSize: 13, color: "#94a3b8", margin: "0 0 14px" }}>{tr("Aucun parent relié pour le moment.")}</p>
          : <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
              {parentsDeLEleve.map((m) => (
                <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: "#0f172a" }}>{[m.prenom, m.nom].filter(Boolean).join(" ") || m.nom_display || m.numero_h}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{m.numero_h}{m.telephone_compte ? ` · 📞 ${m.telephone_compte}` : ""}{(m.enfants?.length || 0) > 1 ? ` · ${tr("{n} enfants suivis", { n: m.enfants.length })}` : ""}</div>
                  </div>
                  <button disabled={parentsBusy} onClick={() => delierParent(m)} style={{ color: "#ef4444", background: "#fef2f2", border: "none", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Retirer")}</button>
                </div>
              ))}
            </div>}
        <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 6px" }}>{tr("Téléphone, e-mail ou NuméroH du parent :")}</p>
        <input value={nhParent} onChange={e => setNhParent(e.target.value)} placeholder={tr("Ex. 620 00 00 00, nom@exemple.com ou G96C1P1…")} inputMode="text"
          style={{ width: "100%", boxSizing: "border-box", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", fontSize: 13, marginBottom: 8 }} />
        <div style={{ display: "flex", gap: 8 }}>
          <button disabled={parentsBusy || !nhParent.trim()} onClick={lierParent}
            style={{ flex: 1, background: V.color, color: "white", border: "none", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: parentsBusy || !nhParent.trim() ? 0.6 : 1 }}>{tr("Relier")}</button>
          <button disabled={parentsBusy || !nhParent.trim()} onClick={retirerParIdentifiant}
            style={{ flex: 1, background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: parentsBusy || !nhParent.trim() ? 0.6 : 1 }}>{tr("Retirer")}</button>
        </div>
      </div>
    </div>
  ) : null;

  // Photo facultative de l'élève / du professeur : réduite dans le téléphone,
  // puis enregistrée dans la base par le serveur
  const champPhoto = (
    <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", flexShrink: 0, background: "#f1f5f9", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: 26 }}>
        {form.photo_url ? <img src={getPhotoUrl(form.photo_url) || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "📷"}
      </div>
      <div>
        <label style={{ ...lbl, display: "block", marginBottom: 6 }}>{tr("Photo (optionnel)")}</label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: `1px solid ${V.color}`, color: V.color, borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
          {form.photo_url ? tr("Changer la photo") : tr("Ajouter une photo")}
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={async e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              const petite = await compressImage(file, 600, 0.8);
              const reader = new FileReader();
              reader.onload = () => setForm((f) => ({ ...f, photo_url: reader.result as string }));
              reader.readAsDataURL(petite);
            } catch { showToast(tr("Cette photo n'a pas pu être lue. Essayez une autre image."), false); }
          }} />
        </label>
      </div>
    </div>
  );

  // Notes et bulletins de l'année scolaire choisie (école)
  const anneeDe = (x: { annee_scolaire?: string | null }) => x.annee_scolaire || anneeScolaireEnCours();
  const notesVues = isMadrasa ? grades : grades.filter(g => anneeDe(g) === anneeVue);
  const bulletinsVus = isMadrasa ? bulletins : bulletins.filter(b => anneeDe(b) === anneeVue);
  const anneesConnues = Array.from(new Set([anneeScolaireEnCours(), anneeVue, ...grades.map(anneeDe), ...bulletins.map(anneeDe)])).sort().reverse();
  const choixAnnee = (
    <div style={{ display:"flex", alignItems:"center", gap:8 }}>
      <label style={{ fontSize:12, fontWeight:600, color:"#64748b" }}>{tr("Année scolaire")}</label>
      <select value={anneeVue} onChange={e=>setAnneeVue(e.target.value)} style={{ border:"1px solid #e2e8f0",borderRadius:8,padding:"6px 10px",fontSize:13,background:"white" }}>
        {anneesConnues.map(a=><option key={a} value={a}>{a}</option>)}
      </select>
    </div>
  );

  // ── Modal ──────────────────────────────────────────────────────────────────
  const MODAL = modal ? (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={e => { if (e.target === e.currentTarget) setModal(null); }}>
      <div style={{ background: "white", borderRadius: 16, padding: "28px 32px", width: "100%", maxWidth: modal === "edit-schedule" ? 640 : 520, maxHeight: "88vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>

        {modal === "add-apprenant" && (<>
          <h3 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 700 }}>{form.id ? M("Modifier l'apprenant", "Modifier l'apprenant") : M("Nouvel apprenant", "Nouvel apprenant")}</h3>
          {champPhoto}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 14 }}>
            {(["Prénom *|prenom|text","Nom *|nom|text","Date de naissance|date_naissance|date","Sexe|sexe|sexe","Tél. parent|telephone_parent|text","Niveau|niveau|niveau","NuméroH|numero_h|text","NuméroH parent|parent_numero_h|text"] as string[]).map(raw => {
              const [label, key, type] = raw.split("|") as [string, ChampTexte, string];
              return (
                <div key={key}>
                  <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr(label)}</label>
                  {type === "sexe" ? (
                    <select value={form[key]||"M"} onChange={e=>setForm((f) =>({...f,[key]:e.target.value}))} className={inp} style={inpSt}>
                      <option value="M">{tr("Masculin")}</option><option value="F">{tr("Féminin")}</option>
                    </select>
                  ) : type === "niveau" ? (
                    <select value={form[key]||niveaux[0]} onChange={e=>setForm((f) =>({...f,[key]:e.target.value}))} className={inp} style={inpSt}>
                      {optionsNiveaux(form[key])}
                    </select>
                  ) : (
                    <input type={type} value={form[key]||""} onChange={e=>setForm((f) =>({...f,[key]:e.target.value}))} className={inp} style={inpSt} />
                  )}
                </div>
              );
            })}
            {!isMadrasa && (<>
              <div>
                <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Classe")}</label>
                <select value={form.classroom_id ?? ""} onChange={e=>{ const g = groupes.find(x => String(x.id) === e.target.value); setForm((f) =>({...f,classroom_id:e.target.value || null, ...(g?.niveau ? { niveau: g.niveau } : {})})); }} className={inp} style={inpSt}>
                  <option value="">{tr("— Aucune —")}</option>
                  {groupes.map(g=><option key={g.id} value={g.id}>{g.nom}</option>)}
                </select>
              </div>
              <div>
                <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Matricule *")}</label>
                <input value={form.numero_matricule || ""} onChange={e=>setForm((f) =>({...f,numero_matricule:e.target.value}))}
                  placeholder={tr("Ex : 2026-0145")} className={inp} style={inpSt} />
              </div>
            </>)}
          </div>
          {!isMadrasa && <p style={{ margin: "10px 0 0", fontSize: 12, color: "#64748b" }}>{tr("Le matricule de l'apprenant le relie à ses parents : tapez-le en ajoutant le parent.")}</p>}
        </>)}

        {modal === "add-parent" && (() => {
          const voulus = (form.matricules || "").split(/[,;\s]+/).map(m => m.trim().toLowerCase()).filter(Boolean);
          const trouves = students.filter(st => st.numero_matricule && voulus.includes(st.numero_matricule.toLowerCase()));
          const inconnus = voulus.filter(m => !students.some(st => (st.numero_matricule || "").toLowerCase() === m));
          return (<>
            <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700 }}>{tr("Ajouter un parent")}</h3>
            <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Téléphone du parent")}</label>
            <input value={form.telephone || ""} onChange={e=>setForm(f=>({...f,telephone:e.target.value}))} inputMode="tel"
              placeholder={tr("Ex : 620 00 00 00 (ou son NuméroH)")} className={inp} style={inpSt} />
            <label style={{ ...lbl, display: "block", margin: "14px 0 4px" }}>{tr("Nom du parent (facultatif)")}</label>
            <input value={form.nom_parent || ""} onChange={e=>setForm(f=>({...f,nom_parent:e.target.value}))}
              placeholder={tr("Ex : Mariama Diallo")} className={inp} style={inpSt} />
            <label style={{ ...lbl, display: "block", margin: "14px 0 4px" }}>{tr("Matricule de ses enfants")}</label>
            <input value={form.matricules || ""} onChange={e=>setForm(f=>({...f,matricules:e.target.value}))}
              placeholder={tr("Ex : ELV-0001, ELV-0002")} className={inp} style={inpSt} />
            {trouves.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                {trouves.map(st => (
                  <div key={st.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, borderRadius: 10, background: "#f0fdf4", border: "1px solid #bbf7d0" }}>
                    <span style={{ width: 36, height: 36, borderRadius: "50%", overflow: "hidden", background: "#dcfce7", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "#166534", flexShrink: 0 }}>
                      {st.photo_url ? <img src={getPhotoUrl(st.photo_url) || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : st.prenom?.charAt(0)}
                    </span>
                    <span style={{ fontSize: 13 }}><b>{st.prenom} {st.nom}</b>{st.classe ? ` — ${st.classe}` : ""}<br /><span style={{ fontFamily: "monospace", fontSize: 11, color: "#64748b" }}>{st.numero_matricule}</span></span>
                    <span style={{ marginInlineStart: "auto", color: "#16a34a", fontWeight: 800 }}>✓</span>
                  </div>
                ))}
              </div>
            )}
            {inconnus.length > 0 && <p style={{ margin: "8px 0 0", fontSize: 12, color: "#dc2626" }}>{tr("Matricule introuvable : {m}", { m: inconnus.join(", ") })}</p>}
            <p style={{ margin: "12px 0 0", fontSize: 12, color: "#64748b" }}>{tr("Un numéro = un seul parent : s'il est déjà enregistré, l'enfant s'ajoute simplement à sa fiche. Le parent suit ses enfants dans l'application de l'école.")}</p>
          </>);
        })()}

        {modal === "add-staff" && (<>
          <h3 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 700 }}>{form.id ? M("Modifier l'enseignant", "Modifier le professeur") : M("Nouvel enseignant", "Nouveau professeur")}</h3>
          {champPhoto}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 14 }}>
            {(["Téléphone|telephone|tel","E-mail|email|email","Prénom|prenom|text","Nom|nom|text","Rôle|role|role","Spécialité / Matière|specialite|mat","NuméroH|numero_h|text"] as string[]).map(raw => {
              const [label, key, type] = raw.split("|") as [string, ChampTexte, string];
              return (
                <div key={key}>
                  <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr(label)}</label>
                  {type === "role" ? (
                    <select value={form[key]||V.roles[1]} onChange={e=>setForm((f) =>({...f,[key]:e.target.value}))} className={inp} style={inpSt}>
                      {/* Rôle enregistré absent de la liste (ex. « Enseignant ») : affiché tel quel, jamais remplacé par le premier choix */}
                      {form[key] && !V.roles.includes(String(form[key])) && <option value={String(form[key])}>{tr(String(form[key]))}</option>}
                      {V.roles.map(r=><option key={r} value={r}>{tr(r)}</option>)}
                    </select>
                  ) : type === "mat" ? (
                    <select value={form[key]||V.matieres[0]} onChange={e=>setForm((f) =>({...f,[key]:e.target.value}))} className={inp} style={inpSt}>
                      {V.matieres.map(m=><option key={m} value={m}>{tr(m)}</option>)}
                    </select>
                  ) : (
                    <input type={type} value={form[key]||""} onChange={e=>setForm((f) =>({...f,[key]:e.target.value}))} className={inp} style={inpSt} />
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Profil affiché sur le site")}</label>
            <textarea value={form.profil || ""} maxLength={600} rows={3} onChange={e=>setForm((f) =>({...f,profil:e.target.value}))}
              placeholder={tr("Ex. Professeur de mathématiques, licence de l'Université de Conakry, 8 ans d'expérience.")} className={inp} style={{ ...inpSt, resize: "vertical", fontFamily: "inherit" }} />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 13, fontWeight: 600, color: "#334155", cursor: "pointer" }}>
            <input type="checkbox" checked={form.sur_site !== false} onChange={e=>setForm((f) =>({...f,sur_site:e.target.checked}))} />
            {tr("Afficher sur le site (photo, nom, matière et profil)")}
          </label>
          {peutDonnerAcces && (
            <div style={{ marginTop: 12 }}>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Accès à la gestion")}</label>
              <select value={form.acces_gestion || "aucun"} onChange={e=>setForm((f) =>({...f,acces_gestion:e.target.value}))} className={inp} style={inpSt}>
                {ACCES_GESTION.map(a=><option key={a.v} value={a.v}>{tr(a.label)}</option>)}
              </select>
            </div>
          )}
          {peutDonnerAcces && !isMadrasa && (
            <div style={{ marginTop: 12, padding: 10, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              <div style={{ ...lbl, marginBottom: 6 }}>{tr("Dans son espace enseignant, pour les élèves de ses classes")}</div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "#334155", cursor: "pointer" }}>
                <input type="checkbox" checked={form.droit_appel === true} onChange={e=>setForm((f) =>({...f,droit_appel:e.target.checked}))} />
                {tr("📋 Faire l'appel")}
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 13, fontWeight: 600, color: "#334155", cursor: "pointer" }}>
                <input type="checkbox" checked={form.droit_notes === true} onChange={e=>setForm((f) =>({...f,droit_notes:e.target.checked}))} />
                {tr("📝 Saisir les notes")}
              </label>
            </div>
          )}
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "#64748b" }}>
            {tr("Le téléphone ou l'e-mail suffit : la personne se connecte avec, choisit son mot de passe et complète elle-même le reste.")}
          </p>
          <p style={{ margin: "6px 0 0", fontSize: 12, color: "#64748b" }}>{tr("Un numéro de téléphone = une seule personne : il n'est jamais enregistré deux fois.")}</p>
        </>)}

        {modal === "add-groupe" && (<>
          <h3 style={{ margin: "0 0 20px", fontSize: 16, fontWeight: 700 }}>{form.id ? M("Modifier la halaqa", "Modifier la classe") : M("Nouvelle halaqa", "Nouvelle classe")}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Nom *")}</label>
              <input value={form.nom||""} onChange={e=>setForm((f) =>({...f,nom:e.target.value}))} placeholder={M("Ex : Halaqa Al-Fajr", "Ex : CM2-A")} className={inp} style={inpSt} />
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Niveau")}</label>
              <select value={form.niveau||niveaux[0]} onChange={e=>setForm((f) =>({...f,niveau:e.target.value}))} className={inp} style={inpSt}>
                {optionsNiveaux(form.niveau)}
              </select>
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Capacité")}</label>
              <input type="number" value={form.capacite||"20"} onChange={e=>setForm((f) =>({...f,capacite:e.target.value}))} className={inp} style={inpSt} />
            </div>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{M("Enseignant responsable", "Professeur responsable")}</label>
              <select value={form.enseignant_id||""} onChange={e=>setForm((f) =>({...f,enseignant_id:e.target.value}))} className={inp} style={inpSt}>
                <option value="">{tr("— Aucun —")}</option>
                {staff.map(s=><option key={s.id} value={s.id}>{s.prenom} {s.nom} ({tr(s.specialite||s.role||"")})</option>)}
              </select>
            </div>
            {!isMadrasa && (
              <div style={{ gridColumn: "1/-1" }}>
                <label style={{ ...lbl, display: "block", marginBottom: 6 }}>{tr("Enseignants de la classe (plusieurs possibles)")}</label>
                {staff.length === 0 ? <p style={{ margin: 0, fontSize: 12, color: "#94a3b8" }}>{tr("Ajoutez d'abord vos professeurs dans Personnel.")}</p> : (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                    {staff.map(s => {
                      const coche = (form.enseignants || []).map(Number).includes(Number(s.id)) || String(form.enseignant_id || "") === String(s.id);
                      return (
                        <label key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", border: `1px solid ${coche ? V.color : "#e2e8f0"}`, borderRadius: 10, background: coche ? "#f0fdf0" : "white", cursor: "pointer", fontSize: 12 }}>
                          <input type="checkbox" checked={coche} onChange={e => setForm(f => {
                            const liste = new Set((f.enseignants || []).map(Number));
                            if (e.target.checked) liste.add(Number(s.id)); else liste.delete(Number(s.id));
                            const principal = !e.target.checked && String(f.enseignant_id || "") === String(s.id) ? "" : f.enseignant_id;
                            return { ...f, enseignants: [...liste], enseignant_id: principal };
                          })} />
                          <span style={{ width: 26, height: 26, borderRadius: "50%", overflow: "hidden", background: "#e2e8f0", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "#64748b" }}>
                            {s.photo_url ? <img src={getPhotoUrl(s.photo_url) || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : s.prenom?.charAt(0)}
                          </span>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontWeight: 600, color: "#0f172a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.prenom} {s.nom}</span>
                            {s.specialite && <span style={{ display: "block", color: "#64748b", fontSize: 11 }}>{tr(s.specialite)}</span>}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 12, color: "#64748b" }}>{tr("Photo de la salle : facultative, elle rend votre site plus vivant.")}</p>
          {champPhoto}
        </>)}

        {modal === "edit-schedule" && (<>
          <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700 }}>{tr("Emploi du temps — {nom}", { nom: form.nom })}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 12, color: "#94a3b8" }}>{tr("Ajoutez les créneaux de cours de la semaine et l’enseignant de chacun : il pourra marquer le début et la fin de son cours.")}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(form.emploi_du_temps || []).map((slot, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 28px", gap: 6, alignItems: "center", padding: 8, border: "1px solid #e2e8f0", borderRadius: 10 }}>
                <select value={slot.jour||"Lundi"} onChange={e=>setForm((f) =>{ const edt=[...f.emploi_du_temps]; edt[i]={...edt[i],jour:e.target.value}; return {...f,emploi_du_temps:edt}; })}
                  style={{ gridColumn:"1 / 3", border:"1px solid #e2e8f0",borderRadius:6,padding:"6px 8px",fontSize:13,fontWeight:700 }}>
                  {["Lundi","Mardi","Mercredi","Jeudi","Vendredi","Samedi"].map(j=><option key={j} value={j}>{tr(j)}</option>)}
                </select>
                <input type="time" value={slot.heure_debut||""} onChange={e=>setForm((f) =>{ const edt=[...f.emploi_du_temps]; edt[i]={...edt[i],heure_debut:e.target.value}; return {...f,emploi_du_temps:edt}; })}
                  style={{ order: 2, minWidth: 0, border:"1px solid #e2e8f0",borderRadius:6,padding:"6px 8px",fontSize:13 }} />
                <input type="time" value={slot.heure_fin||""} onChange={e=>setForm((f) =>{ const edt=[...f.emploi_du_temps]; edt[i]={...edt[i],heure_fin:e.target.value}; return {...f,emploi_du_temps:edt}; })}
                  style={{ order: 3, minWidth: 0, border:"1px solid #e2e8f0",borderRadius:6,padding:"6px 8px",fontSize:13 }} />
                <input list="matieres-edt" value={slot.matiere||""} onChange={e=>setForm((f) =>{ const edt=[...f.emploi_du_temps]; edt[i]={...edt[i],matiere:e.target.value}; return {...f,emploi_du_temps:edt}; })}
                  placeholder={tr("Matière")} style={{ gridColumn:"1 / 2", order: 5, border:"1px solid #e2e8f0",borderRadius:6,padding:"6px 8px",fontSize:12 }} />
                <button onClick={()=>setForm((f) =>({...f,emploi_du_temps:f.emploi_du_temps.filter((_, idx) =>idx!==i)}))}
                  style={{ width:28,height:28,border:"none",background:"#fef2f2",color:"#ef4444",borderRadius:6,cursor:"pointer",fontWeight:700 }}>×</button>
                {(
                  <select value={slot.enseignant_id ? String(slot.enseignant_id) : ""} onChange={e=>setForm((f) =>{ const edt=[...f.emploi_du_temps]; edt[i]={...edt[i],enseignant_id:e.target.value?Number(e.target.value):null}; return {...f,emploi_du_temps:edt}; })}
                    style={{ gridColumn:"2 / -1", order: 6, border:"1px solid #e2e8f0",borderRadius:6,padding:"6px 8px",fontSize:12 }}>
                    <option value="">{tr("— Enseignant de ce cours —")}</option>
                    {staff.map((p) =><option key={p.id} value={String(p.id)}>{p.prenom} {p.nom}{p.numero_h ? "" : ` ${tr("(sans NuméroH)")}`}</option>)}
                  </select>
                )}
              </div>
            ))}
            <datalist id="matieres-edt">{V.matieres.filter(m => m !== "Autre").map(m => <option key={m} value={tr(m)} />)}</datalist>
            <button onClick={()=>setForm((f) =>({...f,emploi_du_temps:[...(f.emploi_du_temps||[]),{jour:"Lundi",heure_debut:"08:00",heure_fin:"09:00",matiere:""}]}))}
              style={{ padding:"8px", border:"1.5px dashed #cbd5e1", borderRadius:8, background:"transparent", color:V.color, cursor:"pointer", fontSize:12, fontWeight:600, marginTop:4 }}>
              {tr("+ Ajouter un créneau")}
            </button>
          </div>
        </>)}

        {modal === "add-note" && (<>
          <h3 style={{ margin: "0 0 20px", fontSize: 16, fontWeight: 700 }}>{form.id ? tr("Modifier la note") : tr("Nouvelle note")}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr(V.apprenant)} *</label>
              <select value={form.student_id||""} disabled={!!form.id} onChange={e=>setForm((f) =>({...f,student_id:e.target.value}))} className={inp} style={inpSt}>
                <option value="">{tr("— Choisir —")}</option>
                {form.id && !students.some(s=>String(s.id)===String(form.student_id)) && <option value={form.student_id}>{form.student_prenom} {form.student_nom}</option>}
                {students.map(s=><option key={s.id} value={s.id}>{s.prenom} {s.nom} — {tr(s.niveau || "")}</option>)}
              </select>
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Matière *")}</label>
              <select value={form.matiere||V.matieres[0]} onChange={e=>setForm((f) =>({...f,matiere:e.target.value}))} className={inp} style={inpSt}>
                {V.matieres.map(m=><option key={m} value={m}>{tr(m)}</option>)}
              </select>
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Période")}</label>
              <select value={form.periode||"Trim 1"} onChange={e=>setForm((f) =>({...f,periode:e.target.value}))} className={inp} style={inpSt}>
                {PERIODES.map(p=><option key={p} value={p}>{tr(p)}</option>)}
              </select>
            </div>
            {!isMadrasa && (
              <div style={{ gridColumn: "1/-1" }}>
                <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Année scolaire")}</label>
                <input value={form.annee_scolaire ?? anneeVue} onChange={e=>setForm((f) =>({...f,annee_scolaire:e.target.value}))} placeholder="2025-2026" className={inp} style={inpSt} />
              </div>
            )}
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Note *")}</label>
              <input type="number" min="0" max="20" step="0.25" value={form.note ?? ""} onChange={e=>setForm((f) =>({...f,note:e.target.value}))} className={inp} style={inpSt} placeholder="0–20" />
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Note max")}</label>
              <input type="number" value={form.note_max||"20"} onChange={e=>setForm((f) =>({...f,note_max:e.target.value}))} className={inp} style={inpSt} />
            </div>
            {V.sourate && (form.matiere === "Coran" || !form.matiere) && (
              <div style={{ gridColumn: "1/-1" }}>
                <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Sourate mémorisée")}</label>
                <input value={form.sourate||""} onChange={e=>setForm((f) =>({...f,sourate:e.target.value}))} placeholder={tr("Ex : Al-Baqara v. 1-50")} className={inp} style={inpSt} />
              </div>
            )}
            <div style={{ gridColumn: "1/-1" }}>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Commentaire")}</label>
              <input value={form.commentaire||""} onChange={e=>setForm((f) =>({...f,commentaire:e.target.value}))} className={inp} style={inpSt} />
            </div>
          </div>
        </>)}

        {modal === "add-frais" && (<>
          <h3 style={{ margin: "0 0 20px", fontSize: 16, fontWeight: 700 }}>{form.id ? tr("Modifier le frais") : tr("Ajouter un frais")}</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr(V.apprenant)} *</label>
              <select value={form.student_id||""} disabled={!!form.id} onChange={e=>setForm((f) =>({...f,student_id:e.target.value}))} className={inp} style={inpSt}>
                <option value="">{tr("— Choisir —")}</option>
                {form.id && !students.some(s=>String(s.id)===String(form.student_id)) && <option value={form.student_id}>{form.student_prenom} {form.student_nom}</option>}
                {students.map(s=><option key={s.id} value={s.id}>{s.prenom} {s.nom}</option>)}
              </select>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div>
                <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Type")}</label>
                <select value={form.type_frais||V.fraisTypes[1]} onChange={e=>setForm((f) =>({...f,type_frais:e.target.value}))} className={inp} style={inpSt}>
                  {V.fraisTypes.map(t=><option key={t} value={t}>{tr(t)}</option>)}
                </select>
              </div>
              <div>
                <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Montant (GNF) *")}</label>
                <input type="number" value={form.montant||""} onChange={e=>setForm((f) =>({...f,montant:e.target.value}))} className={inp} style={inpSt} />
              </div>
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Date d'échéance")}</label>
              <input type="date" value={form.echeance||""} onChange={e=>setForm((f) =>({...f,echeance:e.target.value}))} className={inp} style={inpSt} />
            </div>
          </div>
        </>)}

        {modal === "versement" && (<>
          <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 700 }}>{tr("Encaisser un paiement")}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "#64748b" }}>
            {form.eleve} · {tr(form.type_frais || "")} — {tr("reste {montant}", { montant: fmtMoney(form.reste) })}
          </p>
          <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Montant reçu (GNF) *")}</label>
          <input type="number" min="1" max={form.reste} value={form.versement ?? ""} onChange={e=>setForm((f) =>({...f,versement:e.target.value}))} className={inp} style={inpSt} />
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button onClick={()=>setForm((f) =>({...f,versement:String(f.reste)}))} style={{ padding: "5px 10px", fontSize: 12, borderRadius: 6, border: `1px solid ${V.color}`, color: V.color, background: "white", cursor: "pointer" }}>{tr("Tout le reste")}</button>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 11, color: "#94a3b8" }}>{tr("Un montant plus petit est enregistré comme avance : le reste reste à payer.")}</p>
        </>)}

        {modal === "save-presence" && (<>
          <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700 }}>{tr("Confirmer les présences")}</h3>
          <div style={{ background: "#f0fdf0", borderRadius: 10, padding: "12px 16px", fontSize: 13, color: V.colorDark }}>
            {tr("{p} présents · {a} absents", { p: attendance.filter(r=>r.statut==="present").length, a: attendance.filter(r=>r.statut!=="present").length })}
          </div>
        </>)}

        {modal === "gen-bulletin" && (<>
          <h3 style={{ margin: "0 0 20px", fontSize: 16, fontWeight: 700 }}>{tr("Générer les bulletins")}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Période *")}</label>
              <select value={form.periode||""} onChange={e=>setForm((f) =>({...f,periode:e.target.value}))} className={inp} style={inpSt}>
                <option value="">{tr("— Choisir —")}</option>
                {PERIODES.map(p=><option key={p} value={p}>{tr(p)}</option>)}
              </select>
            </div>
            <div>
              <label style={{ ...lbl, display: "block", marginBottom: 4 }}>{tr("Année scolaire")}</label>
              <input value={form.annee ?? anneeVue} onChange={e=>setForm((f) =>({...f,annee:e.target.value}))} className={inp} style={inpSt} />
            </div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
            <input type="checkbox" checked={!!form.publish} onChange={e=>setForm((f) =>({...f,publish:e.target.checked}))} />
            {tr("Publier et notifier les familles")}
          </label>
        </>)}

        <div style={{ display: "flex", gap: 8, marginTop: 20 }}>
          <button onClick={submit} disabled={saving} style={{ padding: "9px 24px", background: V.color, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 700, fontSize: 13 }}>{saving ? "…" : tr("Enregistrer")}</button>
          <button onClick={()=>{setModal(null);setForm({});}} style={{ padding: "9px 16px", background: "#f1f5f9", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>{tr("Annuler")}</button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="hauteur-ecran" style={{ display: "flex", overflow: "hidden", background: "#f8fafc" }}>
      <DynamicAppManifest
        name={tenant?.name || tr("Gestion")}
        description={M("Gestion madrasa — {nom}", "Gestion école — {nom}", { nom: tenant?.name || "" })}
        startUrl={`/${isMadrasa ? "gestion-madrasa" : "gestion-ecole"}/${tenantCode}`}
        themeColor={V.color}
      />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes fadeIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}`}</style>
      {MODAL}

      {PARENTS}
      {lienPour && tenant && tenantCode && (() => {
        const lien = lienAppGestion(isMadrasa ? "madrasa" : "school", tenantCode);
        const tel = lienPour.telephone ? ` ${lienPour.telephone}` : "";
        const message = tr("Bonjour {prenom} ! {ecole} vous a ajouté(e) comme {role} dans son application. Ouvrez ce lien, connectez-vous avec votre numéro{tel} (la première fois, vous choisissez votre mot de passe), puis installez l'application : {lien}",
          { prenom: lienPour.prenom || "", ecole: tenant.name, role: lienPour.role, tel, lien });
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", zIndex: 9990, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
            onClick={e => { if (e.target === e.currentTarget) setLienPour(null); }}>
            <div style={{ background: "white", borderRadius: 16, padding: 22, width: "100%", maxWidth: 440, boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
              <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 800 }}>📲 {tr("Envoyer le lien de l'application")}</h3>
              <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>
                {tr("{prenom} ouvre ce lien, se connecte avec son numéro et choisit son mot de passe : il arrive directement dans son espace, avec les droits que vous lui avez donnés. Même sans compte Moftal.", { prenom: lienPour.prenom || tr("La personne") })}
              </p>
              <EnvoiLien lien={lien} tenantCode={tenantCode} message={message} telephone={lienPour.telephone} email={lienPour.email} sujet={tr("Application de {ecole}", { ecole: tenant.name })} />
              <button onClick={() => setLienPour(null)} style={{ marginTop: 12, width: "100%", padding: "10px", borderRadius: 10, border: "1px solid #e2e8f0", background: "white", fontWeight: 700, cursor: "pointer" }}>{tr("Fermer")}</button>
            </div>
          </div>
        );
      })()}

      {!isAdminViewing && <ProposerSauvegarde s={sauvegarde} couleur={V.color} />}
      {toast && (
        <div style={{ position: "fixed", top: 20, insetInlineEnd: 20, maxWidth: "calc(100vw - 40px)", boxSizing: "border-box", zIndex: 9999, padding: "12px 20px", borderRadius: 10, background: toast.ok ? V.color : "#ef4444", color: "white", fontSize: 13, fontWeight: 600, boxShadow: "0 4px 20px rgba(0,0,0,0.18)", animation: "fadeIn 0.2s ease" }}>
          {toast.ok ? "✓ " : "⚠ "}{tr(toast.msg)}
        </div>
      )}

      {/* Overlay mobile */}
      {!collapsed && isMobile && (
        <div onClick={() => setCollapsed(true)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 49 }} />
      )}

      {/* ── SIDEBAR ── */}
      <aside style={{ display: "flex", flexDirection: "column", width: collapsed ? (isMobile ? 0 : 64) : 244, flexShrink: 0, transition: "width 0.25s ease", background: "white", borderInlineEnd: "1px solid #e2e8f0", overflow: "hidden", ...(isMobile && !collapsed ? { position: "fixed", top: 0, bottom: 0, insetInlineStart: 0, zIndex: 50, paddingBottom: "env(safe-area-inset-bottom, 0px)" } : {}) }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: collapsed ? "16px 0" : "16px 14px", borderBottom: "1px solid rgba(255,255,255,0.07)", justifyContent: collapsed ? "center" : "flex-start", flexShrink: 0 }}>
          <TenantLogo tenantCode={tenantCode} logoUrl={tenant?.logo_url} fallback={V.emoji} size={36} style={{ background: "#f1f5f9" }} />
          {!collapsed && (
            <div style={{ overflow: "hidden" }}>
              <p style={{ fontWeight: 700, fontSize: 13, color: "#0f172a", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 165 }}>{tenant.name}</p>
            </div>
          )}
        </div>
        <nav style={{ flex: 1, minHeight: 0, padding: "10px 8px", overflowY: "auto" }}>
          {NAV.map(n => {
            const active = section === n.id;
            return (
              <button key={n.id} onClick={()=>loadSection(n.id)} title={collapsed?n.label:undefined}
                style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: collapsed ? "9px 0" : "9px 11px", borderRadius: 8, marginBottom: 2, border: "none", cursor: "pointer", fontSize: 13, fontWeight: active?600:500, justifyContent: collapsed?"center":"flex-start", background: active?`${V.color}14`:"transparent", color: active?V.colorDark:"#334155", boxShadow: active?`inset ${isAr?-2:2}px 0 0 ${V.color}`:"none" }}>
                <svg width="16" height="16" fill="none" stroke={active?V.color:"#64748b"} strokeWidth={active?2.2:1.8} viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d={n.icon} />
                </svg>
                {!collapsed && n.label}
              </button>
            );
          })}
        </nav>
        <div style={{ borderTop: "1px solid #e2e8f0", padding: 8, flexShrink: 0 }}>
          {([["enseignant", "🧑‍🏫", tr("Mes cours"), droitsMembre?.enseignant], ["parent", "👪", tr("Mes enfants"), droitsMembre?.parent]] as const).filter(x => x[3]).map(([page, emoji, label]) => (
            <button key={page} onClick={() => navigate(cheminAppEcole(mode, tenantCode!, page))} title={collapsed ? label : undefined}
              style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: collapsed ? "8px 0" : "8px 11px", borderRadius: 8, border: "none", cursor: "pointer", background: `${V.color}14`, color: V.colorDark, fontSize: 12, fontWeight: 600, justifyContent: collapsed ? "center" : "flex-start", marginBottom: 4 }}>
              {emoji} {!collapsed && label}
            </button>
          ))}
          <button onClick={() => navigate(`/${isMadrasa ? "madrasa" : "ecole"}/${tenantCode}`)}
            title={collapsed ? tr("Voir la vitrine") : undefined}
            style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: collapsed ? "8px 0" : "8px 11px", borderRadius: 8, border: "none", cursor: "pointer", background: "#f1f5f9", color: "#0f172a", fontSize: 12, fontWeight: 600, justifyContent: collapsed ? "center" : "flex-start", marginBottom: 4 }}
            onMouseEnter={e=>{(e.currentTarget as HTMLElement).style.background="#e2e8f0";}} onMouseLeave={e=>{(e.currentTarget as HTMLElement).style.background="#f1f5f9";}}>
            🌐 {!collapsed && tr("Voir la vitrine")}
          </button>
          <button onClick={()=>goToMoftal(navigate)} title={collapsed?tr("Retour sur Moftal"):undefined}
            style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: collapsed ? "8px 0" : "8px 11px", borderRadius: 8, border: "none", cursor: "pointer", background: "transparent", color: "#475569", fontSize: 12, justifyContent: collapsed?"center":"flex-start" }}
            onMouseEnter={e=>{(e.currentTarget as HTMLElement).style.color="#0f172a";}} onMouseLeave={e=>{(e.currentTarget as HTMLElement).style.color="#475569";}}>
            <MoftalMark />
            {!collapsed && tr("Retour sur Moftal")}
          </button>
          <button onClick={()=>setCollapsed(!collapsed)} aria-label={collapsed ? tr("Ouvrir le menu") : tr("Réduire le menu")} style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "100%", padding: "5px 0", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", fontSize: 11, marginTop: 4 }}>
            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" style={{ transform: isAr ? "scaleX(-1)" : undefined }}><path strokeLinecap="round" strokeLinejoin="round" d={collapsed?"M9 5l7 7-7 7":"M15 19l-7-7 7-7"} /></svg>
          </button>
        </div>
      </aside>

      {/* ── MAIN ── */}
      <main style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
        {!isAdminViewing && <BandeauSauvegarde s={sauvegarde} couleur={V.color} ouvrir={() => loadSection("sauvegarde")} />}
        {isAdminViewing && (
          <div style={{ background: V.colorDark, color: "white", padding: "8px 24px", fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            👁 {tr("Mode Administrateur")} · <span style={{ fontFamily: "monospace", fontSize: 11, background: "rgba(255,255,255,0.2)", padding: "1px 6px", borderRadius: 4 }}>{tenant.owner_numero_h}</span>
          </div>
        )}
        <div style={{ background: "white", borderBottom: "1px solid #e2e8f0", padding: isMobile ? "12px 14px" : "16px 28px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {collapsed && (
              <button onClick={() => setCollapsed(false)} aria-label={tr("Ouvrir le menu")}
                style={{ border: "none", background: "transparent", cursor: "pointer", padding: 4, flexShrink: 0, color: "#64748b", display: "flex", alignItems: "center" }}>
                <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
            )}
            <div>
              <h1 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>{currentNav.label}</h1>
              <p style={{ margin: 0, marginTop: 2, fontSize: 12, color: "#94a3b8" }}>{tenant.name} · {new Date().toLocaleDateString(locale,{weekday:"long",day:"numeric",month:"long"})}</p>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <InstallAppButton name={tenant?.name} logoUrl={tenant?.logo_url} themeColor={V.color} />
            {section === "apprenants"  && <button onClick={()=>{setModal("add-apprenant");setForm({});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>+ {M("Nouvel apprenant", "Nouvel apprenant")}</button>}
            {section === "parents"     && <button onClick={()=>{setModal("add-parent");setForm({});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>+ {tr("Ajouter un parent")}</button>}
            {section === "staff"       && <button onClick={()=>{setModal("add-staff");setForm({});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>+ {tr("Ajouter")}</button>}
            {section === "groupes"     && <button onClick={()=>{setModal("add-groupe");setForm({});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>+ {M("Créer une halaqa", "Créer une classe")}</button>}
            {section === "notes"       && <button onClick={()=>{setModal("add-note");setForm({matiere:V.matieres[0],periode:"Trim 1",annee_scolaire:anneeVue});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>+ {tr("Ajouter note")}</button>}
            {section === "frais"       && <button onClick={()=>{setModal("add-frais");setForm({});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>+ {tr("Ajouter frais")}</button>}
            {section === "bulletins" && <button onClick={()=>{setModal("gen-bulletin");setForm({});}} style={{ display:"flex",alignItems:"center",gap:6,padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>⚙ {tr("Générer bulletins")}</button>}
          </div>
        </div>

        <div style={{ padding: isMobile ? 14 : 28, flex: 1 }}>

          {/* ── DASHBOARD ── */}
          {section === "dashboard" && (
            <div style={{ display:"flex",flexDirection:"column",gap:20,animation:"fadeIn 0.2s ease" }}>
              <BoutonRapport base={`${config.API_BASE_URL}/${apiName}/${tenantCode}`} etablissement={tenant || undefined} couleur={V.color} onEmployes={() => loadSection("staff")} />
              {/* KPI Cards */}
              <div className="cartes-chiffres" style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:14 }}>
                {[
                  { label: tr(V.apprenants), val: stats?.totalStudents??0, color: V.color, bg: isMadrasa?"#ecfeff":"#f0fdf0",
                    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> },
                  { label: tr(V.staffLabel), val: stats?.totalStaff??0, color: "#0369a1", bg: "#eff6ff",
                    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> },
                  { label: tr(V.groupes), val: stats?.totalHalaqas??stats?.totalClassrooms??0, color: "#7c3aed", bg: "#f5f3ff",
                    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg> },
                  { label: tr("Présents aujourd'hui"), val: stats?.presentToday??0, color: "#1a8f1a", bg: "#f0fdf0",
                    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg> },
                  { label: tr("Frais collectés (mois)"), val: fmtMoney(stats?.feesCollected), color: "#1a8f1a", bg: "#f0fdf0",
                    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg> },
                  { label: tr("Frais impayés"), val: stats?.unpaidFees??0, color: "#dc2626", bg: "#fef2f2",
                    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg> },
                ].map((s,i) => (
                  <div key={i} style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"16px 18px",borderInlineStart:`4px solid ${s.color}`,boxShadow:"0 1px 4px rgba(0,0,0,0.06)",display:"flex",alignItems:"center",gap:12 }}>
                    <div style={{ width:40,height:40,borderRadius:9,background:s.bg,color:s.color,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}>{s.icon}</div>
                    <div>
                      <div style={{ fontSize:11,fontWeight:600,color:"#64748b",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:4 }}>{s.label}</div>
                      <div style={{ fontSize:22,fontWeight:800,color:"#0f172a",lineHeight:1 }}>{s.val}</div>
                    </div>
                  </div>
                ))}
              </div>
              {/* Financial Banner */}
              <div style={{ background:`linear-gradient(135deg,${isMadrasa?"#0c4a6e,#0e7490":"#14532d,#156315"})`,borderRadius:14,padding:"18px 24px",display:"flex",alignItems:"center",flexWrap:"wrap",gap:20,color:"white" }}>
                <div style={{ width:48,height:48,borderRadius:11,background:"rgba(255,255,255,0.15)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                </div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:12,opacity:0.8,marginBottom:3 }}>{tr("Situation du mois")}</div>
                  <div style={{ fontSize:20,fontWeight:800 }}>{tr("{montant} collectés", { montant: fmtMoney(stats?.feesCollected) })}</div>
                  <div style={{ fontSize:12,opacity:0.7,marginTop:2 }}>{(stats?.unpaidFees??0)>1 ? M("{n} apprenants avec frais impayés", "{n} apprenants avec frais impayés", { n: stats?.unpaidFees??0 }) : M("{n} apprenant avec frais impayés", "{n} apprenant avec frais impayés", { n: stats?.unpaidFees??0 })}</div>
                </div>
                <div style={{ textAlign:"end",opacity:0.9 }}>
                  <div style={{ fontSize:12,marginBottom:2 }}>{tr("Présents")}</div>
                  <div style={{ fontWeight:700 }}>{stats?.presentToday??0}/{stats?.totalStudents??0}</div>
                </div>
              </div>
              {/* Quick Actions */}
              <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"20px 24px",boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                <h3 style={{ margin:"0 0 14px",fontSize:14,fontWeight:700,color:"#0f172a" }}>{tr("Actions rapides")}</h3>
                <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:10 }}>
                  {[
                    {label:tr("Faire l'appel"),    s:"presences" as Section, emoji:"📋"},
                    {label:M("Ajouter un apprenant", "Ajouter un apprenant"), s:"apprenants" as Section, emoji:"👤"},
                    {label:tr("Saisir des notes"), s:"notes" as Section,     emoji:"📝"},
                    {label:tr("Gérer les frais"),  s:"frais" as Section,     emoji:"💰"},
                  ].map(q=>(
                    <button key={q.s} onClick={()=>loadSection(q.s)}
                      style={{ display:"flex",flexDirection:"column",alignItems:"center",gap:6,padding:"14px 8px",background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:10,cursor:"pointer",transition:"all 0.15s" }}
                      onMouseEnter={e=>{(e.currentTarget as HTMLElement).style.borderColor=V.color;(e.currentTarget as HTMLElement).style.background="white";}}
                      onMouseLeave={e=>{(e.currentTarget as HTMLElement).style.borderColor="#e2e8f0";(e.currentTarget as HTMLElement).style.background="#f8fafc";}}>
                      <span style={{ fontSize:24 }}>{q.emoji}</span>
                      <span style={{ fontSize:11,fontWeight:600,color:V.color,textAlign:"center" }}>{q.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── APPRENANTS ── */}
          {section === "apprenants" && (
            <div style={{ display:"flex",flexDirection:"column",gap:16,animation:"fadeIn 0.2s ease" }}>
              <div style={{ display:"flex",flexWrap:"wrap",gap:10 }}>
                <div style={{ flex:"1 1 180px",position:"relative" }}>
                  <svg style={{ position:"absolute",insetInlineStart:10,top:"50%",transform:"translateY(-50%)" }} width="14" height="14" fill="none" stroke="#94a3b8" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                  <input value={search} onChange={e=>setSearch(e.target.value)} placeholder={tr("Rechercher…")} style={{ width:"100%",border:"1px solid #e2e8f0",borderRadius:8,padding:"8px 12px",paddingInlineStart:32,fontSize:13,color:"#0f172a",outline:"none",boxSizing:"border-box" }} />
                </div>
                <select value={niveauFilter} onChange={e=>setNiveauFilter(e.target.value)} style={{ border:"1px solid #e2e8f0",borderRadius:8,padding:"8px 12px",fontSize:13,color:"#475569",outline:"none",background:"white",minWidth:140 }}>
                  <option value="">{tr("Tous les niveaux")}</option>
                  {optionsNiveaux()}
                </select>
              </div>
              <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",overflowX:"auto",boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                <table style={{ width:"100%",borderCollapse:"collapse",fontSize:13 }}>
                  <thead><tr style={{ background:"#f8fafc",borderBottom:"1px solid #e2e8f0" }}>
                    {[tr(V.apprenant),...(!isMadrasa?[tr("Classe")]:[]),tr("Niveau"),tr("Date naissance"),tr("Tél. parent"),tr("Action")].map(h=>(
                      <th key={h} style={{ padding:"10px 16px",textAlign:"start",fontSize:11,fontWeight:600,color:"#64748b",textTransform:"uppercase",letterSpacing:"0.05em",whiteSpace:"nowrap" }}>{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {filteredStudents.length===0 ? (
                      <tr><td colSpan={isMadrasa ? 5 : 6} style={{ padding:"40px 16px",textAlign:"center",color:"#94a3b8" }}>{M("Aucun apprenant trouvé", "Aucun apprenant trouvé")}</td></tr>
                    ) : filteredStudents.map(s=>(
                      <tr key={s.id} style={{ borderBottom:"1px solid #f8fafc" }}
                        onMouseEnter={e=>(e.currentTarget as HTMLElement).style.background="#fafafa"} onMouseLeave={e=>(e.currentTarget as HTMLElement).style.background="transparent"}>
                        <td style={{ padding:"11px 16px" }}>
                          <div style={{ display:"flex",alignItems:"center",gap:8 }}>
                            <div style={{ width:40,height:40,borderRadius:"50%",background:`linear-gradient(135deg,${V.color},${isMadrasa?"#22d3ee":"#4ade80"})`,display:"flex",alignItems:"center",justifyContent:"center",color:"white",fontSize:13,fontWeight:700,flexShrink:0,overflow:"hidden" }}>{s.photo_url ? <img src={getPhotoUrl(s.photo_url) || ""} alt="" style={{ width:"100%",height:"100%",objectFit:"cover" }} /> : s.prenom?.charAt(0)}</div>
                            <div>
                              <div style={{ fontWeight:600,color:"#0f172a" }}>{s.prenom} {s.nom}</div>
                              {s.numero_matricule && <div style={{ fontFamily:"monospace",fontSize:11,color:"#64748b" }}>{s.numero_matricule}</div>}
                            </div>
                          </div>
                        </td>
                        {!isMadrasa && <td style={{ padding:"11px 16px",color:"#334155",fontWeight:600 }}>{s.classe || "—"}</td>}
                        <td style={{ padding:"11px 16px" }}><span style={{ padding:"2px 10px",background:niveauBg(s.niveau),color:niveauColor(s.niveau),borderRadius:20,fontSize:11,fontWeight:700 }}>{tr(s.niveau || "")}</span></td>
                        <td style={{ padding:"11px 16px",color:"#64748b" }}>{s.date_naissance?fmtDate(s.date_naissance):"—"}</td>
                        <td style={{ padding:"11px 16px",color:"#475569" }}>{s.telephone_parent||"—"}</td>
                        <td style={{ padding:"11px 16px" }}>
                          <div style={{ display:"flex", gap:10 }}>
                            <button onClick={()=>{ setForm({ ...s }); setModal("add-apprenant"); }} style={{ color:V.color,background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Modifier")}</button>
                            <button onClick={()=>ouvrirParents(s)} style={{ color:"#7c3aed",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>👪 {tr("Parents")}</button>
                            <button onClick={async()=>{ if(confirm(tr("Retirer {nom} ?", { nom: `${s.prenom} ${s.nom}` }))){const d=await del(`/students/${s.id}`); if(d.success){setStudents(ss=>ss.filter(x=>x.id!==s.id));showToast(tr("Retiré(e)"));} else showToast(tr(d.message||"Erreur"),false); }}} style={{ color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Retirer")}</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredStudents.length>0 && <div style={{ padding:"10px 16px",borderTop:"1px solid #f1f5f9",fontSize:12,color:"#94a3b8" }}>{filteredStudents.length>1 ? M("{n} apprenants", "{n} apprenants", { n: filteredStudents.length }) : M("{n} apprenant", "{n} apprenant", { n: filteredStudents.length })}</div>}
              </div>
            </div>
          )}

          {/* ── PARENTS (reliés à leurs enfants par le matricule) ── */}
          {section === "parents" && (
            <div style={{ display:"flex",flexDirection:"column",gap:12,animation:"fadeIn 0.2s ease" }}>
              {membres.filter(m => m.role === "parent").length === 0 ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"50px 20px",textAlign:"center",color:"#94a3b8" }}>
                  {tr("Aucun parent pour l'instant. Touchez « + Ajouter un parent » : son téléphone et le matricule de ses enfants suffisent.")}
                </div>
              ) : membres.filter(m => m.role === "parent").map(m => (
                <div key={m.id} style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:16,boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                  <div style={{ display:"flex",alignItems:"center",gap:12 }}>
                    <div style={{ width:46,height:46,borderRadius:"50%",overflow:"hidden",background:`linear-gradient(135deg,#7c3aed,#a78bfa)`,display:"flex",alignItems:"center",justifyContent:"center",color:"white",fontWeight:700,flexShrink:0 }}>
                      {m.photo ? <img src={getPhotoUrl(m.photo) || ""} alt="" style={{ width:"100%",height:"100%",objectFit:"cover" }} /> : (m.prenom || m.nom_display || "?").charAt(0)}
                    </div>
                    <div style={{ minWidth:0,flex:1 }}>
                      <div style={{ fontWeight:700,color:"#0f172a" }}>{(String(m.numero_h || "").startsWith("TMP-") ? m.nom_display : null) || [m.prenom, m.nom].filter(Boolean).join(" ") || m.nom_display || tr("Parent")}</div>
                      {m.telephone_compte && <div style={{ fontSize:12,color:"#64748b" }}>📞 {m.telephone_compte}</div>}
                    </div>
                    {m.telephone_compte && <button onClick={()=>setLienPour({ prenom: (String(m.numero_h || "").startsWith("TMP-") ? (m.nom_display || "") : (m.prenom || "")).split(" ")[0], telephone: m.telephone_compte, role: tr("parent") })}
                      style={{ color:"#0369a1",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:700 }}>📲 {tr("Lien")}</button>}
                    <button onClick={async()=>{ if(confirm(tr("Retirer ce parent de l'établissement ?"))){ const d=await del(`/members/${m.id}`); if(d.success){ setMembres(ms=>ms.filter(x=>x.id!==m.id)); showToast(tr("Retiré(e)")); } else showToast(trHors(d.message||"Erreur"),false); } }}
                      style={{ color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Retirer")}</button>
                  </div>
                  <div style={{ display:"flex",flexWrap:"wrap",gap:8,marginTop:12 }}>
                    {(m.enfants || []).map(e => (
                      <span key={e.id} style={{ display:"inline-flex",alignItems:"center",gap:8,padding:"4px 10px 4px 4px",background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:24,fontSize:12 }}>
                        <span style={{ width:30,height:30,borderRadius:"50%",overflow:"hidden",background:"#dcfce7",display:"inline-flex",alignItems:"center",justifyContent:"center",fontWeight:700,color:"#166534" }}>
                          {e.photo_url ? <img src={getPhotoUrl(e.photo_url) || ""} alt="" style={{ width:"100%",height:"100%",objectFit:"cover" }} /> : e.prenom?.charAt(0)}
                        </span>
                        <span><b>{e.prenom} {e.nom}</b>{e.classe ? ` · ${e.classe}` : ""}{e.numero_matricule && <span style={{ display:"block",fontFamily:"monospace",fontSize:10,color:"#64748b" }}>{e.numero_matricule}</span>}</span>
                      </span>
                    ))}
                    <button onClick={()=>{ setForm({ telephone: m.telephone_compte || m.numero_h }); setModal("add-parent"); }}
                      style={{ padding:"4px 12px",border:`1px dashed ${V.color}`,borderRadius:24,background:"white",color:V.color,fontSize:12,fontWeight:700,cursor:"pointer" }}>+ {tr("Enfant")}</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── STAFF ── */}
          {section === "staff" && (
            <div style={{ animation:"fadeIn 0.2s ease" }}>
              {staff.length===0 ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"60px 20px",textAlign:"center",color:"#94a3b8" }}>{M("Aucun enseignant enregistré", "Aucun professeur enregistré")}</div>
              ) : (
                <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:16 }}>
                  {staff.map(s=>(
                    <div key={s.id} style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:20,boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                      <div style={{ display:"flex",alignItems:"center",gap:12,marginBottom:12 }}>
                        <div style={{ width:42,height:42,borderRadius:"50%",background:`linear-gradient(135deg,${V.color},${isMadrasa?"#22d3ee":"#4ade80"})`,display:"flex",alignItems:"center",justifyContent:"center",color:"white",fontWeight:700,fontSize:15,overflow:"hidden",flexShrink:0 }}>{s.photo_url ? <img src={getPhotoUrl(s.photo_url) || ""} alt="" style={{ width:"100%",height:"100%",objectFit:"cover" }} /> : s.prenom?.charAt(0)}</div>
                        <div>
                          <div style={{ fontWeight:700,color:"#0f172a",fontSize:14 }}>{s.prenom} {s.nom}</div>
                          <span style={{ padding:"2px 8px",background:isMadrasa?"#ecfeff":"#f0fdf0",color:V.color,borderRadius:20,fontSize:11,fontWeight:600 }}>{tr(s.role || "")}</span>
                        </div>
                      </div>
                      {s.specialite && <div style={{ marginBottom:10 }}><span style={{ padding:"2px 8px",background:"#f0fdf0",color:"#1a8f1a",borderRadius:4,fontSize:11,fontWeight:600 }}>📚 {tr(s.specialite)}</span></div>}
                      <div style={{ fontSize:12,color:"#64748b",lineHeight:1.8 }}>
                        {s.telephone && <div>📞 {s.telephone}</div>}
                        {s.numero_h && !String(s.numero_h).startsWith("TMP-") && <div style={{ fontFamily:"monospace",color:"#94a3b8",fontSize:11 }}>H: {s.numero_h}</div>}
                      </div>
                      <div style={{ marginTop:8, display:"flex", gap:6, flexWrap:"wrap" }}>
                        {s.sur_site === false
                          ? <span style={{ padding:"2px 8px",background:"#f1f5f9",color:"#64748b",borderRadius:20,fontSize:11,fontWeight:700 }}>{tr("Pas sur le site")}</span>
                          : <span style={{ padding:"2px 8px",background:"#f0fdf4",color:"#166534",borderRadius:20,fontSize:11,fontWeight:700 }}>🌐 {tr("Sur le site")}</span>}
                        {s.sur_site !== false && !s.photo_url && <span style={{ padding:"2px 8px",background:"#fff7ed",color:"#c2410c",borderRadius:20,fontSize:11,fontWeight:700 }}>📷 {tr("Ajoutez sa photo")}</span>}
                      </div>
                      {(s.droit_appel || s.droit_notes) && (
                        <div style={{ marginTop:8, display:"flex", gap:6, flexWrap:"wrap" }}>
                          {s.droit_appel && <span style={{ padding:"2px 8px",background:"#f0fdf4",color:"#166534",borderRadius:20,fontSize:11,fontWeight:700 }}>📋 {tr("Fait l'appel")}</span>}
                          {s.droit_notes && <span style={{ padding:"2px 8px",background:"#f0fdf4",color:"#166534",borderRadius:20,fontSize:11,fontWeight:700 }}>📝 {tr("Saisit les notes")}</span>}
                        </div>
                      )}
                      {s.acces_gestion && s.acces_gestion !== "aucun" && (
                        <div style={{ marginTop:8 }}><span style={{ padding:"2px 8px",background:"#eff6ff",color:"#1d4ed8",borderRadius:20,fontSize:11,fontWeight:700 }}>🔑 {tr(ACCES_GESTION.find(a=>a.v===s.acces_gestion)?.court || "")}</span></div>
                      )}
                      <div style={{ display:"flex", gap:12, marginTop:12 }}>
                        <button onClick={()=>{ setForm({ ...s }); setModal("add-staff"); }} style={{ color:V.color,background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Modifier")}</button>
                        {(s.telephone || s.email) && <button onClick={()=>setLienPour({ prenom: s.prenom, telephone: s.telephone, email: s.email, role: tr(s.role || "Enseignant") })} style={{ color:"#0369a1",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:700 }}>📲 {tr("Envoyer le lien")}</button>}
                        <button onClick={async()=>{ if(confirm(tr("Retirer {nom} ?", { nom: `${s.prenom} ${s.nom}` }))){const d=await del(`/staff/${s.id}`); if(d.success){setStaff(ss=>ss.filter(x=>x.id!==s.id));showToast(tr("Retiré(e)"));} else showToast(trHors(d.message||"Erreur"),false); }}} style={{ color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Retirer")}</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── GROUPES (Halaqas / Classes) ── */}
          {section === "groupes" && (
            <div style={{ animation:"fadeIn 0.2s ease" }}>
              {groupes.length===0 ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"60px 20px",textAlign:"center",color:"#94a3b8" }}>{M("Aucune halaqa créée.", "Aucune classe créée.")}</div>
              ) : (
                <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:16 }}>
                  {groupes.map(g=>{
                    const teacher = staff.find(s=>s.id===(g.enseignant_id||g.professeur_id));
                    const pct = Math.min(100,((g.student_count||0)/(g.capacite||1))*100);
                    return (
                      <div key={g.id} style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:20,boxShadow:"0 1px 3px rgba(0,0,0,0.06)",borderTop:`3px solid ${niveauColor(g.niveau)}` }}>
                        <div style={{ display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:12 }}>
                          <div>
                            <div style={{ fontSize:17,fontWeight:800,color:"#0f172a" }}>{g.nom}</div>
                            <span style={{ padding:"2px 10px",background:niveauBg(g.niveau),color:niveauColor(g.niveau),borderRadius:20,fontSize:11,fontWeight:700,marginTop:4,display:"inline-block" }}>{tr(g.niveau || "")}</span>
                          </div>
                          <div style={{ textAlign:"end" }}>
                            <div style={{ fontSize:26,fontWeight:800,color:niveauColor(g.niveau) }}>{g.student_count||0}</div>
                            <div style={{ fontSize:11,color:"#94a3b8" }}>{tr("/ {n} places", { n: g.capacite })}</div>
                          </div>
                        </div>
                        <div style={{ height:4,background:"#f1f5f9",borderRadius:2,marginBottom:12,overflow:"hidden" }}>
                          <div style={{ height:"100%",width:`${pct}%`,background:niveauColor(g.niveau),borderRadius:2,transition:"width 0.4s ease" }} />
                        </div>
                        {teacher && <div style={{ fontSize:12,color:"#475569",marginBottom:10 }}>👤 {M("Cheikh", "Prof.")} {teacher.prenom} {teacher.nom}</div>}
                        {!isMadrasa && (g.enseignants || []).length > 0 && (
                          <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:10 }}>
                            {(g.enseignants || []).map(e => (
                              <span key={e.id} title={e.specialite ? tr(e.specialite) : undefined} style={{ display:"inline-flex", alignItems:"center", gap:5, padding:"2px 8px 2px 2px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:20, fontSize:11, fontWeight:600, color:"#334155" }}>
                                <span style={{ width:22, height:22, borderRadius:"50%", overflow:"hidden", background:"#e2e8f0", display:"inline-flex", alignItems:"center", justifyContent:"center", fontSize:10 }}>
                                  {e.photo_url ? <img src={getPhotoUrl(e.photo_url) || ""} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} /> : e.prenom?.charAt(0)}
                                </span>
                                {e.prenom} {e.nom}
                              </span>
                            ))}
                          </div>
                        )}
                        {Array.isArray(g.emploi_du_temps) && g.emploi_du_temps.length > 0 && (
                          <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginBottom:10 }}>
                            {g.emploi_du_temps.slice(0,3).map((s, i) =>(
                              <span key={i} style={{ padding:"2px 8px", background:"#eff6ff", color:"#0369a1", borderRadius:10, fontSize:10, fontWeight:600 }}>{isAr ? tr(s.jour || "") : s.jour?.slice(0,3)} {s.heure_debut} {tr(s.matiere || "")}</span>
                            ))}
                            {g.emploi_du_temps.length>3 && <span style={{ fontSize:10, color:"#94a3b8" }}>+{g.emploi_du_temps.length-3}</span>}
                          </div>
                        )}
                        <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
                          <button onClick={()=>{ const { enseignants, ...reste } = g; setForm({ ...reste, enseignant_id: g.enseignant_id || g.professeur_id, enseignants: (enseignants || []).map(e => Number(e.id)) }); setModal("add-groupe"); }} style={{ color:V.color,background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Modifier")}</button>
                          {!isMadrasa && (
                            <button onClick={()=>{ setForm({ id: g.id, nom: g.nom, emploi_du_temps: Array.isArray(g.emploi_du_temps) ? g.emploi_du_temps : [] }); setModal("edit-schedule"); }} style={{ color:"#0369a1",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>📅 {tr("Emploi du temps")}</button>
                          )}
                          <button onClick={async()=>{ if(confirm(tr("Supprimer {nom} ?", { nom: g.nom }))){const d=await del(`/${groupEP}/${g.id}`); if(d.success){setGroupes(gs=>gs.filter(x=>x.id!==g.id));showToast(M("Halaqa supprimée", "Classe supprimée"));} else showToast(tr(d.message||"Erreur"),false); }}} style={{ color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Supprimer")}</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── PRESENCES ── */}
          {section === "presences" && (
            <div style={{ display:"flex",flexDirection:"column",gap:16,animation:"fadeIn 0.2s ease" }}>
              <div style={{ display:"flex",gap:10,flexWrap:"wrap" }}>
                <input type="date" value={attendDate} onChange={e=>setAttendDate(e.target.value || new Date().toISOString().split("T")[0])} style={{ border:"1px solid #e2e8f0",borderRadius:8,padding:"8px 12px",fontSize:13,color:"#0f172a",outline:"none" }} />
                <select value={selectedGroup} onChange={e=>setSelectedGroup(e.target.value)} style={{ border:"1px solid #e2e8f0",borderRadius:8,padding:"8px 12px",fontSize:13,color:"#475569",outline:"none",background:"white",minWidth:180 }}>
                  <option value="">{M("Choisir une halaqa…", "Choisir une classe…")}</option>
                  {groupes.map(g=><option key={g.id} value={g.id}>{g.nom} — {tr(g.niveau || "")}</option>)}
                </select>
                {!isMadrasa && selectedGroup && (
                  <div style={{ display:"flex",gap:4,background:"white",borderRadius:8,padding:4,border:"1px solid #e2e8f0" }}>
                    {([{ id:"appel",label:tr("Appel du jour") },{ id:"historique",label:tr("Historique") }] as { id:"appel"|"historique"; label:string }[]).map(t=>(
                      <button key={t.id} onClick={()=>setAttendanceView(t.id)}
                        style={{ padding:"6px 12px",borderRadius:6,border:"none",cursor:"pointer",fontSize:12,fontWeight:attendanceView===t.id?700:500,background:attendanceView===t.id?V.color:"transparent",color:attendanceView===t.id?"white":"#64748b" }}>
                        {t.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {!selectedGroup ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"48px 20px",textAlign:"center" }}>
                  <div style={{ fontSize:40,marginBottom:12 }}>📋</div>
                  <div style={{ fontSize:13,color:"#94a3b8" }}>{M("Sélectionnez une halaqa pour faire l'appel", "Sélectionnez une classe pour faire l'appel")}</div>
                </div>
              ) : attendanceView === "historique" ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",overflowX:"auto",boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                  <table style={{ width:"100%",borderCollapse:"collapse",fontSize:13 }}>
                    <thead><tr style={{ background:"#f8fafc",borderBottom:"1px solid #e2e8f0" }}>
                      {[tr(V.apprenant),tr("Présences"),tr("Absences"),tr("Taux présence")].map(h=>(
                        <th key={h} style={{ padding:"10px 16px",textAlign:"start",fontSize:11,fontWeight:600,color:"#64748b",textTransform:"uppercase",letterSpacing:"0.05em" }}>{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {attendanceSummary.length===0 ? (
                        <tr><td colSpan={4} style={{ padding:"40px 16px",textAlign:"center",color:"#94a3b8" }}>{M("Aucun historique pour cette halaqa", "Aucun historique pour cette classe")}</td></tr>
                      ) : attendanceSummary.map((s) =>{
                        const total = +s.presences + +s.absences;
                        const pct = total>0 ? Math.round((+s.presences/total)*100) : 0;
                        return (
                          <tr key={s.student_id} style={{ borderBottom:"1px solid #f8fafc" }}>
                            <td style={{ padding:"11px 16px",fontWeight:600,color:"#0f172a" }}>{s.prenom} {s.nom}</td>
                            <td style={{ padding:"11px 16px",color:V.color,fontWeight:700 }}>{s.presences}</td>
                            <td style={{ padding:"11px 16px",color:"#ef4444",fontWeight:700 }}>{s.absences}</td>
                            <td style={{ padding:"11px 16px" }}>
                              <span style={{ padding:"2px 10px",borderRadius:20,fontSize:11,fontWeight:700,background:pct>=80?"#f0fdf0":pct>=50?"#fffbeb":"#fef2f2",color:pct>=80?"#1a8f1a":pct>=50?"#d97706":"#ef4444" }}>{total>0?`${pct}%`:"—"}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",overflow:"hidden",boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                  <div style={{ padding:"14px 20px",borderBottom:"1px solid #f1f5f9",display:"flex",alignItems:"center",justifyContent:"space-between" }}>
                    <div>
                      <span style={{ fontWeight:600,color:"#0f172a",fontSize:14 }}>{tr("Appel du {date}", { date: new Date(attendDate+"T12:00:00").toLocaleDateString(locale,{weekday:"long",day:"numeric",month:"long"}) })}</span>
                      <div style={{ fontSize:11,color:"#94a3b8",marginTop:2 }}>{tr("✅ {p} présents · ❌ {a} absents", { p: attendance.filter(r=>r.statut==="present").length, a: attendance.filter(r=>r.statut!=="present").length })}</div>
                    </div>
                    <button onClick={()=>setModal("save-presence")} style={{ padding:"8px 16px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:600 }}>✓ {tr("Enregistrer")}</button>
                  </div>
                  {attendance.length===0 ? (
                    <div style={{ padding:"40px 20px",textAlign:"center",color:"#94a3b8",fontSize:13 }}>{M("Aucun apprenant dans ce groupe", "Aucun apprenant dans ce groupe")}</div>
                  ) : attendance.map((r, i) =>(
                    <div key={r.student_id} style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 20px",borderBottom:"1px solid #f8fafc" }}>
                      <div style={{ width:32,height:32,borderRadius:"50%",background:r.statut==="present"?isMadrasa?"#ecfeff":"#f0fdf0":"#fef2f2",display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:700,color:r.statut==="present"?V.color:"#ef4444",flexShrink:0 }}>{r.prenom?.charAt(0)}</div>
                      <div style={{ flex:1,fontWeight:600,color:"#0f172a",fontSize:13 }}>{r.prenom} {r.nom}</div>
                      <div style={{ display:"flex",gap:6 }}>
                        {["present","absent","retard"].map(s=>(
                          <button key={s} onClick={()=>setAttendance(at=>at.map((x, j) =>j===i?{...x,statut:s}:x))}
                            style={{ padding:"5px 12px",borderRadius:6,border:"1.5px solid",fontSize:12,fontWeight:600,cursor:"pointer",
                              borderColor:r.statut===s?(s==="present"?V.color:s==="absent"?"#ef4444":"#f59e0b"):"#e2e8f0",
                              background:r.statut===s?(s==="present"?V.color:s==="absent"?"#ef4444":"#f59e0b"):"white",
                              color:r.statut===s?"white":"#94a3b8" }}>
                            {s==="present"?tr("Présent"):s==="absent"?tr("Absent"):tr("Retard")}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── NOTES ── */}
          {section === "notes" && (
            <div style={{ animation:"fadeIn 0.2s ease", display:"flex", flexDirection:"column", gap:12 }}>
              {!isMadrasa && choixAnnee}
              <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",overflowX:"auto",boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                <table style={{ width:"100%",borderCollapse:"collapse",fontSize:13 }}>
                  <thead><tr style={{ background:"#f8fafc",borderBottom:"1px solid #e2e8f0" }}>
                    {[tr(V.apprenant),tr("Matière"),tr("Note"),...(V.sourate?[tr("Sourate")]:[]),tr("Période"),tr("Commentaire"),""].map(h=>(
                      <th key={h} style={{ padding:"10px 16px",textAlign:"start",fontSize:11,fontWeight:600,color:"#64748b",textTransform:"uppercase",letterSpacing:"0.05em",whiteSpace:"nowrap" }}>{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {notesVues.length===0 ? (
                      <tr><td colSpan={V.sourate ? 7 : 6} style={{ padding:"40px 16px",textAlign:"center",color:"#94a3b8" }}>{tr("Aucune note enregistrée")}</td></tr>
                    ) : notesVues.map(g=>{
                      const pct=(+g.note/+g.note_max)*100;
                      const nc=pct>=70?"#1a8f1a":pct>=50?"#d97706":"#ef4444";
                      return (
                        <tr key={g.id} style={{ borderBottom:"1px solid #f8fafc" }}
                          onMouseEnter={e=>(e.currentTarget as HTMLElement).style.background="#fafafa"} onMouseLeave={e=>(e.currentTarget as HTMLElement).style.background="transparent"}>
                          <td style={{ padding:"11px 16px",fontWeight:600,color:"#0f172a" }}>{g.student_prenom} {g.student_nom}</td>
                          <td style={{ padding:"11px 16px" }}><span style={{ padding:"2px 8px",background:isMadrasa?"#ecfeff":"#f0fdf0",color:V.color,borderRadius:4,fontSize:11,fontWeight:600 }}>{tr(g.matiere || "")}</span></td>
                          <td style={{ padding:"11px 16px" }}><span style={{ fontSize:16,fontWeight:800,color:nc }}>{g.note}</span><span style={{ fontSize:11,color:"#94a3b8" }}>/{g.note_max}</span></td>
                          {V.sourate && <td style={{ padding:"11px 16px",color:"#7c3aed",fontSize:12 }}>{g.sourate||"—"}</td>}
                          <td style={{ padding:"11px 16px" }}><span style={{ padding:"2px 8px",background:"#f1f5f9",color:"#475569",borderRadius:20,fontSize:11 }}>{g.periode ? tr(g.periode) : "—"}</span></td>
                          <td style={{ padding:"11px 16px",color:"#94a3b8",fontSize:12 }}>{g.commentaire||"—"}</td>
                          <td style={{ padding:"11px 16px" }}>
                            <div style={{ display:"flex", gap:10 }}>
                              <button onClick={()=>{ setForm({ ...g }); setModal("add-note"); }} style={{ color:V.color,background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Modif.")}</button>
                              <button onClick={async()=>{ if(confirm(tr("Supprimer cette note ?"))){const d=await del(`/grades/${g.id}`); if(d.success){setGrades(gs=>gs.filter(x=>x.id!==g.id));showToast(tr("Note supprimée"));} else showToast(tr(d.message||"Erreur"),false); }}} style={{ color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Suppr.")}</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── FRAIS ── */}
          {section === "frais" && (
            <div style={{ display:"flex",flexDirection:"column",gap:16,animation:"fadeIn 0.2s ease" }}>
              <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:12 }}>
                {[
                  { label:tr("Total facturé"),  val:fmtMoney(fees.reduce((s,f)=>s+ +f.montant,0)),                             color:"#0369a1", bg:"#eff6ff" },
                  { label:tr("Total encaissé"), val:fmtMoney(fees.reduce((s,f)=>s+payeDe(f),0)),                              color:"#1a8f1a", bg:"#f0fdf0" },
                  { label:tr("Reste à payer"),  val:fmtMoney(fees.reduce((s,f)=>s+Math.max(0,(+f.montant||0)-payeDe(f)),0)), color:"#dc2626", bg:"#fef2f2" },
                ].map((c,i)=>(
                  <div key={i} style={{ background:"white",borderRadius:10,border:"1px solid #e2e8f0",padding:"14px 16px",borderInlineStart:`3px solid ${c.color}` }}>
                    <div style={{ fontSize:11,fontWeight:600,color:"#64748b",textTransform:"uppercase",letterSpacing:"0.05em",marginBottom:6 }}>{c.label}</div>
                    <div style={{ fontSize:16,fontWeight:700,color:c.color }}>{c.val}</div>
                  </div>
                ))}
              </div>
              <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",overflowX:"auto",boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                <table style={{ width:"100%",borderCollapse:"collapse",fontSize:13 }}>
                  <thead><tr style={{ background:"#f8fafc",borderBottom:"1px solid #e2e8f0" }}>
                    {[tr(V.apprenant),tr("Type"),tr("Montant"),tr("Échéance"),tr("Statut"),tr("Action")].map(h=>(
                      <th key={h} style={{ padding:"10px 14px",textAlign:"start",fontSize:11,fontWeight:600,color:"#64748b",textTransform:"uppercase",letterSpacing:"0.05em",whiteSpace:"nowrap" }}>{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {fees.length===0 ? (
                      <tr><td colSpan={6} style={{ padding:"40px 16px",textAlign:"center",color:"#94a3b8" }}>{tr("Aucun frais enregistré")}</td></tr>
                    ) : fees.map(f=>(
                      <tr key={f.id} style={{ borderBottom:"1px solid #f8fafc" }}
                        onMouseEnter={e=>(e.currentTarget as HTMLElement).style.background="#fafafa"} onMouseLeave={e=>(e.currentTarget as HTMLElement).style.background="transparent"}>
                        <td style={{ padding:"11px 14px",fontWeight:600,color:"#0f172a" }}>{f.student_prenom} {f.student_nom}</td>
                        <td style={{ padding:"11px 14px",color:"#475569" }}>{tr(f.type_frais || "")}</td>
                        <td style={{ padding:"11px 14px",fontWeight:700,color:"#0f172a",whiteSpace:"nowrap" }}>{fmtMoney(f.montant)}{!f.est_paye && payeDe(f) > 0 && <div style={{ fontSize:11,fontWeight:500,color:"#dc2626" }}>{tr("reste {montant}", { montant: fmtMoney(+f.montant - payeDe(f)) })}</div>}</td>
                        <td style={{ padding:"11px 14px",color:"#64748b" }}>{f.echeance?fmtDate(f.echeance):"—"}</td>
                        <td style={{ padding:"11px 14px" }}><span style={{ padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:600,background:f.est_paye?"#f0fdf0":payeDe(f)>0?"#fffbeb":"#fef2f2",color:f.est_paye?"#1a8f1a":payeDe(f)>0?"#b45309":"#dc2626",whiteSpace:"nowrap" }}>{f.est_paye?tr("✓ Payé"):payeDe(f)>0?tr("Avance {montant}", { montant: fmtMoney(payeDe(f)) }):tr("Impayé")}</span></td>
                        <td style={{ padding:"11px 14px" }}>
                          <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                            {!f.est_paye && !isMadrasa && (
                              <button onClick={()=>{ setForm({ id: f.id, type_frais: f.type_frais, eleve: `${f.student_prenom || ""} ${f.student_nom || ""}`.trim(), reste: Math.max(0, (+f.montant||0) - payeDe(f)), versement: String(Math.max(0, (+f.montant||0) - payeDe(f))) }); setModal("versement"); }} style={{ padding:"5px 10px",background:V.color,color:"white",border:"none",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("Encaisser")}</button>
                            )}
                            {!f.est_paye && isMadrasa && (
                              <button onClick={async()=>{ if(!confirm(tr("Encaisser {montant} pour {eleve} ?", { montant: fmtMoney(+f.montant), eleve: `${f.student_prenom || ""} ${f.student_nom || ""}`.trim() }))) return; const d=await put(`/fees/${f.id}/pay`,{}); if(d.success){setFees(fs=>fs.map((x) =>x.id===f.id?{...x,est_paye:true,montant_paye:x.montant,date_paiement:new Date().toISOString(),...(d.fee||{}),student_prenom:x.student_prenom,student_nom:x.student_nom,telephone_parent:x.telephone_parent}:x));showToast(tr("Paiement enregistré"));} else showToast(tr(d.message || "Erreur : rien n'a été enregistré"), false); }} style={{ padding:"5px 10px",background:V.color,color:"white",border:"none",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("Encaisser")}</button>
                            )}
                            {!f.est_paye && (
                              <button onClick={() => envoyerRappel(tenantCode, f.telephone_parent, tr(f.echeance
                                ? "Bonjour, {etab} vous rappelle que {frais} de {eleve} ({reste} restant à payer) sont à régler avant le {date}. Merci."
                                : "Bonjour, {etab} vous rappelle que {frais} de {eleve} ({reste} restant à payer) restent à régler. Merci.", {
                                etab: tenant?.name || tr("l'établissement"),
                                frais: f.type_frais ? tr(f.type_frais) : tr("les frais"),
                                eleve: `${f.student_prenom || ""} ${f.student_nom || ""}`.trim(),
                                reste: gnfTexte(+f.montant - (+f.montant_paye || 0)),
                                date: f.echeance ? dateTexte(f.echeance) : "",
                              }))} style={{ padding:"5px 10px",background:"#f0fdf4",color:"#15803d",border:"1px solid #bbf7d0",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>📲 {tr("Rappel")}</button>
                            )}
                            {!isMadrasa && (
                              <button onClick={()=>{ setForm({ ...f, montant: String(f.montant ?? ""), echeance: f.echeance ? String(f.echeance).slice(0,10) : "" }); setModal("add-frais"); }} style={{ padding:"5px 10px",background:"white",color:V.color,border:`1px solid ${V.color}55`,borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("Modifier")}</button>
                            )}
                            {!isMadrasa && (
                              <button onClick={async()=>{ if(!confirm(payeDe(f) > 0
                                  ? tr("Supprimer ce frais ? {montant} ont déjà été encaissés : ils disparaîtront aussi du rapport.", { montant: fmtMoney(payeDe(f)) })
                                  : tr("Supprimer ce frais ?"))) return;
                                const d=await del(`/fees/${f.id}`); if(d.success){ setFees(fs=>fs.filter((x) =>x.id!==f.id)); showToast(tr("Frais supprimé")); } else showToast(tr(d.message||"Erreur"),false); }}
                                style={{ padding:"5px 10px",background:"#fef2f2",color:"#ef4444",border:"1px solid #fecaca",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("Suppr.")}</button>
                            )}
                            {payeDe(f) > 0 && (
                              <button onClick={() => printFeeReceipt(f, tenant, V.color)} style={{ padding:"5px 10px",background:"#f8fafc",color:"#475569",border:"1px solid #e2e8f0",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>🖨 {tr("Reçu")}</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── BULLETINS ── */}
          {section === "bulletins" && (
            <div style={{ animation:"fadeIn 0.2s ease", display:"flex", flexDirection:"column", gap:12 }}>
              {!isMadrasa && choixAnnee}
              {bulletinsVus.length===0 ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"60px 20px",textAlign:"center" }}>
                  <div style={{ fontSize:48,marginBottom:12 }}>📋</div>
                  <div style={{ fontSize:14,fontWeight:600,color:"#0f172a",marginBottom:6 }}>{tr("Aucun bulletin généré")}</div>
                  <div style={{ fontSize:13,color:"#94a3b8",marginBottom:20 }}>{M("Saisissez des notes puis générez les bulletins de progression islamique.", "Saisissez des notes puis générez les bulletins de progression scolaire.")}</div>
                  <button onClick={()=>{setModal("gen-bulletin");setForm({});}} style={{ padding:"9px 20px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontWeight:600,fontSize:13 }}>⚙ {tr("Générer maintenant")}</button>
                </div>
              ) : (
                <div style={{ display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(300px,1fr))",gap:16 }}>
                  {bulletinsVus.map(b=>{
                    const mention=b.mention||"—";
                    const mc=mention.includes("Excellent")?"#1a8f1a":mention.includes("Très")?"#0891b2":mention.includes("Bien")?"#7c3aed":"#d97706";
                    return (
                      <div key={b.id} style={{ background:"white",borderRadius:12,border:`1px solid ${b.is_published?"#a5f3fc":"#e2e8f0"}`,padding:20,boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                        <div style={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:12 }}>
                          <div>
                            <div style={{ fontWeight:700,fontSize:14,color:"#0f172a" }}>{b.student_prenom} {b.student_nom}</div>
                            <div style={{ fontSize:12,color:"#94a3b8",marginTop:2 }}>{tr(b.niveau || "")} · {tr(b.periode || "")} — {b.annee_scolaire}</div>
                          </div>
                          <span style={{ padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:700,background:b.is_published?"#ecfeff":"#f8fafc",color:b.is_published?V.color:"#94a3b8" }}>{b.is_published?tr("✓ Publié"):tr("Brouillon")}</span>
                        </div>
                        <div style={{ display:"flex",alignItems:"center",gap:12,padding:"10px 14px",background:"#f8fafc",borderRadius:8 }}>
                          <div>
                            <div style={{ fontSize:11,color:"#94a3b8" }}>{tr("Moyenne générale")}</div>
                            <div style={{ fontSize:22,fontWeight:800,color:mc }}>{b.moyenne_generale != null ? `${b.moyenne_generale}/20` : "—"}</div>
                          </div>
                          <div style={{ flex:1,textAlign:"end" }}>
                            <span style={{ fontSize:12,fontWeight:600,color:mc,background:"white",border:`1px solid ${mc}22`,padding:"4px 10px",borderRadius:6 }}>{tr(mention)}</span>
                          </div>
                        </div>
                        <div style={{ display:"flex", gap:8, marginTop:12 }}>
                          {!b.is_published && (
                            <button onClick={async()=>{ const d=await put(`/bulletins/${b.id}/publish`,{}); if(d.success){setBulletins(bs=>bs.map((x) =>x.id===b.id?{...x,is_published:true}:x));showToast(tr("Bulletin publié"));} else showToast(tr(d.message || "Erreur : rien n'a été enregistré"), false); }} style={{ flex:1,padding:"8px 0",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontWeight:600,fontSize:13 }}>{tr("Publier & notifier")}</button>
                          )}
                          <button onClick={async () => {
                            const d = await get(`/grades?student_id=${b.student_id}&periode=${encodeURIComponent(b.periode || "")}`);
                            const notes = (d.grades || []).filter((g) => String(g.student_id) === String(b.student_id) && (g.periode || "") === (b.periode || "")
                              && (!b.annee_scolaire || !g.annee_scolaire || g.annee_scolaire === b.annee_scolaire));
                            printBulletin(b, tenant?.name || "", V.color, tenant?.logo_url, notes);
                          }} style={{ padding:"8px 14px",background:"#f8fafc",color:"#475569",border:"1px solid #e2e8f0",borderRadius:8,cursor:"pointer",fontWeight:600,fontSize:13 }} title={tr("Imprimer")} aria-label={tr("Imprimer")}>🖨</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── INSCRIPTIONS EN LIGNE ── */}
          {section === "inscriptions" && (
            <div style={{ display:"flex",flexDirection:"column",gap:12,animation:"fadeIn 0.2s ease" }}>
              {enrollRequests.length===0 ? (
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"60px 20px",textAlign:"center",color:"#94a3b8" }}>{tr("Aucune demande de pré-inscription reçue depuis la vitrine")}</div>
              ) : enrollRequests.map((r) => (
                <div key={r.id} style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"16px 20px",boxShadow:"0 1px 3px rgba(0,0,0,0.06)",opacity:r.statut==="nouvelle"?1:0.6 }}>
                  <div style={{ display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12,flexWrap:"wrap" }}>
                    <div>
                      <div style={{ fontWeight:700,color:"#0f172a",fontSize:14 }}>{r.nom_enfant} {r.niveau_souhaite && <span style={{ fontWeight:500,color:"#64748b",fontSize:12 }}>· {tr(r.niveau_souhaite)}</span>}</div>
                      <div style={{ fontSize:12,color:"#64748b",marginTop:4 }}>{tr("Parent : {nom}", { nom: r.nom_parent || "—" })} · {r.telephone_parent} {r.date_naissance ? `· ${tr("Né(e) le {date}", { date: fmtDate(r.date_naissance) })}` : ""}</div>
                    </div>
                    {r.statut==="nouvelle" ? (
                      <div style={{ display:"flex",gap:6,flexShrink:0 }}>
                        <button onClick={async()=>{ const d=await put(`/enroll-requests/${r.id}/convert`,{}); if(d.success){setEnrollRequests(rs=>rs.map(x=>x.id===r.id?{...x,statut:"converti"}:x));showToast(M("Apprenant créé(e)", "Élève créé(e)"));} else showToast(tr(d.message || "Erreur : rien n'a été enregistré"), false); }} style={{ padding:"6px 12px",background:V.color,color:"white",border:"none",borderRadius:8,cursor:"pointer",fontSize:12,fontWeight:700 }}>{tr("Inscrire")}</button>
                        <button onClick={async()=>{ if(!confirm(tr("Rejeter la demande de {nom} ?", { nom: r.nom_enfant }))) return; const d=await put(`/enroll-requests/${r.id}/reject`,{}); if(d.success){ setEnrollRequests(rs=>rs.map(x=>x.id===r.id?{...x,statut:"rejetee"}:x)); showToast(tr("Demande rejetée")); } else showToast(tr(d.message||"Erreur"),false); }} style={{ padding:"6px 12px",background:"#fef2f2",color:"#ef4444",border:"1px solid #fecaca",borderRadius:8,cursor:"pointer",fontSize:12,fontWeight:600 }}>{tr("Rejeter")}</button>
                      </div>
                    ) : (
                      <span style={{ padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:600,background:r.statut==="converti"?"#f0fdf0":"#fef2f2",color:r.statut==="converti"?"#1a8f1a":"#ef4444",flexShrink:0 }}>{r.statut==="converti"?tr("✓ Inscrit(e)"):tr("Rejetée")}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── AVIS PARENTS / ÉLÈVES ── */}
          {section === "cours" && tenantCode && <PointageCours tenantCode={tenantCode} apiName={apiName} couleur={V.color} />}
          {section === "bibliotheque" && tenantCode && <BibliothequeGestion tenantCode={tenantCode} apiName={apiName} couleur={V.color} />}
          {section === "photos" && tenantCode && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Ce que le site montre, venu de la gestion : à compléter ici ou dans chaque rubrique */}
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 16 }}>
                <p style={{ margin: "0 0 10px", fontWeight: 800, fontSize: 15, color: "#0f172a" }}>{tr("🌐 Votre site se remplit avec votre gestion")}</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
                  {[
                    { icone: "👨‍🏫", titre: tr(V.staffLabel), detail: tr("{n} sur le site, dont {p} avec photo", { n: staff.filter(x => x.sur_site !== false).length, p: staff.filter(x => x.sur_site !== false && x.photo_url).length }), aller: "staff" as Section },
                    { icone: "🏫", titre: tr(V.groupes), detail: tr("{n} proposée(s), {p} avec photo", { n: groupes.length, p: groupes.filter((g) => g.photo_url).length }), aller: "groupes" as Section },
                    { icone: "📚", titre: tr("Matières"), detail: tr("Celles de vos enseignants (fiche Personnel → Matière)"), aller: "staff" as Section },
                  ].map(c => (
                    <button key={c.titre} onClick={() => loadSection(c.aller)}
                      style={{ textAlign: "start", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", cursor: "pointer" }}>
                      <div style={{ fontWeight: 800, fontSize: 14, color: "#0f172a" }}>{c.icone} {c.titre}</div>
                      <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{c.detail}</div>
                      <div style={{ fontSize: 12, color: V.color, fontWeight: 700, marginTop: 4 }}>{tr("Compléter →")}</div>
                    </button>
                  ))}
                </div>
              </div>
              <CoordonneesSite tenantCode={tenantCode} couleur={V.color} lienSite={`/${isMadrasa ? "madrasa" : "ecole"}/${tenantCode}`} />
              <ValeursSite tenantCode={tenantCode} couleur={V.color} />
              <PhotosSite tenantCode={tenantCode} apiName={apiName} couleur={V.color} lienSite={`/${isMadrasa ? "madrasa" : "ecole"}/${tenantCode}`} />
            </div>
          )}
          {section === "notifications" && tenantCode && <NotificationsApp tenantCode={tenantCode} apiName={apiName} couleur={V.color} />}

          {section === "avis" && (() => {
            const approved = reviews.filter((r) => r.statut === "approuve");
            const moyenne = approved.length ? (approved.reduce((s:number,r) => s + r.note, 0) / approved.length).toFixed(1) : "—";
            return (
              <div style={{ display:"flex",flexDirection:"column",gap:16,animation:"fadeIn 0.2s ease" }}>
                <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"16px 20px",display:"flex",alignItems:"center",gap:16 }}>
                  <div style={{ fontSize:28,fontWeight:800,color:V.colorDark }}>{moyenne}<span style={{ fontSize:14,color:"#94a3b8",fontWeight:500 }}> / 5</span></div>
                  <div style={{ fontSize:13,color:"#64748b" }}>{tr(approved.length>1 ? "{n} avis publiés · {m} en attente" : "{n} avis publié · {m} en attente", { n: approved.length, m: reviews.filter((r) =>r.statut==="en_attente").length })}</div>
                </div>
                {reviews.length===0 ? (
                  <div style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:"60px 20px",textAlign:"center",color:"#94a3b8" }}>{tr("Aucun avis reçu")}</div>
                ) : reviews.map((r) => (
                  <div key={r.id} style={{ background:"white",borderRadius:12,border:"1px solid #e2e8f0",padding:18,boxShadow:"0 1px 3px rgba(0,0,0,0.06)" }}>
                    <div style={{ display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:8,flexWrap:"wrap" }}>
                      <div>
                        <div style={{ color:"#f59e0b",fontSize:15,marginBottom:4 }}>{"★".repeat(r.note)}{"☆".repeat(5-r.note)}</div>
                        <div style={{ fontWeight:700,color:"#0f172a",fontSize:14 }}>{r.nom_auteur || tr("Anonyme")}</div>
                        {r.commentaire && <p style={{ fontSize:13,color:"#475569",marginTop:8 }}>{r.commentaire}</p>}
                      </div>
                      <div style={{ display:"flex",gap:6,flexShrink:0 }}>
                        {r.statut==="en_attente" && <button onClick={async()=>{ const d=await put(`/reviews/${r.id}`,{statut:"approuve"}); if(d.success){ setReviews(rs=>rs.map((x) =>x.id===r.id?{...x,statut:"approuve"}:x)); showToast(tr("Avis publié")); } else showToast(tr(d.message||"Erreur"),false); }} style={{ padding:"5px 12px",background:"#f0fdf0",color:"#1a8f1a",border:"1px solid #bbf7bb",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("Approuver")}</button>}
                        <button onClick={async()=>{ if(confirm(tr("Supprimer cet avis ?"))){const d=await del(`/reviews/${r.id}`); if(d.success){ setReviews(rs=>rs.filter((x) =>x.id!==r.id)); showToast(tr("Avis supprimé")); } else showToast(tr(d.message||"Erreur"),false);} }} style={{ padding:"5px 12px",background:"#fef2f2",color:"#ef4444",border:"1px solid #fecaca",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("Supprimer")}</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}

          {section === "sauvegarde" && <PanneauSauvegarde s={sauvegarde} couleur={V.color} />}

          {/* ── PARAMÈTRES ── */}
          {section === "settings" && (
            <div style={{ maxWidth: 680, display: "flex", flexDirection: "column", gap: 20 }}>
              <TenantCodeCard code={tenantCode} />
              <ParametreLangue />
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "24px 28px", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{tr("Logo")}</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                  <div style={{ width: 80, height: 80, borderRadius: 14, border: `2px solid ${V.color}44`, background: "#f8fafc", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                    <TenantLogo tenantCode={tenantCode} logoUrl={settingsForm.logo_url || tenant?.logo_url} fallback={V.emoji} size={80} radius={14} />
                  </div>
                  <div>
                    <label htmlFor="logo-upload-ens" style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 16px", background: V.color, color: "white", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                      {tr("Choisir un logo")}
                    </label>
                    <input id="logo-upload-ens" type="file" accept="image/*" style={{ display: "none" }} onChange={handleLogoUpload} />
                    <p style={{ margin: "6px 0 0", fontSize: 11, color: "#94a3b8" }}>{tr("PNG, JPG ou SVG · appliqué partout dans votre gestion")}</p>
                  </div>
                </div>
              </div>

              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "24px 28px", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{tr("Informations")}</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div>
                    <label style={lbl}>{tr("Nom")}</label>
                    <input className={inp} style={{ ...inpSt, marginTop: 4 }} value={settingsForm.name || ""} onChange={e => setSettingsForm((f) => ({ ...f, name: e.target.value }))} />
                  </div>
                  <div>
                    <label style={lbl}>{tr("Description")}</label>
                    <textarea className={inp} style={{ ...inpSt, marginTop: 4, height: 80, resize: "none" as const }} value={settingsForm.description || ""} onChange={e => setSettingsForm((f) => ({ ...f, description: e.target.value }))} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div><label style={lbl}>{tr("Téléphone")}</label><input className={inp} style={{ ...inpSt, marginTop: 4 }} value={settingsForm.phone || ""} onChange={e => setSettingsForm((f) => ({ ...f, phone: e.target.value }))} /></div>
                    <div><label style={lbl}>{tr("Email")}</label><input type="email" className={inp} style={{ ...inpSt, marginTop: 4 }} value={settingsForm.email || ""} onChange={e => setSettingsForm((f) => ({ ...f, email: e.target.value }))} /></div>
                  </div>
                  <div>
                    <label style={lbl}>{tr("Adresse")}</label>
                    <input className={inp} style={{ ...inpSt, marginTop: 4 }} value={settingsForm.address || ""} onChange={e => setSettingsForm((f) => ({ ...f, address: e.target.value }))} />
                  </div>
                  <div>
                    <label style={lbl}>{tr("Horaires")}</label>
                    <input className={inp} style={{ ...inpSt, marginTop: 4 }} placeholder={tr("Ex : Lun-Ven 7h30-17h")} value={settingsForm.horaires || ""} onChange={e => setSettingsForm((f) => ({ ...f, horaires: e.target.value }))} />
                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#94a3b8" }}>{tr("Affiché sur votre page vitrine publique.")}</p>
                  </div>
                </div>
              </div>

              <button onClick={handleSettingsSave} disabled={settingsSaving} style={{ alignSelf: "flex-start", padding: "10px 28px", background: settingsSaving ? `${V.color}88` : V.color, color: "white", border: "none", borderRadius: 9, fontSize: 14, fontWeight: 700, cursor: settingsSaving ? "not-allowed" : "pointer" }}>
                {settingsSaving ? tr("Enregistrement...") : tr("Enregistrer les paramètres")}
              </button>
              {!isAdminViewing && <ParametresEspacePro />}
            </div>
          )}

        </div>
      </main>
    </div>
  );
}
