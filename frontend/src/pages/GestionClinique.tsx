import { trHors, localeDate } from "../i18n/traduction";
import { Fragment, useState, useEffect, useCallback } from "react";
import { useTraduction } from "../i18n/traduction";
import AccesRefuseGestion from "../components/AccesRefuseGestion";
import { useParams, useNavigate } from "react-router-dom";
import { useEcranTelephone } from "../hooks/useEcranTelephone";
import { getSessionUser, isAdmin, getPhotoUrl } from "../utils/auth";
import CartePatient from "../components/CartePatient";
import { useImpressionCarte } from "../utils/impressionCarte";
import { compressImage } from "../utils/compressImage";
import { ouvrirDocument } from "../utils/documentImprimable";
import { imprimerRecu } from "../utils/imprimerRecu";
import EnvoiLien from "../components/EnvoiLien";
import { lienAppGestion } from "../utils/lienAppGestion";
import CoordonneesSite from "../components/CoordonneesSite";
import ValeursSite from "../components/ValeursSite";
import PhotosSite from "../components/ecole/PhotosSite";
import DynamicAppManifest from "../components/DynamicAppManifest";
import { TenantLogo, MoftalMark, TenantCodeCard } from "../components/GestionBrand";
import ActionsFiche from "../components/ActionsFiche";
import { goToMoftal } from "../utils/goToMoftal";
import InstallAppButton from "../components/InstallAppButton";
import ParametresEspacePro from "../components/ParametresEspacePro";
import { normaliserLogo } from "../utils/logoImage";
import { BoutonRapport } from "../components/RapportMois";
import { envoyerRappel, dateTexte } from "../utils/rappelMessage";
import { cheminConnexion } from "../utils/connexionRetour";
import ParametreLangue from "../components/ParametreLangue";
import {
  nomMedicament,
  type Admission, type AvisPatient, type Consultation, type DemandeRendezVous, type Dispensation,
  type EtablissementClinique, type Examen, type Facture, type FormClinique, type LigneFacture, type Lit,
  type Montant, type Ordonnance, type Paiement, type ParametresClinique, type Patient, type Personnel,
  type RendezVous, type ReponseAjoutPersonnel, type ReponseClinique, type StatsClinique, type StatsPharmacie,
  type StockMedicament, type Vaccination,
} from "../types/clinique";
import { echap } from "../utils/echapperHtml";

const BASE = (code: string) => `/api/clinic-mgmt/${code}`;
const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

type Section = "dashboard" | "patients" | "staff" | "site" | "appointments" | "prescriptions" | "records" | "exams" | "vaccinations" | "hospitalisation" | "avis" | "payments" | "factures" | "pharmacie" | "settings";

const SERVICES = ["Médecine générale", "Chirurgie", "Maternité", "Pédiatrie", "Ophtalmologie", "Gynécologie", "Urgences", "Radiologie", "Autre"];
const ROLES_CLINIC = ["Admin", "Médecin", "Spécialiste", "Infirmier(e)", "Sage-femme", "Laborantin", "Radiologue", "Secrétaire", "Comptable", "Autre"];
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const PAYMENT_MODES = ["especes", "orange_money", "mobile_money", "virement", "cheque"];
const PAYMENT_LABELS: Record<string, string> = { especes: "Espèces", orange_money: "Orange Money", mobile_money: "Mobile Money", virement: "Virement", cheque: "Chèque" };

const ROLE_COLORS: Record<string, { bg: string; color: string }> = {
  "Admin":        { bg: "#eff6ff", color: "#1d4ed8" },
  "Médecin":      { bg: "#f0fdfa", color: "#156315" },
  "Spécialiste":  { bg: "#f0fdfa", color: "#156315" },
  "Infirmier(e)": { bg: "#fdf4ff", color: "#7e22ce" },
  "Sage-femme":   { bg: "#fdf4ff", color: "#7e22ce" },
  "Laborantin":   { bg: "#fff7ed", color: "#c2410c" },
  "Radiologue":   { bg: "#fff7ed", color: "#c2410c" },
  "Secrétaire":   { bg: "#f1f5f9", color: "#334155" },
  "Comptable":    { bg: "#f0fdf0", color: "#0f4b0f" },
  "Autre":        { bg: "#f1f5f9", color: "#475569" },
};

function fmtDate(d: string) { return d ? new Date(d).toLocaleDateString(localeDate()) : "—"; }
function fmtMoney(n: Montant) { return (Number(n) || 0).toLocaleString("fr-FR") + " GNF"; }
function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
function calcTotal(lignes: LigneFacture[], remise: number) {
  const st = (lignes || []).reduce((s: number, l) => s + (+l.prix_unitaire || 0) * (+l.quantite || 1), 0);
  return Math.max(0, st - (remise || 0));
}

// Droits par rôle : sections visibles pour chaque poste du personnel (Admin = accès complet)
const ROLE_PERMISSIONS: Record<string, Section[]> = {
  "Admin":        ["dashboard","patients","staff","appointments","prescriptions","records","exams","vaccinations","hospitalisation","avis","payments","factures","pharmacie","site","settings"],
  "Médecin":      ["dashboard","patients","appointments","prescriptions","records","exams","vaccinations","hospitalisation"],
  "Spécialiste":  ["dashboard","patients","appointments","prescriptions","records","exams","hospitalisation"],
  "Infirmier(e)": ["dashboard","patients","appointments","records","vaccinations","hospitalisation"],
  "Sage-femme":   ["dashboard","patients","appointments","records","vaccinations","hospitalisation"],
  "Laborantin":   ["dashboard","patients","records","exams"],
  "Radiologue":   ["dashboard","patients","records","exams"],
  "Secrétaire":   ["dashboard","patients","appointments","payments"],
  "Comptable":    ["dashboard","payments","factures"],
  "Autre":        ["dashboard"],
};

const NAV_ITEMS: { id: Section; label: string; icon: string }[] = [
  { id: "dashboard",     label: "Tableau de bord",  icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" },
  { id: "patients",      label: "Patients",          icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" },
  { id: "staff",         label: "Personnel",         icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" },
  { id: "appointments",  label: "Rendez-vous",       icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" },
  { id: "prescriptions", label: "Ordonnances",       icon: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" },
  { id: "records",       label: "Dossiers médicaux", icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" },
  { id: "exams",         label: "Labo & Imagerie",   icon: "M9 3v4a1 1 0 01-1 1H4m5-5h6l4 4v10a2 2 0 01-2 2H7a2 2 0 01-2-2V8l4-5zM9 15h6m-6-4h1" },
  { id: "vaccinations",  label: "Vaccination",       icon: "M19 9l1.5-1.5m0 0L22 6m-1.5 1.5L19 9m2.5-3L15 12.5 11.5 9 3 17.5V21h3.5L15 12.5" },
  { id: "hospitalisation", label: "Hospitalisation", icon: "M3 21h18M5 21V7a2 2 0 012-2h10a2 2 0 012 2v14M9 21v-6h6v6M9 3v4m6-4v4" },
  { id: "avis",          label: "Avis patients",     icon: "M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.783-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" },
  { id: "payments",      label: "Paiements",         icon: "M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" },
  { id: "factures",      label: "Factures",          icon: "M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" },
  { id: "pharmacie",     label: "Pharmacie",         icon: "M9 3H5a2 2 0 00-2 2v4m6-6h10a2 2 0 012 2v4M9 3v18m0 0h10a2 2 0 002-2V9M9 21H5a2 2 0 01-2-2V9m0 0h18" },
  { id: "site",          label: "🌐 Mon site",        icon: "M21 12a9 9 0 11-18 0 9 9 0 0118 0zM3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 010 18M12 3a15 15 0 000 18" },
  { id: "settings",      label: "Paramètres",        icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z" },
];

const inp = "w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent";
const inpStyle = { borderColor: "#e2e8f0", color: "#0f172a" };
const labelStyle = { fontSize: 11, fontWeight: 600 as const, color: "#64748b", textTransform: "uppercase" as const, letterSpacing: "0.04em" };
const TEAL = "#1a8f1a";
const TEAL_LIGHT = "#14b8a6";
const TEAL_DARK = "#156315";

// ── PRINT FUNCTIONS ──────────────────────────────────────────────────────────

const logoHtml = (url?: string | null) => url ? `<img src="${echap(/^(data:|https?:)/.test(url) ? url : window.location.origin + (url.startsWith("/") ? "" : "/") + url)}" alt="" style="width:60px;height:60px;object-fit:contain;vertical-align:middle;margin-right:12px">` : "";

function printPrescription(p: Ordonnance, clinicName: string, logoUrl?: string | null) {
  const meds: Ordonnance["medicaments"] = Array.isArray(p.medicaments) ? p.medicaments : [];
  const date = p.date_prescription || p.created_at;
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Ordonnance ${echap(p.numero_ordo)}</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',Arial,sans-serif;color:#1e293b;padding:40px;background:white}.header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1a8f1a;padding-bottom:20px;margin-bottom:24px}.clinic-title{font-size:22px;font-weight:700;color:#1a8f1a}.ordo-num{background:#f0fdfa;border:1px solid #99f6e4;padding:5px 14px;border-radius:20px;font-family:monospace;font-size:13px;color:#156315}.s-label{font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px;margin-top:20px}.pat-box{background:#f8fafc;border-radius:8px;padding:14px;border-left:4px solid #1a8f1a}.pat-name{font-size:17px;font-weight:700}.diag{background:#fffbeb;border-radius:6px;padding:12px;border-left:3px solid #fbbf24;font-size:13px;color:#475569}.med-item{display:flex;align-items:center;padding:9px 14px;background:#f8fafc;border-radius:6px;margin-bottom:7px;border-left:3px solid #1a8f1a;font-size:13px}.footer{margin-top:60px;display:flex;justify-content:flex-end}.sig{width:200px;border-top:1px dashed #cbd5e1;padding-top:8px;font-size:12px;color:#64748b;text-align:center}@media print{@page{margin:20px}}</style></head><body>
<div class="header"><div><div class="clinic-title">${logoHtml(logoUrl)}${echap(clinicName)}</div><div style="font-size:12px;color:#64748b;margin-top:4px">Espace médical · Soins &amp; Consultations</div></div><div style="text-align:right"><div class="ordo-num">N° ${echap(p.numero_ordo)}</div><div style="font-size:12px;color:#64748b;margin-top:6px">Le ${new Date(date).toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"})}</div></div></div>
<div class="s-label" style="margin-top:0">Patient</div><div class="pat-box"><div class="pat-name">${echap(p.p_prenom)} ${echap(p.p_nom)}</div></div>
${p.diagnostic?`<div class="s-label">Diagnostic</div><div class="diag">${echap(p.diagnostic)}</div>`:""}
<div class="s-label">Médicaments prescrits</div>
${meds.length===0?'<p style="color:#94a3b8;font-size:13px">Aucun médicament</p>':meds.map(m=>`<div class="med-item">◆ &nbsp;${echap(nomMedicament(m))}</div>`).join("")}
${p.notes?`<div class="s-label">Notes</div><p style="font-size:12px;color:#64748b;font-style:italic">${echap(p.notes)}</p>`:""}
<div class="footer"><div class="sig">Dr. ${p.s_nom?`${echap(p.s_prenom||"")} ${echap(p.s_nom)}`:"..."}<br>Médecin prescripteur</div></div>
</body></html>`;
  ouvrirDocument(html, `ordonnance-${p.numero_ordo || p.id}`);
}

function printInvoice(f: Facture, clinicName: string, logoUrl?: string | null) {
  const lignes: LigneFacture[] = Array.isArray(f.lignes) ? f.lignes : [];
  const isPaid = f.statut === "paye";
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Facture ${echap(f.numero_facture)}</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',Arial,sans-serif;color:#1e293b;padding:40px;background:white}.header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px}.clinic-title{font-size:22px;font-weight:700;color:#1a8f1a}table{width:100%;border-collapse:collapse;margin:20px 0}thead tr{background:#1a8f1a;color:white}th{padding:10px 14px;text-align:left;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em}tbody tr:nth-child(even){background:#f8fafc}td{padding:10px 14px;font-size:13px;border-bottom:1px solid #f1f5f9}.tr-total{background:#f0fdfa!important;font-weight:700}.pat-box{background:#f8fafc;border-radius:8px;padding:14px;margin-bottom:20px}.badge{display:inline-block;padding:5px 14px;border-radius:20px;font-weight:700;font-size:12px;background:${isPaid?"#f0fdf0":"#fffbeb"};color:${isPaid?"#1a8f1a":"#d97706"}}@media print{@page{margin:20px}}</style>
</head><body>
<div class="header"><div><div class="clinic-title">${logoHtml(logoUrl)}${echap(clinicName)}</div><div style="font-size:12px;color:#64748b;margin-top:4px">Espace médical · Facturation</div></div><div style="text-align:right"><div style="font-size:18px;font-weight:700;color:#0f172a">FACTURE</div><div style="font-family:monospace;font-size:15px;color:#156315;margin:4px 0">${echap(f.numero_facture)}</div><div style="font-size:12px;color:#64748b">Le ${new Date(f.date_facture||f.created_at).toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"})}</div><div style="margin-top:8px"><span class="badge">${isPaid?"✓ Payé":"⏳ En attente"}</span></div></div></div>
<div class="pat-box"><div style="font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Facturé à</div><div style="font-size:17px;font-weight:700">${echap(f.p_prenom)} ${echap(f.p_nom||"Patient anonyme")}</div>${f.s_nom?`<div style="font-size:12px;color:#64748b;margin-top:2px">Médecin : Dr. ${echap(f.s_prenom)} ${echap(f.s_nom)}</div>`:""}</div>
<table><thead><tr><th style="width:50%">Description</th><th style="text-align:center">Qté</th><th style="text-align:right">Prix unit.</th><th style="text-align:right">Sous-total</th></tr></thead><tbody>
${lignes.map(l=>`<tr><td>${echap(l.description)}</td><td style="text-align:center">${echap(l.quantite)}</td><td style="text-align:right">${(+l.prix_unitaire||0).toLocaleString("fr-FR")} GNF</td><td style="text-align:right;font-weight:600">${((+l.prix_unitaire||0)*(+l.quantite||1)).toLocaleString("fr-FR")} GNF</td></tr>`).join("")}
${+f.remise>0?`<tr><td colspan="3" style="text-align:right;color:#64748b">Remise</td><td style="text-align:right;color:#ef4444">- ${(+f.remise).toLocaleString("fr-FR")} GNF</td></tr>`:""}
<tr class="tr-total"><td colspan="3" style="text-align:right;font-size:14px">TOTAL</td><td style="text-align:right;font-size:18px;color:#1a8f1a">${(+f.total||0).toLocaleString("fr-FR")} GNF</td></tr></tbody></table>
${f.mode_paiement&&isPaid?`<p style="font-size:12px;color:#64748b;margin-top:8px">Mode de paiement : <strong>${echap(PAYMENT_LABELS[f.mode_paiement]||f.mode_paiement)}</strong></p>`:""}
${f.notes?`<p style="font-size:12px;color:#64748b;margin-top:8px;font-style:italic">Notes : ${echap(f.notes)}</p>`:""}
<div style="margin-top:60px;display:flex;justify-content:flex-end"><div style="width:200px;border-top:1px dashed #cbd5e1;padding-top:8px;text-align:center;font-size:12px;color:#64748b">Signature &amp; Cachet</div></div>
</body></html>`;
  ouvrirDocument(html, `facture-${f.numero_facture || f.id}`);
}

// ── COMPONENT ────────────────────────────────────────────────────────────────

export default function GestionClinique() {
  const { tr } = useTraduction()
  const { tenantCode } = useParams<{ tenantCode: string }>();
  const navigate = useNavigate();
  const [section, setSection] = useState<Section>("dashboard");
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768);
  const isMobile = useEcranTelephone(setCollapsed);
  const [tenant, setTenant] = useState<EtablissementClinique | null>(null);
  const [myRole, setMyRole] = useState<string>("Admin");
  const [stats, setStats] = useState<StatsClinique | null>(null);
  const [recentPatients, setRecentPatients] = useState<Patient[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [staff, setStaff] = useState<Personnel[]>([]);
  const [appointments, setAppointments] = useState<RendezVous[]>([]);
  const [prescriptions, setPrescriptions] = useState<Ordonnance[]>([]);
  const [records, setRecords] = useState<Consultation[]>([]);
  const [exams, setExams] = useState<Examen[]>([]);
  const [examsCategory, setExamsCategory] = useState<"laboratoire"|"imagerie">("laboratoire");
  const [resultModalExam, setResultModalExam] = useState<Examen | null>(null);
  const [vaccinations, setVaccinations] = useState<Vaccination[]>([]);
  const [beds, setBeds] = useState<Lit[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [hospitalTab, setHospitalTab] = useState<"admissions"|"beds">("admissions");
  const [reviews, setReviews] = useState<AvisPatient[]>([]);
  const [historyPatient, setHistoryPatient] = useState<Patient | null>(null);
  // Carte patient affichée (faite automatiquement depuis sa fiche)
  const [cartePatient, setCartePatient] = useState<Patient | null>(null);
  // Envoyer le lien de l'application à un membre du personnel ajouté
  const [lienPour, setLienPour] = useState<{ prenom: string; telephone?: string | null; email?: string | null; role: string } | null>(null);
  const impressionCarte = useImpressionCarte();
  const [envoiEnCours, setEnvoiEnCours] = useState("");
  const [historyRecords, setHistoryRecords] = useState<Consultation[]>([]);
  const [payments, setPayments] = useState<Paiement[]>([]);
  const [invoices, setInvoices] = useState<Facture[]>([]);
  const [pharmacyStock, setPharmacyStock] = useState<StockMedicament[]>([]);
  const [pharmacyPending, setPharmacyPending] = useState<Ordonnance[]>([]);
  const [pharmacyHistory, setPharmacyHistory] = useState<Dispensation[]>([]);
  const [pharmacyStats, setPharmacyStats] = useState<StatsPharmacie | null>(null);
  const [pharmacyTab, setPharmacyTab] = useState<"stock"|"pending"|"history">("pending");
  const [appointmentsTab, setAppointmentsTab] = useState<"list"|"requests">("list");
  const [appointmentRequests, setAppointmentRequests] = useState<DemandeRendezVous[]>([]);
  const [bloodFilter, setBloodFilter] = useState("");
  const [payingInvoiceId, setPayingInvoiceId] = useState<number|null>(null);
  const [partialAmount, setPartialAmount] = useState("");
  const [dispensingId, setDispensingId] = useState<number|null>(null);
  const [dispensingMed, setDispensingMed] = useState<Ordonnance | null>(null);
  // Sortie de stock choisie pour chaque médicament prescrit (article + quantité)
  const [dispenseLignes, setDispenseLignes] = useState<{ stock_id: string; quantite: string }[]>([]);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<string | null>(null);
  const [form, setForm] = useState<FormClinique>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsForm, setSettingsForm] = useState<ParametresClinique>({});
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  const showToast = (msg: string, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3500);
  };

  const handleUnauthorized = useCallback(() => {
    localStorage.removeItem("token");
    navigate(cheminConnexion(), { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate, tenantCode]);

  const get = useCallback(async (path: string): Promise<ReponseClinique> => {
    const r = await fetch(`${BASE(tenantCode!)}${path}`, { headers: auth() });
    if (r.status === 401) { handleUnauthorized(); return { success: false }; }
    return r.json();
  }, [tenantCode, handleUnauthorized]);

  const post = useCallback(async <T = ReponseClinique>(path: string, body: unknown): Promise<T> => {
    const r = await fetch(`${BASE(tenantCode!)}${path}`, { method: "POST", headers: auth(), body: JSON.stringify(body) });
    if (r.status === 401) { handleUnauthorized(); return { success: false } as T; }
    return r.json();
  }, [tenantCode, handleUnauthorized]);

  const put = useCallback(async (path: string, body: unknown): Promise<ReponseClinique> => {
    const r = await fetch(`${BASE(tenantCode!)}${path}`, { method: "PUT", headers: auth(), body: JSON.stringify(body) });
    if (r.status === 401) { handleUnauthorized(); return { success: false }; }
    return r.json();
  }, [tenantCode, handleUnauthorized]);

  const del = useCallback(async (path: string): Promise<ReponseClinique> => {
    const r = await fetch(`${BASE(tenantCode!)}${path}`, { method: "DELETE", headers: auth() });
    if (r.status === 401) { handleUnauthorized(); return { success: false }; }
    return r.json();
  }, [tenantCode, handleUnauthorized]);

  // Envoyer au patient : sa carte, une ordonnance ou un bilan (rien n'est obligatoire)
  const envoyerAuPatient = async (patientId: number | string | null | undefined, type: "carte" | "ordonnance" | "examen", refId?: number) => {
    if (!patientId) return;
    const cle = `${type}-${refId ?? patientId}`;
    setEnvoiEnCours(cle);
    try {
      const d = await post(`/patients/${patientId}/envoyer`, { type, ref_id: refId });
      if (d.success) showToast(type === "carte" ? trHors("Carte envoyée au patient ✓") : type === "ordonnance" ? trHors("Ordonnance envoyée au patient ✓") : trHors("Résultat envoyé au patient ✓"));
      else showToast(trHors(d.message || "Envoi impossible"), false);
    } catch { showToast(trHors("Connexion impossible : rien n'a été envoyé. Réessayez."), false); }
    finally { setEnvoiEnCours(""); }
  };

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      navigate(cheminConnexion(), { replace: true });
      return;
    }
    get("/info")
      .then(d => {
        if (d.success) {
          setTenant(d.tenant);
          setMyRole(d.myRole || "Admin");
          setSettingsForm({ name: d.tenant.name, address: d.tenant.address || "", phone: d.tenant.phone || "", email: d.tenant.email || "", description: d.tenant.description || "", horaires: d.tenant.horaires || "", phone_urgence: d.tenant.phone_urgence || "" });
        } else if (d.success === false) setError(trHors(d.message || "Accès refusé."));
      })
      .catch(e => setError(trHors("Impossible de joindre le serveur :") + " " + (e?.message || e)))
      .finally(() => setLoading(false));
    get("/dashboard")
      .then(d => { if (d.success) { setStats(d.stats); setRecentPatients(d.recentPatients || []); } else showToast(trHors(d.message || "Erreur : rien n'a été enregistré"), false); })
      .catch(() => {});
    get("/pharmacy/stats").then(d => d.success && setPharmacyStats(d.stats)).catch(() => {});
  }, [get, navigate, tenantCode]);

  // Logo converti en PNG 512 px : s'affiche partout et sert d'icône d'application
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    normaliserLogo(file)
      .then(logo => setSettingsForm((f) => ({ ...f, logo_url: logo })))
      .catch(err => alert(trHors(err.message)));
  };

  const handleSettingsSave = async () => {
    setSettingsSaving(true);
    try {
      const r = await fetch(`${BASE(tenantCode!)}/settings`, { method: "PUT", headers: auth(), body: JSON.stringify(settingsForm) });
      const d = await r.json();
      if (d.success) { setTenant(d.tenant); showToast(trHors("Paramètres enregistrés")); }
      else showToast(trHors(d.message || "Erreur"), false);
    } catch { showToast(trHors("Erreur de connexion"), false); }
    finally { setSettingsSaving(false); }
  };

  const loadSection = useCallback((s: Section) => {
    setSection(s);
    setSearch("");
    if (window.innerWidth < 768) setCollapsed(true);
    if (s === "patients") get("/patients").then(d => d.success && setPatients(d.patients));
    if (s === "staff") get("/staff").then(d => d.success && setStaff(d.staff));
    if (s === "appointments") {
      get("/appointments").then(d => d.success && setAppointments(d.appointments));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
      get("/appointment-requests").then(d => d.success && setAppointmentRequests(d.requests));
    }
    if (s === "prescriptions") {
      get("/prescriptions").then(d => d.success && setPrescriptions(d.prescriptions));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
    }
    if (s === "records") {
      get("/records").then(d => d.success && setRecords(d.records));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
    }
    if (s === "exams") {
      get("/exams").then(d => d.success && setExams(d.exams));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
    }
    if (s === "vaccinations") {
      get("/vaccinations").then(d => d.success && setVaccinations(d.vaccinations));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
    }
    if (s === "hospitalisation") {
      get("/admissions").then(d => d.success && setAdmissions(d.admissions));
      get("/beds").then(d => d.success && setBeds(d.beds));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
    }
    if (s === "avis") {
      get("/reviews").then(d => d.success && setReviews(d.reviews));
    }
    if (s === "payments") {
      get("/payments").then(d => d.success && setPayments(d.payments));
      get("/patients").then(d => d.success && setPatients(d.patients));
    }
    if (s === "factures") {
      get("/invoices").then(d => d.success && setInvoices(d.invoices));
      get("/patients").then(d => d.success && setPatients(d.patients));
      get("/staff").then(d => d.success && setStaff(d.staff));
    }
    if (s === "pharmacie") {
      get("/pharmacy/stock").then(d => d.success && setPharmacyStock(d.stock));
      get("/pharmacy/pending").then(d => d.success && setPharmacyPending(d.prescriptions));
      get("/pharmacy/history").then(d => d.success && setPharmacyHistory(d.history));
      get("/pharmacy/stats").then(d => d.success && setPharmacyStats(d.stats));
    }
  }, [get]);

  const reloadPharmacy = () => {
    get("/pharmacy/stock").then(d => d.success && setPharmacyStock(d.stock));
    get("/pharmacy/pending").then(d => d.success && setPharmacyPending(d.prescriptions));
    get("/pharmacy/history").then(d => d.success && setPharmacyHistory(d.history));
    get("/pharmacy/stats").then(d => d.success && setPharmacyStats(d.stats));
  };

  // Invoice line helpers
  const addLine = () => setForm((f) => ({ ...f, lignes: [...(f.lignes || []), { description: "", quantite: 1, prix_unitaire: 0 }] }));
  const removeLine = (i: number) => setForm((f) => ({ ...f, lignes: (f.lignes || []).filter((_, idx) => idx !== i) }));
  const updateLine = (i: number, field: keyof LigneFacture, val: string | number) => setForm((f) => {
    const lignes = [...(f.lignes || [])];
    lignes[i] = { ...lignes[i], [field]: val };
    return { ...f, lignes };
  });

  const submit = async () => {
    setSaving(true);
    try {
      if (modal === "add-patient") {
        if (!form.nom || !form.prenom) { showToast(trHors("Nom et prénom obligatoires"), false); return; }
        if (form.id) {
          const d = await put(`/patients/${form.id}`, form);
          if (d.success) { setModal(null); setForm({}); showToast(trHors("Fiche du patient enregistrée")); get("/patients").then(r => r.patients && setPatients(r.patients)); }
          else showToast(trHors(d.message || "Erreur"), false);
        } else {
          const d = await post("/patients", form);
          if (d.success) { setPatients(p => [d.patient, ...p]); setModal(null); setForm({}); showToast(trHors("Patient ajouté")); }
          else showToast(trHors(d.message || "Erreur"), false);
        }
      } else if (modal === "add-staff") {
        if (!form.nom || !form.prenom || !form.role) { showToast(trHors("Nom, prénom et rôle obligatoires"), false); return; }
        const d = await post<ReponseAjoutPersonnel>("/staff", form);
        if (d.success) {
          setStaff(p => [d.staff, ...p]); setModal(null); setForm({}); showToast(trHors("Personnel ajouté"));
          if (d.staff?.telephone || d.staff?.email) setLienPour({ prenom: d.staff.prenom, telephone: d.staff.telephone, email: d.staff.email, role: d.staff.role || "membre du personnel" });
        }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-appointment") {
        if (!form.patient_id || !form.date_rdv) { showToast(trHors("Patient et date obligatoires"), false); return; }
        let d = await post("/appointments", form);
        if (!d.success && d.conflict && confirm(`${d.message}\n\n${tr("Créer quand même ce rendez-vous ?")}`)) {
          d = await post("/appointments", { ...form, force: true });
        }
        if (d.success) { setAppointments(p => [d.appointment, ...p]); get("/appointments").then(r => r.appointments && setAppointments(r.appointments)); setModal(null); setForm({}); showToast(trHors("Rendez-vous créé")); }
        else if (!d.conflict) showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-prescription") {
        if (!form.patient_id) { showToast(trHors("Patient obligatoire"), false); return; }
        const meds = form.medicaments_text ? form.medicaments_text.split("\n").filter(Boolean).map((m: string) => ({ medicament: m.trim() })) : [];
        const d = await post("/prescriptions", { ...form, medicaments: meds });
        if (d.success) { setPrescriptions(p => [d.prescription, ...p]); get("/prescriptions").then(r => r.prescriptions && setPrescriptions(r.prescriptions)); setModal(null); setForm({}); showToast(trHors("Ordonnance créée")); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-record") {
        if (!form.patient_id) { showToast(trHors("Patient obligatoire"), false); return; }
        const d = await post("/records", form);
        if (d.success) {
          setRecords(p => [d.record, ...p]); get("/records").then(r => r.records && setRecords(r.records));
          setModal(null);
          setForm({});
          showToast(trHors("Consultation enregistrée"));
        } else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-exam") {
        if (!form.patient_id || !form.type_examen) { showToast(trHors("Patient et type d'examen obligatoires"), false); return; }
        const d = await post("/exams", form);
        if (d.success) { setExams(p => [d.exam, ...p]); get("/exams").then(r => r.exams && setExams(r.exams)); setModal(null); setForm({}); showToast(trHors("Examen prescrit")); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-vaccination") {
        if (!form.patient_id || !form.vaccin) { showToast(trHors("Patient et vaccin obligatoires"), false); return; }
        const d = await post("/vaccinations", form);
        if (d.success) { setVaccinations(p => [d.vaccination, ...p]); get("/vaccinations").then(r => r.vaccinations && setVaccinations(r.vaccinations)); setModal(null); setForm({}); showToast(trHors("Vaccination enregistrée")); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-bed") {
        if (!form.numero) { showToast(trHors("Numéro de chambre/lit obligatoire"), false); return; }
        const d = await post("/beds", form);
        if (d.success) { setBeds(p => [...p, d.bed]); setModal(null); setForm({}); showToast(trHors("Chambre/lit ajouté")); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-admission") {
        if (!form.patient_id) { showToast(trHors("Patient obligatoire"), false); return; }
        const d = await post("/admissions", form);
        if (d.success) {
          setAdmissions(p => [d.admission, ...p]); get("/admissions").then(r => r.admissions && setAdmissions(r.admissions));
          if (form.bed_id) setBeds(bs => bs.map(b => b.id === +form.bed_id ? { ...b, statut: "occupe" } : b));
          setModal(null); setForm({}); showToast(trHors("Patient admis"));
        } else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-payment") {
        if (!form.montant) { showToast(trHors("Montant obligatoire"), false); return; }
        const d = await post("/payments", form);
        if (d.success) { setPayments(p => [d.payment, ...p]); get("/payments").then(r => r.payments && setPayments(r.payments)); setModal(null); setForm({}); showToast(trHors("Paiement enregistré")); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-stock") {
        if (!form.nom) { showToast(trHors("Nom du médicament obligatoire"), false); return; }
        const d = await post("/pharmacy/stock", form);
        if (d.success) { setPharmacyStock(p => [d.item, ...p]); setModal(null); setForm({}); showToast(trHors("Médicament ajouté au stock")); reloadPharmacy(); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "edit-stock") {
        const d = await put(`/pharmacy/stock/${form.id}`, form);
        if (d.success) { reloadPharmacy(); setModal(null); setForm({}); showToast(trHors("Stock mis à jour")); }
        else showToast(trHors(d.message || "Erreur"), false);
      } else if (modal === "add-invoice") {
        if (!(form.lignes || []).length) { showToast(trHors("Ajoutez au moins une ligne"), false); return; }
        const lignes = form.lignes || [];
        const sous_total = lignes.reduce((s: number, l) => s + (+l.prix_unitaire || 0) * (+l.quantite || 1), 0);
        const remise = +form.remise || 0;
        const total = Math.max(0, sous_total - remise);
        const d = await post("/invoices", { ...form, sous_total, remise, total });
        if (d.success) { setInvoices(p => [d.invoice, ...p]); setModal(null); setForm({}); showToast(trHors("Facture créée")); }
        else showToast(trHors(d.message || "Erreur"), false);
      }
    } catch {
      showToast(trHors("Connexion coupée : rien n'a été enregistré. Réessayez."), false);
    } finally { setSaving(false); }
  };

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#f8fafc" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 40, height: 40, border: "3px solid #e2e8f0", borderTopColor: TEAL, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 12px" }} />
        <p style={{ color: "#64748b", fontSize: 14 }}>{tr("Chargement de l'espace clinique...")}</p>
      </div>
    </div>
  );

  if (!tenant) return <AccesRefuseGestion message={error} couleur={TEAL} emoji="🏥" />;

  const currentUser = getSessionUser();
  // Espaces de référence (propriétaire « ADMIN-G7 ») : ce sont ceux de l'administrateur,
  // il les utilise comme un pro (Paramètres, bouton « Installer l'application »…)
  const isAdminViewing = isAdmin(currentUser) && tenant.owner_numero_h !== "ADMIN-G7" && currentUser?.numeroH !== tenant.owner_numero_h;
  const filteredPatients = patients
    .filter(p => !search || `${p.nom} ${p.prenom} ${p.numero_matricule}`.toLowerCase().includes(search.toLowerCase()))
    .filter(p => !bloodFilter || p.groupe_sanguin === bloodFilter);
  const currentNav = NAV_ITEMS.find(n => n.id === section)!;

  const BtnAdd = ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 16px", background: TEAL, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
      <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
      {tr(label)}
    </button>
  );

  return (
    <div className="hauteur-ecran" style={{ display: "flex", overflow: "hidden", background: "#f8fafc" }}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}
        @media (max-width: 640px) {
          .clinic-header-btn-secondary { display: none !important; }
          .clinic-header-title { font-size: 14px !important; }
          .clinic-header-sub { display: none !important; }
          .clinic-header-actions { gap: 6px !important; }
        }
      `}</style>

      {/* Toast */}
      {toast && (
        <div style={{ position: "fixed", top: 20, right: 20, zIndex: 9999, padding: "12px 20px", borderRadius: 10, background: toast.ok ? TEAL : "#ef4444", color: "white", fontSize: 13, fontWeight: 600, boxShadow: "0 4px 20px rgba(0,0,0,0.15)", animation: "fadeIn 0.2s ease" }}>
          {toast.ok ? "✓ " : "⚠ "}{tr(toast.msg)}
        </div>
      )}

      {/* Overlay mobile quand sidebar ouverte */}
      {!collapsed && isMobile && (
        <div onClick={() => setCollapsed(true)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 49 }} />
      )}

      {/* SIDEBAR */}
      <aside style={{ display: "flex", flexDirection: "column", width: collapsed ? (isMobile ? 0 : 64) : 240, flexShrink: 0, transition: "width 0.25s ease", background: "white", borderRight: "1px solid #e2e8f0", overflow: "hidden", ...(isMobile && !collapsed ? { position: "fixed", top: 0, bottom: 0, left: 0, zIndex: 50, paddingBottom: "env(safe-area-inset-bottom, 0px)" } : {}) }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: collapsed ? "16px 0" : "16px 14px", borderBottom: "1px solid #e2e8f0", justifyContent: collapsed ? "center" : "flex-start", flexShrink: 0 }}>
          <TenantLogo tenantCode={tenantCode} logoUrl={settingsForm.logo_url || tenant?.logo_url} fallback="🏥" size={36} style={{ background: "#f1f5f9" }} />
          {!collapsed && (
            <div style={{ overflow: "hidden" }}>
              <p style={{ fontWeight: 700, fontSize: 13, color: "#0f172a", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 165 }}>{tenant.name}</p>
            </div>
          )}
        </div>
        <nav style={{ flex: 1, minHeight: 0, padding: "10px 8px", overflowY: "auto" }}>
          {NAV_ITEMS.filter(n => (ROLE_PERMISSIONS[myRole] || ROLE_PERMISSIONS.Autre).includes(n.id)).map(n => {
            const active = section === n.id;
            const isUrgent = n.id === "appointments" && stats?.urgences > 0;
            return (
              <button key={n.id} onClick={() => loadSection(n.id)} title={collapsed ? n.label : undefined}
                style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: collapsed ? "9px 0" : "9px 11px", borderRadius: 8, marginBottom: 2, border: "none", cursor: "pointer", fontSize: 13, fontWeight: active ? 600 : 500, transition: "all 0.15s", justifyContent: collapsed ? "center" : "flex-start", background: active ? "rgba(13,148,136,0.1)" : "transparent", color: active ? "#0f766e" : "#334155", boxShadow: active ? `inset 2px 0 0 ${TEAL}` : "none" }}>
                <svg width="16" height="16" fill="none" stroke={active ? TEAL : "#64748b"} strokeWidth={active ? 2.2 : 1.8} viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d={n.icon} />
                </svg>
                {!collapsed && <span style={{ flex: 1, textAlign: "start" }}>{tr(n.label)}</span>}
                {!collapsed && isUrgent && <span style={{ background: "#ef4444", color: "white", fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 10 }}>{stats.urgences}</span>}
              </button>
            );
          })}
        </nav>
        <div style={{ borderTop: "1px solid #e2e8f0", padding: 8, flexShrink: 0 }}>
          <button onClick={() => goToMoftal(navigate)} title={collapsed ? tr("Retour sur Moftal") : undefined}
            style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: collapsed ? "8px 0" : "8px 11px", borderRadius: 8, border: "none", cursor: "pointer", background: "transparent", color: "#475569", fontSize: 12, justifyContent: collapsed ? "center" : "flex-start" }}
            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = "#0f172a"; }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = "#475569"; }}>
            <MoftalMark />
            {!collapsed && "Retour sur Moftal"}
          </button>
          <button onClick={() => setCollapsed(!collapsed)}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "100%", padding: "5px 0", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", marginTop: 4 }}>
            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d={collapsed ? "M9 5l7 7-7 7" : "M15 19l-7-7 7-7"} />
            </svg>
          </button>
        </div>
      </aside>

      {/* MAIN */}
      <main style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
        {isAdminViewing && (
          <div style={{ background: "#0369a1", color: "white", padding: "8px 24px", fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
            {tr("Mode Administrateur ·")}{" "}<span style={{ fontFamily: "monospace", fontSize: 11, background: "rgba(255,255,255,0.2)", padding: "1px 6px", borderRadius: 4 }}>{tenant.owner_numero_h}</span>
          </div>
        )}

        {/* Application installable : icône + nom de la clinique, accès direct à cet espace */}
        <DynamicAppManifest
          name={tenant.name}
          description={trHors("Gestion clinique — {a}", { a: tenant.name })}
          iconUrl={settingsForm.logo_url || tenant.logo_url}
          startUrl={`/gestion-clinique/${tenantCode}`}
          themeColor={TEAL}
        />

        {/* Header */}
        <div style={{ background: "white", borderBottom: "1px solid #e2e8f0", padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {/* Hamburger visible uniquement sur mobile quand sidebar fermée */}
            {collapsed && (
              <button onClick={() => setCollapsed(false)}
                style={{ border: "none", background: "transparent", cursor: "pointer", padding: 4, flexShrink: 0, color: "#64748b", display: "flex", alignItems: "center" }}>
                <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
            )}
            <div style={{ minWidth: 0 }}>
              <h1 className="clinic-header-title" style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tr(currentNav.label)}</h1>
              <p className="clinic-header-sub" style={{ margin: 0, marginTop: 2, fontSize: 12, color: "#94a3b8" }}>{tenant.name} · {new Date().toLocaleDateString(localeDate(), { weekday: "long", day: "numeric", month: "long" })}</p>
            </div>
          </div>
          <div className="clinic-header-actions" style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <InstallAppButton
              name={tenant?.name}
              logoUrl={settingsForm.logo_url || tenant?.logo_url}
              themeColor={TEAL}
            />
            <button
              onClick={() => navigate(`/clinique/${tenantCode}`)}
              className="clinic-header-btn-secondary"
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", background: "#f0fdfa", color: TEAL_DARK, border: `1px solid #99f6e4`, borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}
              title={tr("Voir la page vitrine publique de la clinique")}
            >
              {tr("🌐 Vitrine")}
            </button>
            <button
              onClick={() => navigate("/moftal-pay-pro")}
              className="clinic-header-btn-secondary"
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", background: "linear-gradient(135deg,#1a8f1a,#0891b2)", color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}
              title={tr("Moftal Pay")}
            >
              {tr("💰 Moftal Pay")}
            </button>
            {section === "patients"      && <BtnAdd label="Nouveau patient"    onClick={() => { setModal("add-patient"); setForm({}); }} />}
            {section === "staff"         && <BtnAdd label="Ajouter personnel"  onClick={() => { setModal("add-staff"); setForm({}); }} />}
            {section === "appointments"  && <BtnAdd label="Nouveau RDV"        onClick={() => { setModal("add-appointment"); setForm({}); }} />}
            {section === "prescriptions" && <BtnAdd label="Créer ordonnance"   onClick={() => { setModal("add-prescription"); setForm({}); }} />}
            {section === "records"       && <BtnAdd label="Nouvelle consultation" onClick={() => { setModal("add-record"); setForm({}); }} />}
            {section === "exams"         && <BtnAdd label="Prescrire un examen" onClick={() => { setModal("add-exam"); setForm({ categorie: examsCategory }); }} />}
            {section === "vaccinations"  && <BtnAdd label="Enregistrer un vaccin" onClick={() => { setModal("add-vaccination"); setForm({}); }} />}
            {section === "hospitalisation" && hospitalTab === "admissions" && <BtnAdd label="Nouvelle admission" onClick={() => { setModal("add-admission"); setForm({}); }} />}
            {section === "hospitalisation" && hospitalTab === "beds" && <BtnAdd label="Ajouter une chambre/lit" onClick={() => { setModal("add-bed"); setForm({ type_chambre: "commune" }); }} />}
            {section === "payments"      && <BtnAdd label="Encaisser paiement" onClick={() => { setModal("add-payment"); setForm({}); }} />}
            {section === "factures"      && <BtnAdd label="Nouvelle facture"   onClick={() => { setModal("add-invoice"); setForm({ lignes: [{ description: "", quantite: 1, prix_unitaire: 0 }], statut: "impaye", mode_paiement: "especes" }); }} />}
            {section === "pharmacie" && pharmacyTab === "stock" && <BtnAdd label="Ajouter médicament" onClick={() => { setModal("add-stock"); setForm({ forme: "comprimé", quantite: 0, quantite_min: 5, prix_unitaire: 0 }); }} />}
          </div>
        </div>

        {/* Content */}
        <div style={{ padding: 28, flex: 1 }}>

          {/* ── DASHBOARD ── */}
          {section === "dashboard" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <BoutonRapport base={`/api/clinic-mgmt/${tenantCode}`} etablissement={tenant || undefined} couleur={TEAL} />
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button onClick={async () => {
                  const d = await get("/patients");
                  const list = d.success ? d.patients : [];
                  downloadCsv(`rapport_${tenant?.name || "clinique"}_${new Date().toISOString().slice(0,10)}.csv`, [
                    ["Rapport", tenant?.name, new Date().toLocaleDateString(localeDate())],
                    [],
                    ["Statistiques"],
                    ["Patients", stats?.patients ?? 0], ["Personnel actif", stats?.staff ?? 0],
                    ["RDV aujourd'hui", stats?.appointmentsToday ?? 0], ["RDV en attente", stats?.appointmentsPending ?? 0],
                    ["Revenu du mois (GNF)", stats?.revenueMonth ?? 0], ["Revenu du jour (GNF)", stats?.revenueToday ?? 0],
                    [],
                    ["Liste des patients"],
                    ["Matricule","Nom","Prénom","Sexe","Né(e) le","Groupe sanguin","Téléphone","Solde dû (GNF)"],
                    ...list.map((p) => [p.numero_matricule, p.nom, p.prenom, p.sexe || "", p.date_naissance || "", p.groupe_sanguin || "", p.telephone || "", p.solde_du || 0]),
                  ]);
                }} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 16px", background: "white", color: TEAL_DARK, border: `1px solid ${TEAL}55`, borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
                  {tr("⬇️ Exporter le rapport (CSV / Excel)")}
                </button>
              </div>
              {/* Alertes pharmacie */}
              {(pharmacyStats?.pending > 0 || pharmacyStats?.rupture > 0) && (
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  {pharmacyStats?.pending > 0 && (
                    <div onClick={() => loadSection("pharmacie")} role="button" style={{ flex: 1, minWidth: 250, cursor: "pointer", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: "50%", background: "#f59e0b", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <span style={{ color: "white", fontSize: 14 }}>💊</span>
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: "#92400e", fontSize: 13 }}>{tr("{n} ordonnance(s) en attente à la pharmacie", { n: pharmacyStats.pending })}</div>
                        <div style={{ fontSize: 11, color: "#b45309" }}>{tr("Cliquez pour traiter")}</div>
                      </div>
                    </div>
                  )}
                  {pharmacyStats?.rupture > 0 && (
                    <div onClick={() => { loadSection("pharmacie"); setPharmacyTab("stock"); }} role="button" style={{ flex: 1, minWidth: 250, cursor: "pointer", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: "50%", background: "#ef4444", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="14" height="14" fill="none" stroke="white" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: "#991b1b", fontSize: 13 }}>{tr("{n} médicament(s) en rupture de stock", { n: pharmacyStats.rupture })}</div>
                        <div style={{ fontSize: 11, color: "#b91c1c" }}>{tr("Réapprovisionnement nécessaire")}</div>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {/* Urgences banner */}
              {stats?.urgences > 0 && (
                <div style={{ cursor: "pointer", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 10, padding: "12px 18px", display: "flex", alignItems: "center", gap: 10 }} onClick={() => loadSection("appointments")} role="button">
                  <div style={{ width: 34, height: 34, borderRadius: "50%", background: "#ef4444", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <svg width="16" height="16" fill="none" stroke="white" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, color: "#991b1b", fontSize: 14 }}>🚨 {tr(stats.urgences > 1 ? "{n} urgences" : "{n} urgence", { n: stats.urgences })}{" "}{tr("en attente")}</div>
                    <div style={{ fontSize: 12, color: "#b91c1c" }}>{tr("Cliquez pour voir les rendez-vous urgents")}</div>
                  </div>
                </div>
              )}

              {/* Stats grid - row 1 */}
              <div className="clinic-chiffres" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
                {[
                  { label: "Patients total",     val: stats?.patients ?? "—",           color: TEAL,      bg: "#f0fdfa", icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" },
                  { label: "Patients aujourd'hui",val: stats?.patientsToday ?? "—",      color: "#0369a1", bg: "#eff6ff", icon: "M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" },
                  { label: "Personnel actif",    val: stats?.staff ?? "—",              color: "#7c3aed", bg: "#f5f3ff", icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" },
                ].map((s, i) => (
                  <div key={i} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 18px", borderLeft: `3px solid ${s.color}`, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                      <span style={{ fontSize: 10, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" }}>{tr(s.label)}</span>
                      <div style={{ width: 28, height: 28, borderRadius: 7, background: s.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <svg width="13" height="13" fill="none" stroke={s.color} strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={s.icon} /></svg>
                      </div>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: "#0f172a" }}>{s.val}</div>
                  </div>
                ))}
              </div>

              {/* Stats grid - row 2 */}
              <div className="clinic-chiffres" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
                {[
                  { label: "RDV aujourd'hui",   val: stats?.appointmentsToday ?? "—",  color: "#d97706", bg: "#fffbeb", icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" },
                  { label: "RDV en attente",    val: stats?.appointmentsPending ?? "—",color: "#6366f1", bg: "#eef2ff", icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" },
                  { label: "Urgences actives",  val: stats?.urgences ?? "—",           color: "#ef4444", bg: "#fef2f2", icon: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" },
                ].map((s, i) => (
                  <div key={i} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 18px", borderLeft: `3px solid ${s.color}`, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                      <span style={{ fontSize: 10, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em" }}>{tr(s.label)}</span>
                      <div style={{ width: 28, height: 28, borderRadius: 7, background: s.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <svg width="13" height="13" fill="none" stroke={s.color} strokeWidth={1.8} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={s.icon} /></svg>
                      </div>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: "#0f172a" }}>{s.val}</div>
                  </div>
                ))}
              </div>

              {/* Revenue cards */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div style={{ background: "linear-gradient(135deg,#156315,#1a8f1a)", borderRadius: 12, padding: "18px 20px", color: "white", boxShadow: "0 4px 16px rgba(13,148,136,0.3)" }}>
                  <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.8, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>{tr("Revenus ce mois")}</div>
                  <div style={{ fontSize: 24, fontWeight: 700 }}>{fmtMoney(stats?.revenueMonth)}</div>
                </div>
                <div style={{ background: "linear-gradient(135deg,#0f4b0f,#1a8f1a)", borderRadius: 12, padding: "18px 20px", color: "white", boxShadow: "0 4px 16px rgba(34,167,34,0.3)" }}>
                  <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.8, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>{tr("Revenus aujourd'hui")}</div>
                  <div style={{ fontSize: 24, fontWeight: 700 }}>{fmtMoney(stats?.revenueToday)}</div>
                </div>
              </div>

              {/* Recent patients */}
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <div style={{ padding: "16px 20px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "#0f172a" }}>{tr("Patients récemment enregistrés")}</h3>
                  <button onClick={() => loadSection("patients")} style={{ fontSize: 12, color: TEAL, background: "none", border: "none", cursor: "pointer", fontWeight: 600 }}>{tr("Voir tous →")}</button>
                </div>
                {recentPatients.length === 0 ? (
                  <div style={{ padding: "32px 20px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun patient enregistré pour le moment")}</div>
                ) : recentPatients.map(p => (
                  <div key={p.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: "1px solid #f8fafc" }}>
                    <div style={{ width: 36, height: 36, borderRadius: "50%", background: `linear-gradient(135deg,${TEAL},${TEAL_LIGHT})`, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontWeight: 700, fontSize: 13, flexShrink: 0 }}>{p.prenom?.charAt(0)}</div>
                    <div style={{ flex: "1 1 150px", minWidth: 0 }}>
                      <div style={{ fontWeight: 600, color: "#0f172a", fontSize: 13 }}>{p.prenom} {p.nom}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{p.numero_matricule}{p.telephone ? ` · ${p.telephone}` : ""}</div>
                    </div>
                    {p.groupe_sanguin && <span style={{ padding: "2px 8px", background: "#fef2f2", color: "#ef4444", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{p.groupe_sanguin}</span>}
                    <span style={{ fontSize: 11, color: "#94a3b8", flexShrink: 0 }}>{fmtDate(p.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── PATIENTS ── */}
          {section === "patients" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", gap: 10 }}>
                <div style={{ position: "relative", flex: 1 }}>
                  <svg style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} width="14" height="14" fill="none" stroke="#94a3b8" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("Rechercher par nom, prénom, matricule, téléphone...")} style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px 8px 32px", fontSize: 13, color: "#0f172a", outline: "none", boxSizing: "border-box" }} />
                </div>
                <select value={bloodFilter} onChange={e => setBloodFilter(e.target.value)} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", fontSize: 13, color: "#0f172a", outline: "none" }}>
                  <option value="">{tr("Tous groupes")}</option>
                  {BLOOD_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                      {["Matricule", "Patient", "Sexe", "Né(e) le", "Gr. sanguin", "Téléphone", "Allergies", "Solde dû", "Actions"].map(h => (
                        <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPatients.length === 0 ? (
                      <tr><td colSpan={9} style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun patient trouvé")}</td></tr>
                    ) : filteredPatients.map(p => (
                      <tr key={p.id} style={{ borderBottom: "1px solid #f8fafc" }}
                        onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "#fafafa"}
                        onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = "transparent"}>
                        <td style={{ padding: "11px 16px", fontFamily: "monospace", fontSize: 11, color: "#94a3b8" }}>{p.numero_matricule}</td>
                        <td style={{ padding: "11px 16px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ width: 36, height: 36, borderRadius: "50%", background: `linear-gradient(135deg,${TEAL},${TEAL_LIGHT})`, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 12, fontWeight: 700, flexShrink: 0, overflow: "hidden" }}>{p.photo_url ? <img src={getPhotoUrl(p.photo_url) || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : p.prenom?.charAt(0)}</div>
                            <span style={{ fontWeight: 600, color: "#0f172a", minWidth: 120 }}>{p.prenom} {p.nom}</span>
                          </div>
                        </td>
                        <td style={{ padding: "11px 16px", color: "#64748b" }}>{p.sexe || "—"}</td>
                        <td style={{ padding: "11px 16px", color: "#64748b" }}>{fmtDate(p.date_naissance)}</td>
                        <td style={{ padding: "11px 16px" }}>
                          {p.groupe_sanguin ? <span style={{ padding: "2px 8px", background: "#fef2f2", color: "#ef4444", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{p.groupe_sanguin}</span> : <span style={{ color: "#94a3b8" }}>—</span>}
                        </td>
                        <td style={{ padding: "11px 16px", color: "#475569" }}>{p.telephone || "—"}</td>
                        <td style={{ padding: "11px 16px", color: "#94a3b8", fontSize: 12, maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.allergies || "—"}</td>
                        <td style={{ padding: "11px 16px" }}>
                          {+p.solde_du > 0 ? <span style={{ padding: "2px 8px", background: "#fef2f2", color: "#ef4444", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{fmtMoney(p.solde_du)}</span> : <span style={{ color: "#94a3b8" }}>—</span>}
                        </td>
                        <td style={{ padding: "11px 16px" }}>
                          <div style={{ display: "flex", gap: 10 }}>
                            <button onClick={async () => {
                              setHistoryPatient(p);
                              const d = await get(`/records?patient_id=${p.id}`);
                              if (d.success) setHistoryRecords(d.records);
                            }} style={{ color: TEAL_DARK, background: "none", border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("📈 Historique")}</button>
                            <button onClick={() => setCartePatient(p)} style={{ color: "#0369a1", background: "none", border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>{tr("🪪 Carte")}</button>
                            <button onClick={() => { setForm({ id: p.id, nom: p.nom, prenom: p.prenom, date_naissance: p.date_naissance ? String(p.date_naissance).slice(0, 10) : "", sexe: p.sexe || "", telephone: p.telephone || "", adresse: p.adresse || "", groupe_sanguin: p.groupe_sanguin || "", allergies: p.allergies || "", photo_url: p.photo_url || null }); setModal("add-patient"); }} style={{ color: "#475569", background: "none", border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Modifier")}</button>
                            <button onClick={async () => { if (confirm(tr("Supprimer le dossier de {nom} ?", { nom: `${p.prenom} ${p.nom}` }))) { const d = await del(`/patients/${p.id}`); if (d.success) { setPatients(ps => ps.filter(x => x.id !== p.id)); showToast(trHors("Patient supprimé")); } else showToast(trHors(d.message || "Erreur"), false); }}} style={{ color: "#ef4444", background: "none", border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Supprimer")}</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredPatients.length > 0 && <div style={{ padding: "10px 16px", borderTop: "1px solid #f1f5f9", fontSize: 12, color: "#94a3b8" }}>{tr(filteredPatients.length > 1 ? "{n} patients" : "{n} patient", { n: filteredPatients.length })}</div>}
              </div>
            </div>
          )}

          {/* ── PERSONNEL ── */}
          {section === "staff" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
              {staff.length === 0 ? (
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center", gridColumn: "1/-1" }}>
                  <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucun membre du personnel enregistré")}</div>
                </div>
              ) : staff.map(s => {
                const roleStyle = ROLE_COLORS[s.role] || ROLE_COLORS["Autre"];
                return (
                  <div key={s.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
                      <div style={{ width: 44, height: 44, borderRadius: "50%", background: `linear-gradient(135deg,${TEAL},${TEAL_LIGHT})`, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontWeight: 700, fontSize: 16, flexShrink: 0 }}>{s.prenom?.charAt(0)}</div>
                      <div>
                        <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{s.prenom} {s.nom}</div>
                        <span style={{ padding: "2px 9px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: roleStyle.bg, color: roleStyle.color }}>{s.role}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b", lineHeight: 2 }}>
                      {s.service    && <div>🏥 {s.service}</div>}
                      {s.specialite && <div>🔬 {s.specialite}</div>}
                      {s.telephone  && <div>📞 {s.telephone}</div>}
                      {s.email      && <div>✉ {s.email}</div>}
                      {s.matricule  && <div style={{ fontFamily: "monospace", color: "#94a3b8", fontSize: 11 }}>{s.matricule}</div>}
                    </div>
                    {(s.telephone || s.email) && (
                      <button onClick={() => setLienPour({ prenom: s.prenom, telephone: s.telephone, email: s.email, role: s.role || "membre du personnel" })}
                        style={{ marginTop: 14, marginInlineEnd: 8, color: "#0369a1", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 700, padding: "4px 10px" }}>{tr("📲 Envoyer le lien")}</button>
                    )}
                    <ActionsFiche url={`${BASE(tenantCode!)}/staff/${s.id}`} fiche={s} colonnes={["nom", "prenom", "role", "service", "specialite", "telephone", "email"]}
                      choix={{ role: ROLES_CLINIC, service: ["", ...SERVICES] }} couleur={TEAL} apres={() => get("/staff").then(d => d.success && setStaff(d.staff))} style={{ marginTop: 14, marginInlineEnd: 8 }} />
                    <button onClick={async () => { if (confirm(trHors("Retirer {nom} du personnel ?", { nom: `${s.prenom} ${s.nom}` }))) { const d = await del(`/staff/${s.id}`); if (d.success) { setStaff(ss => ss.filter(x => x.id !== s.id)); showToast(trHors("Personnel retiré")); } else showToast(trHors(d.message || "Erreur"), false); }}} style={{ marginTop: 14, color: "#ef4444", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600, padding: "4px 10px" }}>{tr("Retirer")}</button>
                  </div>
                );
              })}
            </div>
          )}

          {/* ── RENDEZ-VOUS ── */}
          {section === "appointments" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", gap: 4, background: "white", borderRadius: 10, padding: 5, border: "1px solid #e2e8f0", maxWidth: 420 }}>
                {([
                  { id: "list",     label: "Rendez-vous" },
                  { id: "requests", label: "Demandes en ligne", badge: appointmentRequests.filter(r => r.statut === "nouvelle").length },
                ] as { id: "list"|"requests"; label: string; badge?: number }[]).map(t => (
                  <button key={t.id} onClick={() => setAppointmentsTab(t.id)}
                    style={{ flex: "1 1 auto", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "9px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontSize: 13, fontWeight: appointmentsTab === t.id ? 700 : 500, background: appointmentsTab === t.id ? TEAL : "transparent", color: appointmentsTab === t.id ? "white" : "#64748b", transition: "all 0.15s" }}>
                    {tr(t.label)}
                    {!!t.badge && (
                      <span style={{ background: appointmentsTab === t.id ? "rgba(255,255,255,0.25)" : "#ef4444", color: "white", fontSize: 10, fontWeight: 700, padding: "1px 7px", borderRadius: 10 }}>{t.badge}</span>
                    )}
                  </button>
                ))}
              </div>

              {appointmentsTab === "requests" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {appointmentRequests.length === 0 ? (
                    <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                      <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucune demande de rendez-vous reçue depuis la vitrine publique")}</div>
                    </div>
                  ) : appointmentRequests.map(r => (
                    <div key={r.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 20px", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", opacity: r.statut === "nouvelle" ? 1 : 0.6 }}>
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{r.nom} · <span style={{ fontWeight: 500, color: "#64748b" }}>{r.telephone}</span></div>
                          <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                            {r.service && <>{r.service} · </>}{r.date_souhaitee ? fmtDate(r.date_souhaitee) : tr("Date non précisée")}
                          </div>
                          {r.motif && <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>{r.motif}</div>}
                        </div>
                        {r.statut === "nouvelle" ? (
                          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                            <button onClick={async () => {
                              const d = await put(`/appointment-requests/${r.id}/convert`, {});
                              if (d.success) { setAppointmentRequests(rs => rs.map(x => x.id === r.id ? { ...x, statut: "converti" } : x)); showToast(trHors("Patient et rendez-vous créés")); }
                              else showToast(trHors(d.message || "Erreur"), false);
                            }} style={{ padding: "6px 12px", background: TEAL, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>{tr("Créer RDV")}</button>
                            <button onClick={async () => {
                              const d = await put(`/appointment-requests/${r.id}/reject`, {});
                              if (d.success) setAppointmentRequests(rs => rs.map(x => x.id === r.id ? { ...x, statut: "rejetee" } : x));
                              else showToast(trHors(d.message || "Erreur"), false);
                            }} style={{ padding: "6px 12px", background: "#fef2f2", color: "#ef4444", border: "1px solid #fecaca", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Rejeter")}</button>
                          </div>
                        ) : (
                          <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: r.statut === "converti" ? "#f0fdf0" : "#fef2f2", color: r.statut === "converti" ? "#1a8f1a" : "#ef4444", flexShrink: 0 }}>
                            {r.statut === "converti" ? tr("✓ Converti") : tr("Rejetée")}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {appointmentsTab === "list" && (
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                    {["Date", "Heure", "Patient", "Médecin", "Service", "Motif", "Statut", "Actions"].map(h => (
                      <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {appointments.length === 0 ? (
                    <tr><td colSpan={8} style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun rendez-vous")}</td></tr>
                  ) : appointments.map(a => {
                    const statusMap: Record<string, { bg: string; color: string; label: string }> = {
                      confirmed: { bg: "#f0fdf0", color: "#1a8f1a", label: "Confirmé" },
                      done:      { bg: "#eff6ff", color: "#0369a1", label: "Terminé" },
                      cancelled: { bg: "#fef2f2", color: "#ef4444", label: "Annulé" },
                      pending:   { bg: "#fffbeb", color: "#d97706", label: "En attente" },
                    };
                    const st = statusMap[a.statut] || statusMap.pending;
                    const isUrgent = a.service === "Urgences";
                    return (
                      <tr key={a.id} style={{ borderBottom: "1px solid #f8fafc", background: isUrgent && a.statut === "pending" ? "#fff7f7" : "transparent" }}
                        onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "#fafafa"}
                        onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = isUrgent && a.statut === "pending" ? "#fff7f7" : "transparent"}>
                        <td style={{ padding: "11px 16px", color: "#475569" }}>{fmtDate(a.date_rdv)}</td>
                        <td style={{ padding: "11px 16px", color: "#64748b" }}>{a.heure || "—"}</td>
                        <td style={{ padding: "11px 16px", fontWeight: 600, color: "#0f172a" }}>{a.p_prenom} {a.p_nom}</td>
                        <td style={{ padding: "11px 16px", color: "#475569" }}>{a.s_prenom ? `${a.s_prenom} ${a.s_nom}` : "—"}</td>
                        <td style={{ padding: "11px 16px" }}>
                          {isUrgent ? <span style={{ padding: "2px 8px", background: "#fef2f2", color: "#ef4444", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{tr("🚨 Urgences")}</span> : <span style={{ color: "#64748b" }}>{a.service || "—"}</span>}
                        </td>
                        <td style={{ padding: "11px 16px", color: "#64748b", fontSize: 12, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.motif || "—"}</td>
                        <td style={{ padding: "11px 16px" }}>
                          <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{tr(st.label)}</span>
                        </td>
                        <td style={{ padding: "11px 16px" }}>
                          <div style={{ display: "flex", gap: 4 }}>
                            {a.statut !== "confirmed" && a.statut !== "done" && (
                              <button onClick={async () => { const d = await put(`/appointments/${a.id}`, { statut: "confirmed" }); if (d.success) { setAppointments(as => as.map(x => x.id === a.id ? { ...x, statut: "confirmed" } : x)); showToast(trHors("RDV confirmé")); } else showToast(trHors(d.message || "Erreur"), false); }} style={{ padding: "4px 8px", background: "#f0fdf0", color: "#1a8f1a", border: "1px solid #bbf7bb", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Confirmer")}</button>
                            )}
                            {a.statut === "confirmed" && (
                              <button onClick={async () => { const d = await put(`/appointments/${a.id}`, { statut: "done" }); if (d.success) { setAppointments(as => as.map(x => x.id === a.id ? { ...x, statut: "done" } : x)); showToast(trHors("RDV terminé")); } else showToast(trHors(d.message || "Erreur"), false); }} style={{ padding: "4px 8px", background: "#eff6ff", color: "#0369a1", border: "1px solid #bfdbfe", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Terminé")}</button>
                            )}
                            {a.statut !== "cancelled" && a.statut !== "done" && (
                              <button onClick={() => envoyerRappel(tenantCode, a.p_tel, `Bonjour ${a.p_prenom || ""}, ${tenant?.name || "la clinique"} vous rappelle votre rendez-vous le ${dateTexte(a.date_rdv)}${a.heure ? ` à ${a.heure}` : ""}${a.s_nom ? ` avec ${a.s_prenom || ""} ${a.s_nom}` : ""}. Merci de prévenir en cas d'empêchement.`)} style={{ padding:"5px 10px",background:"#f0fdf4",color:"#15803d",border:"1px solid #bbf7d0",borderRadius:6,cursor:"pointer",fontSize:11,fontWeight:600 }}>{tr("📲 Rappel")}</button>
                            )}
                            {a.statut !== "cancelled" && a.statut !== "done" && (
                              <button onClick={async () => { const d = await put(`/appointments/${a.id}`, { statut: "cancelled" }); if (d.success) { setAppointments(as => as.map(x => x.id === a.id ? { ...x, statut: "cancelled" } : x)); showToast(trHors("RDV annulé")); } else showToast(trHors(d.message || "Erreur"), false); }} style={{ padding: "4px 8px", background: "#fef2f2", color: "#ef4444", border: "1px solid #fecaca", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Annuler")}</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
              )}
            </div>
          )}

          {/* ── ORDONNANCES ── */}
          {section === "prescriptions" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {prescriptions.length === 0 ? (
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                  <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucune ordonnance créée")}</div>
                </div>
              ) : prescriptions.map(p => (
                <div key={p.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{p.p_prenom} {p.p_nom}</div>
                      <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{fmtDate(p.date_prescription || p.created_at)} · Dr. {p.s_nom || "?"}</div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <span style={{ padding: "3px 10px", background: "#f0fdfa", color: TEAL_DARK, borderRadius: 20, fontSize: 11, fontWeight: 600, fontFamily: "monospace" }}>N° {p.numero_ordo}</span>
                      <button onClick={() => printPrescription(p, tenant.name, tenant.logo_url)} style={{ display: "flex", alignItems: "center", gap: 5, padding: "5px 12px", background: "#f0fdfa", color: TEAL_DARK, border: `1px solid #99f6e4`, borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
                        <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                        {tr("Imprimer")}
                      </button>
                      <button onClick={() => envoyerAuPatient(p.patient_id, "ordonnance", p.id)} disabled={envoiEnCours === `ordonnance-${p.id}`}
                        style={{ padding: "5px 12px", background: TEAL, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                        {envoiEnCours === `ordonnance-${p.id}` ? "…" : tr("📤 Envoyer au patient")}
                      </button>
                    </div>
                  </div>
                  {p.diagnostic && <p style={{ fontSize: 13, color: "#475569", marginBottom: 10 }}><strong>{tr("Diagnostic :")}</strong> {p.diagnostic}</p>}
                  {Array.isArray(p.medicaments) && p.medicaments.length > 0 && (
                    <div style={{ background: "#f8fafc", borderRadius: 8, padding: "12px 14px" }}>
                      <p style={{ fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{tr("Médicaments")}</p>
                      {p.medicaments.map((m, i) => <div key={i} style={{ fontSize: 13, color: "#475569", padding: "2px 0" }}>◆ {nomMedicament(m)}</div>)}
                    </div>
                  )}
                  {p.notes && <p style={{ fontSize: 12, color: "#94a3b8", marginTop: 8 }}>{p.notes}</p>}
                </div>
              ))}
            </div>
          )}

          {/* ── DOSSIERS MÉDICAUX ── */}
          {section === "records" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {records.length === 0 ? (
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                  <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucun dossier médical enregistré")}</div>
                </div>
              ) : records.map(r => (
                <div key={r.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.06)", borderLeft: `3px solid ${TEAL}` }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 10 }}>
                    <div>
                      <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{r.p_prenom} {r.p_nom}</div>
                      <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{fmtDate(r.date_visite)} · Dr. {r.s_nom || "?"} · {r.type_consultation || "Consultation"}</div>
                    </div>
                    <div style={{ display: "flex", gap: 12, fontSize: 12 }}>
                      {r.poids       && <span style={{ color: "#475569" }}>⚖️ {r.poids} kg</span>}
                      {r.tension     && <span style={{ color: "#475569" }}>🩺 {r.tension}</span>}
                      {r.temperature && <span style={{ color: +r.temperature > 38 ? "#ef4444" : "#475569" }}>🌡️ {r.temperature}°C</span>}
                    </div>
                  </div>
                  {r.diagnostic && <p style={{ fontSize: 13, color: "#475569", marginBottom: 6 }}><strong>{tr("Diagnostic :")}</strong> {r.diagnostic}</p>}
                  {r.traitement && <p style={{ fontSize: 13, color: "#475569" }}><strong>{tr("Traitement :")}</strong> {r.traitement}</p>}
                </div>
              ))}
            </div>
          )}

          {/* ── LABORATOIRE & IMAGERIE ── */}
          {section === "exams" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", gap: 4, background: "white", borderRadius: 10, padding: 5, border: "1px solid #e2e8f0", maxWidth: 340 }}>
                {([{ id: "laboratoire", label: "🧪 Laboratoire" }, { id: "imagerie", label: "📷 Imagerie" }] as { id: "laboratoire"|"imagerie"; label: string }[]).map(t => (
                  <button key={t.id} onClick={() => setExamsCategory(t.id)}
                    style={{ flex: 1, padding: "9px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontSize: 13, fontWeight: examsCategory === t.id ? 700 : 500, background: examsCategory === t.id ? TEAL : "transparent", color: examsCategory === t.id ? "white" : "#64748b", transition: "all 0.15s" }}>
                    {tr(t.label)}
                  </button>
                ))}
              </div>
              {exams.filter(e => e.categorie === examsCategory).length === 0 ? (
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                  <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucun examen")}{" "}{examsCategory === "laboratoire" ? tr("de laboratoire") : tr("d'imagerie")}{" "}{tr("enregistré")}</div>
                </div>
              ) : exams.filter(e => e.categorie === examsCategory).map(e => {
                const done = e.statut === "termine";
                return (
                  <div key={e.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.06)", borderLeft: `3px solid ${done ? TEAL : "#f59e0b"}` }}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{e.p_prenom} {e.p_nom}</div>
                        <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{e.type_examen}{" "}{tr("· Prescrit le")}{" "}{fmtDate(e.date_prescription)} {e.s_nom ? `· Dr. ${e.s_nom}` : ""}</div>
                      </div>
                      <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, background: done ? "#f0fdf0" : "#fffbeb", color: done ? "#1a8f1a" : "#d97706" }}>{done ? tr("✓ Résultat disponible") : tr("⏳ En attente")}</span>
                    </div>
                    {done ? (
                      <>
                        {e.resultat && <p style={{ fontSize: 13, color: "#475569", marginBottom: 6 }}>{e.resultat}</p>}
                        <p style={{ fontSize: 11, color: "#94a3b8" }}>{tr("Résultat rendu le")}{" "}{fmtDate(e.date_resultat)}</p>
                        <button onClick={() => envoyerAuPatient(e.patient_id, "examen", e.id)} disabled={envoiEnCours === `examen-${e.id}`}
                          style={{ marginTop: 8, padding: "6px 14px", background: TEAL, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                          {envoiEnCours === `examen-${e.id}` ? "…" : tr("📤 Envoyer le résultat au patient")}
                        </button>
                      </>
                    ) : (
                      <button onClick={() => { setResultModalExam(e); setForm({ resultat: "", statut: "termine", date_resultat: new Date().toISOString().slice(0,10) }); }}
                        style={{ padding: "6px 14px", background: TEAL, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                        {tr("Saisir le résultat")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ── VACCINATION ── */}
          {section === "vaccinations" && (
            <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                    {["Patient", "Vaccin", "Dose", "Date d'administration", "Prochain rappel", "Actions"].map(h => (
                      <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {vaccinations.length === 0 ? (
                    <tr><td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucune vaccination enregistrée")}</td></tr>
                  ) : vaccinations.map(v => {
                    const rappelDue = v.prochain_rappel && new Date(v.prochain_rappel) <= new Date();
                    return (
                      <tr key={v.id} style={{ borderBottom: "1px solid #f8fafc", background: rappelDue ? "#fffbeb" : "transparent" }}>
                        <td style={{ padding: "11px 16px", fontWeight: 600, color: "#0f172a" }}>{v.p_prenom} {v.p_nom}</td>
                        <td style={{ padding: "11px 16px", color: "#475569" }}>{v.vaccin}</td>
                        <td style={{ padding: "11px 16px", color: "#64748b" }}>{v.dose || "—"}</td>
                        <td style={{ padding: "11px 16px", color: "#64748b" }}>{fmtDate(v.date_administration)}</td>
                        <td style={{ padding: "11px 16px" }}>
                          {v.prochain_rappel
                            ? <span style={{ color: rappelDue ? "#d97706" : "#64748b", fontWeight: rappelDue ? 700 : 400 }}>{rappelDue && "⚠️ "}{fmtDate(v.prochain_rappel)}</span>
                            : <span style={{ color: "#94a3b8" }}>—</span>}
                        </td>
                        <td style={{ padding: "11px 16px" }}>
                          <button onClick={async () => { if (confirm(tr("Supprimer cette entrée du carnet de vaccination ?"))) { const d = await del(`/vaccinations/${v.id}`); if (d.success) { setVaccinations(vs => vs.filter(x => x.id !== v.id)); showToast(trHors("Entrée supprimée")); } else showToast(trHors(d.message || "Erreur"), false); }}} style={{ color: "#ef4444", background: "none", border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{tr("Supprimer")}</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* ── HOSPITALISATION ── */}
          {section === "hospitalisation" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", gap: 4, background: "white", borderRadius: 10, padding: 5, border: "1px solid #e2e8f0", maxWidth: 340 }}>
                {([{ id: "admissions", label: "Admissions" }, { id: "beds", label: "Chambres & lits" }] as { id: "admissions"|"beds"; label: string }[]).map(t => (
                  <button key={t.id} onClick={() => setHospitalTab(t.id)}
                    style={{ flex: 1, padding: "9px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontSize: 13, fontWeight: hospitalTab === t.id ? 700 : 500, background: hospitalTab === t.id ? TEAL : "transparent", color: hospitalTab === t.id ? "white" : "#64748b" }}>
                    {tr(t.label)}
                  </button>
                ))}
              </div>

              {hospitalTab === "admissions" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {admissions.length === 0 ? (
                    <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                      <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucune admission enregistrée")}</div>
                    </div>
                  ) : admissions.map(a => {
                    const enCours = a.statut === "en_cours";
                    return (
                      <div key={a.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 18, boxShadow: "0 1px 3px rgba(0,0,0,0.06)", borderLeft: `3px solid ${enCours ? "#d97706" : TEAL}` }}>
                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <div>
                            <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 15 }}>{a.p_prenom} {a.p_nom} {a.bed_numero && <span style={{ fontWeight: 500, color: "#64748b", fontSize: 12 }}>{tr("· Chambre/Lit")}{" "}{a.bed_numero}</span>}</div>
                            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{tr("Admis le")}{" "}{new Date(a.date_admission).toLocaleString(localeDate())} {a.s_nom ? `· Dr. ${a.s_nom}` : ""}</div>
                            {a.motif_admission && <p style={{ fontSize: 13, color: "#475569", marginTop: 6 }}>{a.motif_admission}</p>}
                            {a.date_sortie && <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>{tr("Sorti le")}{" "}{new Date(a.date_sortie).toLocaleString(localeDate())}</div>}
                          </div>
                          {enCours ? (
                            <button onClick={async () => {
                              const d = await put(`/admissions/${a.id}/discharge`, {});
                              if (d.success) { loadSection("hospitalisation"); showToast(trHors("Patient sorti, lit libéré")); } else showToast(trHors(d.message || "Erreur : rien n'a été enregistré"), false);
                            }} style={{ padding: "6px 14px", background: "#f0fdf0", color: "#1a8f1a", border: "1px solid #bbf7bb", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                              {tr("Enregistrer la sortie")}
                            </button>
                          ) : (
                            <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: "#f0fdf0", color: "#1a8f1a", flexShrink: 0 }}>{tr("✓ Sorti")}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {hospitalTab === "beds" && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 12 }}>
                  {beds.length === 0 ? (
                    <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center", gridColumn: "1/-1" }}>
                      <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucune chambre/lit enregistré")}</div>
                    </div>
                  ) : beds.map(b => {
                    const occupe = b.statut === "occupe";
                    return (
                      <div key={b.id} style={{ background: "white", borderRadius: 12, border: `1px solid ${occupe ? "#fecaca" : "#bbf7bb"}`, padding: 16, textAlign: "center" }}>
                        <div style={{ fontSize: 24, marginBottom: 6 }}>{occupe ? "🛌" : "🛏️"}</div>
                        <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{b.numero}</div>
                        <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 8 }}>{b.type_chambre}</div>
                        <span style={{ padding: "2px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, background: occupe ? "#fef2f2" : "#f0fdf0", color: occupe ? "#ef4444" : "#1a8f1a" }}>{occupe ? tr("Occupé") : tr("Libre")}</span>
                        <div style={{ marginTop: 8 }}>
                          <ActionsFiche url={`${BASE(tenantCode!)}/beds/${b.id}`} fiche={b} colonnes={["numero", "type_chambre"]} choix={{ type_chambre: ["commune","privée","VIP","soins intensifs","maternité","pédiatrie"] }} couleur={TEAL} apres={() => get("/beds").then(d => d.success && setBeds(d.beds))} />
                        </div>
                        {!occupe && (
                          <div style={{ marginTop: 8 }}>
                            <button onClick={async () => { if (confirm(trHors("Supprimer {nom} ?", { nom: b.numero }))) { const d = await del(`/beds/${b.id}`); if (d.success) { setBeds(bs => bs.filter(x => x.id !== b.id)); } else showToast(trHors(d.message || "Erreur"), false); }}} style={{ color: "#ef4444", background: "none", border: "none", cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Supprimer")}</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── AVIS PATIENTS ── */}
          {section === "avis" && (() => {
            const approved = reviews.filter(r => r.statut === "approuve");
            const moyenne = approved.length ? (approved.reduce((s, r) => s + r.note, 0) / approved.length).toFixed(1) : "—";
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "16px 20px", display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ fontSize: 28, fontWeight: 800, color: TEAL_DARK }}>{moyenne}<span style={{ fontSize: 14, color: "#94a3b8", fontWeight: 500 }}> / 5</span></div>
                  <div style={{ fontSize: 13, color: "#64748b" }}>{tr(approved.length > 1 ? "{n} avis publiés" : "{n} avis publié", { n: approved.length })}{" "}{tr("sur la vitrine ·")}{" "}{reviews.filter(r => r.statut === "en_attente").length}{" "}{tr("en attente de validation")}</div>
                </div>
                {reviews.length === 0 ? (
                  <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                    <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Aucun avis reçu pour le moment")}</div>
                  </div>
                ) : reviews.map(r => (
                  <div key={r.id} style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 18, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ color: "#f59e0b", fontSize: 15, marginBottom: 4 }}>{"★".repeat(r.note)}{"☆".repeat(5 - r.note)}</div>
                        <div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{r.nom_patient || "Patient anonyme"}</div>
                        <div style={{ fontSize: 11, color: "#94a3b8" }}>{new Date(r.created_at).toLocaleDateString(localeDate())}</div>
                        {r.commentaire && <p style={{ fontSize: 13, color: "#475569", marginTop: 8 }}>{r.commentaire}</p>}
                      </div>
                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        {r.statut === "en_attente" && (
                          <button onClick={async () => { const d = await put(`/reviews/${r.id}`, { statut: "approuve" }); if (d.success) { setReviews(rs => rs.map(x => x.id === r.id ? { ...x, statut: "approuve" } : x)); } else showToast(trHors(d.message || "Erreur"), false); }} style={{ padding: "5px 12px", background: "#f0fdf0", color: "#1a8f1a", border: "1px solid #bbf7bb", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Approuver")}</button>
                        )}
                        <button onClick={async () => { if (confirm(tr("Supprimer cet avis ?"))) { const d = await del(`/reviews/${r.id}`); if (d.success) { setReviews(rs => rs.filter(x => x.id !== r.id)); } else showToast(trHors(d.message || "Erreur"), false); }}} style={{ padding: "5px 12px", background: "#fef2f2", color: "#ef4444", border: "1px solid #fecaca", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Supprimer")}</button>
                      </div>
                      {r.statut === "en_attente" && <span style={{ padding: "2px 8px", background: "#fffbeb", color: "#d97706", borderRadius: 20, fontSize: 10, fontWeight: 700, flexShrink: 0 }}>{tr("En attente")}</span>}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}

          {/* ── PAIEMENTS ── */}
          {section === "payments" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="clinic-chiffres" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
                {[
                  { label: "Total encaissé",  val: fmtMoney(payments.reduce((s, p) => s + +p.montant, 0)),  color: TEAL,      bg: "#f0fdfa" },
                  { label: "Ce mois",         val: fmtMoney(payments.filter(p => { const d = new Date(p.date_paiement), m = new Date(); return d.getMonth() === m.getMonth() && d.getFullYear() === m.getFullYear(); }).reduce((s, p) => s + +p.montant, 0)), color: "#0369a1", bg: "#eff6ff" },
                  { label: "Transactions",    val: payments.length,                                         color: "#7c3aed", bg: "#f5f3ff" },
                ].map((c, i) => (
                  <div key={i} style={{ background: "white", borderRadius: 10, border: "1px solid #e2e8f0", padding: "14px 16px", borderLeft: `3px solid ${c.color}` }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{tr(c.label)}</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: c.color }}>{c.val}</div>
                  </div>
                ))}
              </div>
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                      {["N° Reçu", "Patient", "Montant", "Motif", "Mode", "Date", "Reçu"].map(h => (
                        <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {payments.length === 0 ? (
                      <tr><td colSpan={7} style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucun paiement enregistré")}</td></tr>
                    ) : payments.map(p => (
                      <tr key={p.id} style={{ borderBottom: "1px solid #f8fafc" }}
                        onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "#fafafa"}
                        onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = "transparent"}>
                        <td style={{ padding: "11px 16px", fontFamily: "monospace", fontSize: 11, color: "#94a3b8" }}>{p.recu_numero}</td>
                        <td style={{ padding: "11px 16px", fontWeight: 600, color: "#0f172a" }}>{p.p_prenom} {p.p_nom}</td>
                        <td style={{ padding: "11px 16px", fontWeight: 700, color: TEAL_DARK, fontSize: 14 }}>{fmtMoney(p.montant)}</td>
                        <td style={{ padding: "11px 16px", color: "#475569" }}>{p.motif || "—"}</td>
                        <td style={{ padding: "11px 16px" }}>
                          <span style={{ padding: "2px 8px", background: "#f1f5f9", color: "#475569", borderRadius: 20, fontSize: 11, fontWeight: 500 }}>{tr(PAYMENT_LABELS[p.mode_paiement] || p.mode_paiement)}</span>
                        </td>
                        <td style={{ padding: "11px 16px", color: "#64748b" }}>{fmtDate(p.date_paiement)}</td>
                        <td style={{ padding: "11px 16px" }}>
                          {/* Reçu à imprimer ou à télécharger en PDF */}
                          <button onClick={() => imprimerRecu({
                            titre: "Reçu de paiement", numero: p.recu_numero || p.id, date: p.date_paiement || p.created_at,
                            etablissement: tenant || {}, couleur: TEAL,
                            client: `${p.p_prenom || ""} ${p.p_nom || ""}`.trim() || null, clientTelephone: p.p_tel || null,
                            lignes: [{ libelle: p.motif || "Paiement", montant: +p.montant || 0 }],
                            total: +p.montant || 0, paye: +p.montant || 0,
                            modePaiement: p.mode_paiement ? (PAYMENT_LABELS[p.mode_paiement] || p.mode_paiement) : null,
                          })} style={{ padding: "5px 10px", background: "#f0fdfa", color: TEAL_DARK, border: "1px solid #99f6e4", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>{tr("🧾 Reçu")}</button>
                          <ActionsFiche url={`${BASE(tenantCode!)}/payments/${p.id}`} fiche={p} couleur={TEAL} apres={() => get("/payments").then(d => d.success && setPayments(d.payments))} supprimer="Supprimer ce paiement ? Il sera aussi retiré des recettes." style={{ marginInlineStart: 6 }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── FACTURES ── */}
          {section === "factures" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="clinic-chiffres" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
                {[
                  { label: "Total facturé",    val: fmtMoney(invoices.reduce((s, f) => s + +f.total, 0)),                         color: TEAL,      bg: "#f0fdfa" },
                  { label: "Payées",           val: invoices.filter(f => f.statut === "paye").length,                             color: "#1a8f1a", bg: "#f0fdf0" },
                  { label: "En attente",       val: invoices.filter(f => f.statut !== "paye").length,                             color: "#d97706", bg: "#fffbeb" },
                ].map((c, i) => (
                  <div key={i} style={{ background: "white", borderRadius: 10, border: "1px solid #e2e8f0", padding: "14px 16px", borderLeft: `3px solid ${c.color}` }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{tr(c.label)}</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: c.color }}>{c.val}</div>
                  </div>
                ))}
              </div>
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                      {["N° Facture", "Patient", "Médecin", "Total", "Statut", "Date", "Actions"].map(h => (
                        <th key={h} style={{ padding: "10px 16px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.length === 0 ? (
                      <tr><td colSpan={7} style={{ padding: "40px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>{tr("Aucune facture créée")}</td></tr>
                    ) : invoices.map(f => {
                      const isPaid = f.statut === "paye";
                      const isPartial = f.statut === "partiel";
                      const reste = Math.max(0, +f.total - +(f.montant_paye || 0));
                      return (
                        <Fragment key={f.id}>
                        <tr style={{ borderBottom: payingInvoiceId === f.id ? "none" : "1px solid #f8fafc" }}
                          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "#fafafa"}
                          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = "transparent"}>
                          <td style={{ padding: "11px 16px", fontFamily: "monospace", fontSize: 11, color: "#94a3b8" }}>{f.numero_facture}</td>
                          <td style={{ padding: "11px 16px", fontWeight: 600, color: "#0f172a" }}>{f.p_prenom || ""} {f.p_nom || <span style={{ color: "#94a3b8", fontWeight: 400 }}>{tr("Anonyme")}</span>}</td>
                          <td style={{ padding: "11px 16px", color: "#475569" }}>{f.s_nom ? `Dr. ${f.s_prenom || ""} ${f.s_nom}` : "—"}</td>
                          <td style={{ padding: "11px 16px", fontWeight: 700, color: TEAL_DARK, fontSize: 14 }}>{fmtMoney(f.total)}{isPartial && <div style={{ fontSize: 10, color: "#d97706", fontWeight: 600 }}>{tr("Reste")}{" "}{fmtMoney(reste)}</div>}</td>
                          <td style={{ padding: "11px 16px" }}>
                            <span style={{ padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600, background: isPaid ? "#f0fdf0" : isPartial ? "#fff7ed" : "#fffbeb", color: isPaid ? "#1a8f1a" : isPartial ? "#c2410c" : "#d97706" }}>{isPaid ? tr("✓ Payée") : isPartial ? tr("◐ Partiel") : tr("⏳ En attente")}</span>
                          </td>
                          <td style={{ padding: "11px 16px", color: "#64748b" }}>{fmtDate(f.date_facture || f.created_at)}</td>
                          <td style={{ padding: "11px 16px" }}>
                            <div style={{ display: "flex", gap: 6 }}>
                              <button onClick={() => printInvoice(f, tenant.name, tenant.logo_url)} style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 10px", background: "#f0fdfa", color: TEAL_DARK, border: "1px solid #99f6e4", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                <svg width="11" height="11" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                                {tr("PDF")}
                              </button>
                              {!isPaid && (
                                <button onClick={async () => {
                                  const d = await put(`/invoices/${f.id}`, { statut: "paye", mode_paiement: f.mode_paiement || "especes" });
                                  if (d.success) { setInvoices(inv => inv.map(x => x.id === f.id ? { ...x, statut: "paye", montant_paye: x.total } : x)); showToast(trHors("Facture marquée payée")); } else showToast(trHors(d.message || "Erreur : rien n'a été enregistré"), false);
                                }} style={{ padding: "4px 10px", background: "#f0fdf0", color: "#1a8f1a", border: "1px solid #bbf7bb", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                  {tr("Payée")}
                                </button>
                              )}
                              {!isPaid && (
                                <button onClick={() => { setPayingInvoiceId(payingInvoiceId === f.id ? null : f.id); setPartialAmount(String(f.montant_paye || "")); }} style={{ padding: "4px 10px", background: "#fff7ed", color: "#c2410c", border: "1px solid #fed7aa", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                  {tr("Acompte")}
                                </button>
                              )}
                              {!isPaid && f.p_tel && (
                                <button onClick={() => envoyerRappel(tenantCode, f.p_tel, `Bonjour ${f.p_prenom || ""}, un rappel de ${tenant?.name || "notre clinique"} : la facture N° ${f.numero_facture} de ${fmtMoney(reste)} reste à régler. Merci de votre compréhension.`)}
                                  style={{ display: "flex", alignItems: "center", padding: "4px 10px", background: "#dcfce7", color: "#15803d", border: "1px solid #86efac", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                                  {tr("💬 Relancer")}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {payingInvoiceId === f.id && (
                          <tr style={{ borderBottom: "1px solid #f8fafc" }}>
                            <td colSpan={7} style={{ padding: "0 16px 14px", background: "#fffbeb" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 4 }}>
                                <span style={{ fontSize: 12, color: "#78350f" }}>{tr("Montant déjà payé sur")}{" "}{fmtMoney(f.total)} :</span>
                                <input type="number" min={0} max={+f.total} value={partialAmount} onChange={e => setPartialAmount(e.target.value)}
                                  style={{ width: 120, border: "1px solid #fde68a", borderRadius: 6, padding: "5px 8px", fontSize: 12 }} />
                                <button onClick={async () => {
                                  const d = await put(`/invoices/${f.id}`, { montant_paye: +partialAmount || 0 });
                                  if (d.success) {
                                    const paye = +partialAmount || 0;
                                    const statut = paye <= 0 ? "impaye" : paye >= +f.total ? "paye" : "partiel";
                                    setInvoices(inv => inv.map(x => x.id === f.id ? { ...x, montant_paye: paye, statut } : x));
                                    setPayingInvoiceId(null);
                                    showToast(trHors("Paiement enregistré"));
                                  } else showToast(trHors(d.message || "Erreur"), false);
                                }} style={{ padding: "5px 12px", background: TEAL, color: "white", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>{tr("Enregistrer")}</button>
                                <button onClick={() => setPayingInvoiceId(null)} style={{ padding: "5px 12px", background: "white", color: "#64748b", border: "1px solid #e2e8f0", borderRadius: 6, cursor: "pointer", fontSize: 12 }}>{tr("Annuler")}</button>
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── PHARMACIE ── */}
          {section === "pharmacie" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

              {/* Stats pharmacie */}
              <div className="clinic-chiffres" style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 12 }}>
                {[
                  { label: "Ordonnances en attente", val: pharmacyStats?.pending ?? "—",       color: "#d97706", bg: "#fffbeb", urgent: (pharmacyStats?.pending||0) > 0 },
                  { label: "Dispensées aujourd'hui", val: pharmacyStats?.dispensedToday ?? "—", color: TEAL,      bg: "#f0fdfa" },
                  { label: "Médicaments en stock",   val: pharmacyStats?.totalStock ?? "—",     color: "#7c3aed", bg: "#f5f3ff" },
                  { label: "Ruptures de stock",       val: pharmacyStats?.rupture ?? "—",        color: "#ef4444", bg: "#fef2f2", urgent: (pharmacyStats?.rupture||0) > 0 },
                  { label: "Expirent bientôt (30j)",  val: pharmacyStats?.expiringSoon ?? "—",   color: "#d97706", bg: "#fffbeb", urgent: (pharmacyStats?.expiringSoon||0) > 0 },
                ].map((s, i) => (
                  <div key={i} style={{ background: "white", borderRadius: 12, border: `1px solid ${s.urgent ? s.color+"55" : "#e2e8f0"}`, padding: "14px 16px", borderLeft: `3px solid ${s.color}`, boxShadow: s.urgent ? `0 0 0 2px ${s.color}22` : "0 1px 3px rgba(0,0,0,0.06)" }}>
                    <div style={{ fontSize: 10, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{tr(s.label)}</div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.val}</div>
                  </div>
                ))}
              </div>

              {/* Sous-onglets */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, background: "white", borderRadius: 10, padding: 5, border: "1px solid #e2e8f0" }}>
                {([
                  { id: "pending", label: "Ordonnances en attente", badge: pharmacyStats?.pending },
                  { id: "stock",   label: "Stock médicaments",      badge: pharmacyStats?.rupture ? tr("{n} en rupture", { n: pharmacyStats.rupture }) : null },
                  { id: "history", label: "Historique dispensation" },
                ] as { id: "pending"|"stock"|"history"; label: string; badge?: number }[]).map(t => (
                  <button key={t.id} onClick={() => setPharmacyTab(t.id)}
                    style={{ flex: "1 1 auto", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "9px 10px", borderRadius: 7, border: "none", cursor: "pointer", fontSize: 13, fontWeight: pharmacyTab === t.id ? 700 : 500, background: pharmacyTab === t.id ? TEAL : "transparent", color: pharmacyTab === t.id ? "white" : "#64748b", transition: "all 0.15s" }}>
                    {tr(t.label)}
                    {t.badge != null && t.badge !== 0 && (
                      <span style={{ background: pharmacyTab === t.id ? "rgba(255,255,255,0.25)" : "#ef4444", color: pharmacyTab === t.id ? "white" : "white", fontSize: 10, fontWeight: 700, padding: "1px 7px", borderRadius: 10 }}>{t.badge}</span>
                    )}
                  </button>
                ))}
              </div>

              {/* ─ Stock médicaments ─ */}
              {pharmacyTab === "stock" && (
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                        {["Médicament","Forme","Dosage","Stock","Seuil","Prix","Expiration","Actions"].map(h => (
                          <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pharmacyStock.length === 0 ? (
                        <tr><td colSpan={8} style={{ padding: "48px", textAlign: "center", color: "#94a3b8" }}>{tr("Aucun médicament en stock. Ajoutez des médicaments pour commencer.")}</td></tr>
                      ) : pharmacyStock.map(m => {
                        const rupture = m.quantite <= m.quantite_min;
                        const expBientot = m.date_expiration && !rupture && new Date(m.date_expiration) > new Date() && new Date(m.date_expiration) <= new Date(Date.now() + 30*24*60*60*1000);
                        const alertRow = rupture || expBientot;
                        return (
                          <tr key={m.id} style={{ borderBottom: "1px solid #f8fafc", background: rupture ? "#fff7f7" : expBientot ? "#fffbeb" : "transparent" }}
                            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = rupture ? "#fef2f2" : expBientot ? "#fef3c7" : "#fafafa"}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = alertRow ? (rupture ? "#fff7f7" : "#fffbeb") : "transparent"}>
                            <td style={{ padding: "11px 14px", fontWeight: 700, color: "#0f172a" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span style={{ fontSize: 18 }}>💊</span>
                                {m.nom}
                                {rupture && <span style={{ padding: "1px 7px", background: "#fef2f2", color: "#ef4444", borderRadius: 10, fontSize: 10, fontWeight: 700 }}>{tr("RUPTURE")}</span>}
                                {expBientot && <span style={{ padding: "1px 7px", background: "#fffbeb", color: "#d97706", borderRadius: 10, fontSize: 10, fontWeight: 700 }}>{tr("EXPIRE BIENTÔT")}</span>}
                              </div>
                            </td>
                            <td style={{ padding: "11px 14px", color: "#64748b" }}>{m.forme || "—"}</td>
                            <td style={{ padding: "11px 14px", color: "#64748b" }}>{m.dosage || "—"}</td>
                            <td style={{ padding: "11px 14px", fontWeight: 700, color: rupture ? "#ef4444" : "#0f172a", fontSize: 15 }}>{m.quantite}</td>
                            <td style={{ padding: "11px 14px", color: "#94a3b8" }}>{m.quantite_min}</td>
                            <td style={{ padding: "11px 14px", color: TEAL_DARK, fontWeight: 600 }}>{fmtMoney(m.prix_unitaire)}</td>
                            <td style={{ padding: "11px 14px", color: m.date_expiration && new Date(m.date_expiration) < new Date() ? "#ef4444" : "#64748b" }}>{fmtDate(m.date_expiration)}</td>
                            <td style={{ padding: "11px 14px" }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                <button onClick={() => { setForm({ ...m }); setModal("edit-stock"); }} style={{ padding: "4px 10px", background: "#eff6ff", color: "#0369a1", border: "1px solid #bfdbfe", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Modifier")}</button>
                                <button onClick={async () => { if (confirm(trHors("Supprimer {nom} du stock ?", { nom: m.nom }))) { const d = await del(`/pharmacy/stock/${m.id}`); if (d.success) { reloadPharmacy(); showToast(trHors("Médicament supprimé")); } else showToast(trHors(d.message || "Erreur"), false); }}} style={{ padding: "4px 10px", background: "#fef2f2", color: "#ef4444", border: "1px solid #fecaca", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>{tr("Supprimer")}</button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* ─ Ordonnances en attente de dispensation ─ */}
              {pharmacyTab === "pending" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {pharmacyPending.length === 0 ? (
                    <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "60px 20px", textAlign: "center" }}>
                      <div style={{ fontSize: 36, marginBottom: 12 }}>✅</div>
                      <div style={{ fontSize: 15, fontWeight: 600, color: "#0f172a", marginBottom: 4 }}>{tr("Aucune ordonnance en attente")}</div>
                      <div style={{ fontSize: 13, color: "#94a3b8" }}>{tr("Toutes les ordonnances ont été dispensées.")}</div>
                    </div>
                  ) : pharmacyPending.map(p => {
                    const meds: Ordonnance["medicaments"] = Array.isArray(p.medicaments) ? p.medicaments : [];
                    return (
                      <div key={p.id} style={{ background: "white", borderRadius: 12, border: "1px solid #fde68a", padding: "18px 22px", boxShadow: "0 1px 4px rgba(0,0,0,0.06)", borderLeft: "4px solid #f59e0b" }}>
                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                              <span style={{ fontWeight: 700, fontSize: 15, color: "#0f172a" }}>{p.p_prenom} {p.p_nom}</span>
                              <span style={{ fontFamily: "monospace", fontSize: 11, color: "#94a3b8", background: "#f8fafc", padding: "1px 7px", borderRadius: 6 }}>{p.p_matricule}</span>
                            </div>
                            <div style={{ fontSize: 12, color: "#64748b" }}>
                              {tr("Ordonnance")}{" "}<strong style={{ fontFamily: "monospace" }}>N° {p.numero_ordo}</strong> · Dr. {p.s_prenom || ""} {p.s_nom || "?"} · {fmtDate(p.created_at)}
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                            <span style={{ padding: "3px 12px", background: "#fffbeb", color: "#d97706", borderRadius: 20, fontSize: 11, fontWeight: 700 }}>{tr("En attente")}</span>
                            <button
                              onClick={async () => {
                                if (dispensingId === p.id) return;
                                setDispensingId(p.id);
                                setDispensingMed(p);
                                // Proposition : l'article du stock dont le nom figure dans la ligne prescrite
                                setDispenseLignes(meds.map((m) => {
                                  const texte = nomMedicament(m).toLowerCase();
                                  const article = pharmacyStock.find(st => st.nom && texte.includes(String(st.nom).toLowerCase()));
                                  return { stock_id: article ? String(article.id) : "", quantite: article ? "1" : "" };
                                }));
                              }}
                              style={{ padding: "7px 16px", background: TEAL, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                              {tr("Dispenser →")}
                            </button>
                          </div>
                        </div>
                        {p.diagnostic && <div style={{ background: "#fffbeb", borderRadius: 8, padding: "8px 12px", marginBottom: 10, fontSize: 12, color: "#78350f", borderLeft: "3px solid #fbbf24" }}><strong>{tr("Diagnostic :")}</strong> {p.diagnostic}</div>}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {meds.length === 0
                            ? <span style={{ color: "#94a3b8", fontSize: 12 }}>{tr("Aucun médicament listé")}</span>
                            : meds.map((m, i) => (
                              <span key={i} style={{ padding: "4px 12px", background: "#f0fdfa", color: TEAL_DARK, borderRadius: 20, fontSize: 12, fontWeight: 600, border: `1px solid #99f6e4` }}>💊 {nomMedicament(m)}</span>
                            ))
                          }
                        </div>
                      </div>
                    );
                  })}

                  {/* Modal dispensation rapide */}
                  {dispensingId && dispensingMed && (
                    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000, padding: 16, backdropFilter: "blur(2px)" }}>
                      <div style={{ background: "white", borderRadius: 16, width: "100%", maxWidth: 520, overflow: "hidden", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
                        <div style={{ height: 3, background: `linear-gradient(90deg,${TEAL},${TEAL_LIGHT})` }} />
                        <div style={{ padding: "20px 24px", borderBottom: "1px solid #f1f5f9" }}>
                          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>{tr("Dispenser l'ordonnance")}{" "}{dispensingMed.numero_ordo}</h3>
                          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>{tr("Patient :")}{" "}{dispensingMed.p_prenom} {dispensingMed.p_nom}</p>
                        </div>
                        <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 14 }}>
                          <div style={{ background: "#f0fdfa", borderRadius: 10, padding: "12px 14px" }}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: "#156315", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.05em" }}>{tr("Médicaments à dispenser")}</div>
                            {(Array.isArray(dispensingMed.medicaments) ? dispensingMed.medicaments : []).map((m, i) => (
                              <div key={i} style={{ padding: "8px 0", borderBottom: i < dispensingMed.medicaments.length-1 ? "1px solid #ccfbf1" : "none" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                                  <span style={{ color: TEAL }}>💊</span>
                                  <span style={{ flex: 1, fontWeight: 600, color: "#0f172a", fontSize: 13 }}>{nomMedicament(m)}</span>
                                </div>
                                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                  <select className={inp} style={{ ...inpStyle, flex: "1 1 180px", minWidth: 0 }}
                                    value={dispenseLignes[i]?.stock_id || ""}
                                    onChange={e => { const v = e.target.value; setDispenseLignes(ls => { const n = [...ls]; n[i] = { stock_id: v, quantite: v ? (n[i]?.quantite || "1") : "" }; return n; }); }}>
                                    <option value="">{tr("— Pas de sortie de stock —")}</option>
                                    {pharmacyStock.map(st => (
                                      <option key={st.id} value={String(st.id)}>{st.nom}{st.dosage ? ` ${st.dosage}` : ""}{st.forme ? ` (${st.forme})` : ""}{" "}{tr("— stock :")}{" "}{st.quantite ?? 0}</option>
                                    ))}
                                  </select>
                                  <input type="number" min={1} step={1} className={inp} style={{ ...inpStyle, width: 90 }} placeholder={tr("Qté")}
                                    disabled={!dispenseLignes[i]?.stock_id}
                                    value={dispenseLignes[i]?.quantite || ""}
                                    onChange={e => { const v = e.target.value; setDispenseLignes(ls => { const n = [...ls]; n[i] = { stock_id: n[i]?.stock_id || "", quantite: v }; return n; }); }} />
                                </div>
                              </div>
                            ))}
                            {(!dispensingMed.medicaments || dispensingMed.medicaments.length === 0) && <p style={{ color: "#94a3b8", fontSize: 13, margin: 0 }}>{tr("Aucun médicament listé dans l'ordonnance")}</p>}
                          </div>
                          <div>
                            <label style={{ ...labelStyle, marginBottom: 6, display: "block" }}>{tr("Notes (optionnel)")}</label>
                            <textarea className={inp} style={{ ...inpStyle, height: 70, resize: "none" as const, marginTop: 4 }} placeholder={tr("Notes de dispensation...")} id="dispense-notes" />
                          </div>
                          <div style={{ background: "#fffbeb", borderRadius: 8, padding: "10px 14px", fontSize: 12, color: "#92400e", borderLeft: "3px solid #f59e0b" }}>
                            {tr("⚠️ Pour chaque médicament, choisissez l'article du stock et la quantité remise : le stock est diminué d'autant. Laissez « Pas de sortie de stock » si le médicament n'est pas pris dans la pharmacie.")}
                          </div>
                        </div>
                        <div style={{ padding: "14px 24px", borderTop: "1px solid #f1f5f9", display: "flex", gap: 10 }}>
                          <button onClick={() => { setDispensingId(null); setDispensingMed(null); setDispenseLignes([]); }} style={{ flex: 1, padding: "9px 16px", border: "1.5px solid #e2e8f0", borderRadius: 8, background: "white", color: "#475569", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{tr("Annuler")}</button>
                          <button onClick={async () => {
                            const notes = (document.getElementById("dispense-notes") as HTMLTextAreaElement)?.value || "";
                            // Sorties de stock au format attendu par le serveur : [{ stock_id, quantite_deduite }]
                            const parArticle = new Map<number, number>();
                            for (const l of dispenseLignes) {
                              if (!l?.stock_id) continue;
                              const q = Math.floor(Number(l.quantite));
                              if (!Number.isFinite(q) || q <= 0) { showToast(trHors("Indiquez une quantité (au moins 1) pour chaque article de stock choisi."), false); return; }
                              parArticle.set(Number(l.stock_id), (parArticle.get(Number(l.stock_id)) || 0) + q);
                            }
                            for (const [id, q] of parArticle) {
                              const article = pharmacyStock.find(st => st.id === id);
                              if (article && q > (+article.quantite || 0)) { showToast(tr("Stock insuffisant pour {nom} : {n} disponible(s), {q} demandé(s).", { nom: article.nom, n: article.quantite ?? 0, q }), false); return; }
                            }
                            const stock_movements = [...parArticle].map(([stock_id, quantite_deduite]) => ({ stock_id, quantite_deduite }));
                            setSaving(true);
                            try {
                              const d = await post(`/pharmacy/dispense/${dispensingId}`, { notes, stock_movements });
                              if (d.success) {
                                setPharmacyPending(prev => prev.filter(x => x.id !== dispensingId));
                                setDispensingId(null); setDispensingMed(null); setDispenseLignes([]);
                                showToast(trHors("Ordonnance dispensée avec succès !"));
                                reloadPharmacy();
                              } else showToast(trHors(d.message || "Erreur"), false);
                            } catch { showToast(trHors("Erreur de connexion"), false); }
                            finally { setSaving(false); }
                          }} disabled={saving} style={{ flex: 2, padding: "9px 16px", background: saving ? "#94a3b8" : TEAL, color: "white", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer" }}>
                            {saving ? tr("Dispensation...") : tr("✓ Confirmer la dispensation")}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ─ Historique dispensation ─ */}
              {pharmacyTab === "history" && (
                <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                        {["Ordonnance","Patient","Prescripteur","Médicaments dispensés","Date & Heure"].map(h => (
                          <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontSize: 11, fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pharmacyHistory.length === 0 ? (
                        <tr><td colSpan={5} style={{ padding: "48px", textAlign: "center", color: "#94a3b8" }}>{tr("Aucune dispensation enregistrée")}</td></tr>
                      ) : pharmacyHistory.map(h => {
                        const meds: Dispensation["medicaments_dispensed"] = Array.isArray(h.medicaments_dispensed) ? h.medicaments_dispensed : [];
                        return (
                          <tr key={h.id} style={{ borderBottom: "1px solid #f8fafc" }}
                            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = "#fafafa"}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = "transparent"}>
                            <td style={{ padding: "11px 14px", fontFamily: "monospace", fontSize: 11, color: "#94a3b8" }}>{h.numero_ordo || "—"}</td>
                            <td style={{ padding: "11px 14px", fontWeight: 600, color: "#0f172a" }}>{h.p_prenom || ""} {h.p_nom || "Patient"}</td>
                            <td style={{ padding: "11px 14px", color: "#475569" }}>{h.s_nom ? `Dr. ${h.s_prenom||""} ${h.s_nom}` : "—"}</td>
                            <td style={{ padding: "11px 14px" }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                {meds.slice(0, 3).map((m, i) => (
                                  <span key={i} style={{ padding: "2px 8px", background: "#f0fdfa", color: TEAL_DARK, borderRadius: 12, fontSize: 11 }}>💊 {nomMedicament(m)}</span>
                                ))}
                                {meds.length > 3 && <span style={{ color: "#94a3b8", fontSize: 11 }}>+{meds.length-3}</span>}
                              </div>
                            </td>
                            <td style={{ padding: "11px 14px", color: "#64748b", whiteSpace: "nowrap" }}>
                              {new Date(h.dispense_at).toLocaleDateString(localeDate())} {new Date(h.dispense_at).toLocaleTimeString(localeDate(), { hour: "2-digit", minute: "2-digit" })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {pharmacyHistory.length > 0 && <div style={{ padding: "10px 16px", borderTop: "1px solid #f1f5f9", fontSize: 12, color: "#94a3b8" }}>{tr(pharmacyHistory.length > 1 ? "{n} dispensations" : "{n} dispensation", { n: pharmacyHistory.length })}</div>}
                </div>
              )}
            </div>
          )}

          {/* ── PARAMÈTRES ── */}
          {/* ── MON SITE : ce que tout le monde voit ── */}
          {section === "site" && tenantCode && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 720 }}>
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 16 }}>
                <p style={{ margin: "0 0 6px", fontWeight: 800, fontSize: 15, color: "#0f172a" }}>{tr("🌐 Votre site se remplit avec votre gestion")}</p>
                <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>{tr("Vos médecins (rubrique Personnel), vos services médicaux, votre pharmacie et les avis de vos patients y apparaissent tout seuls. Ici, écrivez votre présentation, vos valeurs, et ajoutez vos photos.")}</p>
                <a href={`/clinique/${tenantCode}`} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 10, fontSize: 13, fontWeight: 700, color: TEAL_DARK }}>{tr("👁️ Voir mon site →")}</a>
              </div>
              <CoordonneesSite tenantCode={tenantCode} couleur={TEAL} lienSite={`/clinique/${tenantCode}`} />
              <ValeursSite tenantCode={tenantCode} couleur={TEAL} />
              <PhotosSite tenantCode={tenantCode} apiName="site-mgmt" couleur={TEAL} lienSite={`/clinique/${tenantCode}`} ecole={false} />
            </div>
          )}

          {section === "settings" && (
            <div style={{ maxWidth: 680, display: "flex", flexDirection: "column", gap: 20 }}>
              <TenantCodeCard code={tenantCode} />
              <ParametreLangue />

              {/* Logo */}
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "24px 28px", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{tr("Logo de la clinique")}</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                  <div style={{ width: 80, height: 80, borderRadius: 14, border: `2px solid ${TEAL}44`, background: "#f0fdfa", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                    <TenantLogo tenantCode={tenantCode} logoUrl={settingsForm.logo_url || tenant?.logo_url} fallback="🏥" size={80} radius={14} />
                  </div>
                  <div>
                    <label htmlFor="logo-upload-clin" style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 16px", background: TEAL, color: "white", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                      <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                      {tr("Choisir un logo")}
                    </label>
                    <input id="logo-upload-clin" type="file" accept="image/*" style={{ display: "none" }} onChange={handleLogoUpload} />
                    <p style={{ margin: "6px 0 0", fontSize: 11, color: "#94a3b8" }}>{tr("PNG, JPG ou SVG · appliqué partout dans votre gestion")}</p>
                    {settingsForm.logo_url && settingsForm.logo_url !== tenant?.logo_url && (
                      <p style={{ margin: "4px 0 0", fontSize: 11, color: TEAL, fontWeight: 600 }}>{tr("✓ Nouveau logo sélectionné — enregistrez pour l'appliquer")}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Infos générales */}
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "24px 28px", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{tr("Informations de la clinique")}</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div>
                    <label style={labelStyle}>{tr("Nom de la clinique")}</label>
                    <input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={settingsForm.name || ""} onChange={e => setSettingsForm((f) => ({ ...f, name: e.target.value }))} placeholder={tr("Ex : Clinique Saint-Gabriel")} />
                  </div>
                  <div>
                    <label style={labelStyle}>{tr("Description / Spécialités")}</label>
                    <textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 80, resize: "none" as const }} value={settingsForm.description || ""} onChange={e => setSettingsForm((f) => ({ ...f, description: e.target.value }))} placeholder={tr("Décrivez votre clinique, vos services proposés...")} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div>
                      <label style={labelStyle}>{tr("Téléphone")}</label>
                      <input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={settingsForm.phone || ""} onChange={e => setSettingsForm((f) => ({ ...f, phone: e.target.value }))} placeholder={tr("+224 6xx xxx xxx")} />
                    </div>
                    <div>
                      <label style={labelStyle}>{tr("Email")}</label>
                      <input type="email" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={settingsForm.email || ""} onChange={e => setSettingsForm((f) => ({ ...f, email: e.target.value }))} placeholder={tr("contact@clinique.com")} />
                    </div>
                  </div>
                  <div>
                    <label style={labelStyle}>{tr("Adresse")}</label>
                    <input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={settingsForm.address || ""} onChange={e => setSettingsForm((f) => ({ ...f, address: e.target.value }))} placeholder={tr("Ex : Quartier Ratoma, Conakry")} />
                  </div>
                  <div>
                    <label style={labelStyle}>{tr("Horaires d'ouverture")}</label>
                    <input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={settingsForm.horaires || ""} onChange={e => setSettingsForm((f) => ({ ...f, horaires: e.target.value }))} placeholder={tr("Ex : Lun-Sam 8h-18h, Dim fermé")} />
                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#94a3b8" }}>{tr("Affiché sur votre page vitrine publique.")}</p>
                  </div>
                  <div>
                    <label style={labelStyle}>{tr("Téléphone urgence 24/7 (optionnel)")}</label>
                    <input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={settingsForm.phone_urgence || ""} onChange={e => setSettingsForm((f) => ({ ...f, phone_urgence: e.target.value }))} placeholder={tr("+224 6xx xxx xxx")} />
                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#94a3b8" }}>{tr("Affiche un bouton d'appel direct visible sur votre vitrine.")}</p>
                  </div>
                </div>
              </div>

              {/* Infos système (lecture seule) */}
              <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: "24px 28px", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{tr("Informations système")}</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  {[
                    { label: "Code tenant", val: tenantCode, mono: true },
                    { label: "Type", val: "Clinique" },
                    { label: "Propriétaire (NuméroH)", val: tenant?.owner_numero_h, mono: true },
                    { label: "Statut", val: tenant?.is_active ? "Actif" : "Inactif" },
                  ].map(({ label, val, mono }) => (
                    <div key={label} style={{ background: "#f8fafc", borderRadius: 8, padding: "10px 14px" }}>
                      <div style={{ ...labelStyle, marginBottom: 4 }}>{tr(label)}</div>
                      <div style={{ fontSize: 13, color: "#0f172a", fontFamily: mono ? "monospace" : "inherit", fontWeight: 600 }}>{val || "—"}</div>
                    </div>
                  ))}
                </div>
              </div>

              <button onClick={handleSettingsSave} disabled={settingsSaving} style={{ alignSelf: "flex-start", padding: "10px 28px", background: settingsSaving ? `${TEAL}88` : TEAL, color: "white", border: "none", borderRadius: 9, fontSize: 14, fontWeight: 700, cursor: settingsSaving ? "not-allowed" : "pointer", transition: "background 0.15s" }}>
                {settingsSaving ? tr("Enregistrement...") : tr("Enregistrer les paramètres")}
              </button>
              {!isAdminViewing && <ParametresEspacePro />}
            </div>
          )}

        </div>
      </main>

      {/* ── MODALS ── */}
      {modal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16, backdropFilter: "blur(2px)" }} onClick={e => { if (e.target === e.currentTarget) setModal(null); }}>
          <div style={{ background: "white", borderRadius: 16, width: "100%", maxWidth: modal === "add-invoice" ? 640 : 500, maxHeight: "90vh", overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
            <div style={{ height: 3, background: `linear-gradient(90deg,${TEAL},${TEAL_LIGHT})`, flexShrink: 0 }} />
            <div style={{ padding: "20px 24px", borderBottom: "1px solid #f1f5f9", flexShrink: 0 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
                {modal === "add-patient"      && (form.id ? "Fiche du patient" : "Enregistrer un patient")}
                {modal === "add-staff"        && "Ajouter un membre du personnel"}
                {modal === "add-appointment"  && "Créer un rendez-vous"}
                {modal === "add-prescription" && "Rédiger une ordonnance"}
                {modal === "add-record"       && "Nouvelle consultation"}
                {modal === "add-exam"         && "Prescrire un examen"}
                {modal === "add-vaccination"  && "Enregistrer une vaccination"}
                {modal === "add-bed"          && "Ajouter une chambre/lit"}
                {modal === "add-admission"    && "Nouvelle admission"}
                {modal === "add-payment"      && "Encaisser un paiement"}
                {modal === "add-invoice"      && "Créer une facture"}
                {modal === "add-stock"        && "Ajouter un médicament au stock"}
                {modal === "edit-stock"       && "Modifier le stock"}
              </h3>
            </div>
            <div style={{ padding: "20px 24px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 14 }}>

              {modal === "add-patient" && <>
                {/* Photo du patient : facultative, elle apparaît sur sa carte */}
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", flexShrink: 0, background: "#f1f5f9", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: 26 }}>
                    {form.photo_url ? <img src={getPhotoUrl(form.photo_url) || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "📷"}
                  </div>
                  <div>
                    <label style={labelStyle}>{tr("Photo (facultative)")}</label>
                    <label style={{ display: "inline-flex", marginTop: 6, padding: "7px 14px", border: `1px solid ${TEAL}`, color: TEAL_DARK, borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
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
                        } catch { showToast(trHors("Cette photo n'a pas pu être lue. Essayez une autre image."), false); }
                      }} />
                    </label>
                  </div>
                </div>
                {/* Lien Moftal */}
                <div style={{ background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 10, padding: "12px 14px" }}>
                  <label style={{ ...labelStyle, color: TEAL_DARK }}>{tr("Numéro Moftal (optionnel)")}</label>
                  <input className={inp} style={{ ...inpStyle, marginTop: 6, fontFamily: "monospace" }} placeholder={tr("Ex: H-12345 — permet l'accès à l'espace patient en ligne")} value={form.numero_h || ""} onChange={e => setForm((f) => ({ ...f, numero_h: e.target.value }))} />
                  <p style={{ margin: "6px 0 0", fontSize: 11, color: "#156315" }}>{tr("Si le patient a un compte Moftal, entrez son numéro H pour lui donner accès à son espace patient numérique.")}</p>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Nom *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.nom || ""} onChange={e => setForm((f) => ({ ...f, nom: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Prénom *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.prenom || ""} onChange={e => setForm((f) => ({ ...f, prenom: e.target.value }))} /></div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Date de naissance")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_naissance || ""} onChange={e => setForm((f) => ({ ...f, date_naissance: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Sexe")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.sexe || ""} onChange={e => setForm((f) => ({ ...f, sexe: e.target.value }))}><option value="">—</option><option value="M">{tr("Masculin")}</option><option value="F">{tr("Féminin")}</option></select></div>
                </div>
                <div><label style={labelStyle}>{tr("Téléphone")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.telephone || ""} onChange={e => setForm((f) => ({ ...f, telephone: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Adresse")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.adresse || ""} onChange={e => setForm((f) => ({ ...f, adresse: e.target.value }))} /></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Groupe sanguin")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.groupe_sanguin || ""} onChange={e => setForm((f) => ({ ...f, groupe_sanguin: e.target.value }))}><option value="">—</option>{BLOOD_GROUPS.map(g => <option key={g}>{g}</option>)}</select></div>
                  <div><label style={labelStyle}>{tr("Allergies")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Pénicilline...")} value={form.allergies || ""} onChange={e => setForm((f) => ({ ...f, allergies: e.target.value }))} /></div>
                </div>
              </>}

              {modal === "add-staff" && <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Nom *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.nom || ""} onChange={e => setForm((f) => ({ ...f, nom: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Prénom *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.prenom || ""} onChange={e => setForm((f) => ({ ...f, prenom: e.target.value }))} /></div>
                </div>
                <div><label style={labelStyle}>{tr("Rôle *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.role || ""} onChange={e => setForm((f) => ({ ...f, role: e.target.value }))}><option value="">{tr("Choisir un rôle...")}</option>{ROLES_CLINIC.map(r => <option key={r}>{r}</option>)}</select></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Service")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.service || ""} onChange={e => setForm((f) => ({ ...f, service: e.target.value }))}><option value="">—</option>{SERVICES.map(s => <option key={s}>{s}</option>)}</select></div>
                  <div><label style={labelStyle}>{tr("Spécialité")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Cardiologie...")} value={form.specialite || ""} onChange={e => setForm((f) => ({ ...f, specialite: e.target.value }))} /></div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Téléphone")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.telephone || ""} onChange={e => setForm((f) => ({ ...f, telephone: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Email")}</label><input type="email" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.email || ""} onChange={e => setForm((f) => ({ ...f, email: e.target.value }))} /></div>
                </div>
                <div style={{ background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 10, padding: "12px 14px" }}>
                  <p style={{ margin: "0 0 8px", fontSize: 12, color: "#156315", fontWeight: 600 }}>{tr("📲 Le téléphone suffit : après l'enregistrement, vous lui envoyez le lien de l'application. Même sans compte Moftal, la personne se connecte avec son numéro, choisit son mot de passe, et ne voit que les rubriques de son rôle.")}</p>
                  <label style={{ ...labelStyle, color: TEAL_DARK }}>{tr("Numéro Moftal (facultatif)")}</label>
                  <input className={inp} style={{ ...inpStyle, marginTop: 6, fontFamily: "monospace" }} placeholder="Ex: H-12345" value={form.numero_h || ""} onChange={e => setForm((f) => ({ ...f, numero_h: e.target.value }))} />
                  <p style={{ margin: "6px 0 0", fontSize: 11, color: "#156315" }}>{tr("Si renseigné, cette personne pourra se connecter avec son propre compte Moftal et n'aura accès qu'aux sections liées à son rôle (")}{form.role || "à choisir"}).</p>
                </div>
              </>}

              {modal === "add-appointment" && <>
                <div><label style={labelStyle}>{tr("Patient *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">{tr("Choisir un patient...")}</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Médecin")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom} · {s.role}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Service")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.service || ""} onChange={e => setForm((f) => ({ ...f, service: e.target.value }))}><option value="">—</option>{SERVICES.map(s => <option key={s}>{s}</option>)}</select></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Date *")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_rdv || ""} onChange={e => setForm((f) => ({ ...f, date_rdv: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Heure")}</label><input type="time" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.heure || ""} onChange={e => setForm((f) => ({ ...f, heure: e.target.value }))} /></div>
                </div>
                <div><label style={labelStyle}>{tr("Motif")}</label><textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 80, resize: "none" as const }} value={form.motif || ""} onChange={e => setForm((f) => ({ ...f, motif: e.target.value }))} /></div>
              </>}

              {modal === "add-prescription" && <>
                <div><label style={labelStyle}>{tr("Patient *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">{tr("Choisir...")}</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Médecin prescripteur")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Diagnostic")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.diagnostic || ""} onChange={e => setForm((f) => ({ ...f, diagnostic: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Médicaments (1 par ligne)")}</label><textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 100, resize: "none" as const }} placeholder={tr("Paracétamol 500mg — 3x/jour\nAmoxicilline 1g — 2x/jour")} value={form.medicaments_text || ""} onChange={e => setForm((f) => ({ ...f, medicaments_text: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Notes")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.notes || ""} onChange={e => setForm((f) => ({ ...f, notes: e.target.value }))} /></div>
              </>}

              {modal === "add-record" && <>
                <div><label style={labelStyle}>{tr("Patient *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">{tr("Choisir...")}</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Médecin")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Type de consultation")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.type_consultation || ""} onChange={e => setForm((f) => ({ ...f, type_consultation: e.target.value }))}><option value="">—</option>{SERVICES.map(s => <option key={s}>{s}</option>)}</select></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <div><label style={labelStyle}>{tr("Poids (kg)")}</label><input type="number" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.poids || ""} onChange={e => setForm((f) => ({ ...f, poids: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Tension")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder="120/80" value={form.tension || ""} onChange={e => setForm((f) => ({ ...f, tension: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Temp. (°C)")}</label><input type="number" step="0.1" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.temperature || ""} onChange={e => setForm((f) => ({ ...f, temperature: e.target.value }))} /></div>
                </div>
                <div><label style={labelStyle}>{tr("Diagnostic")}</label><textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 80, resize: "none" as const }} value={form.diagnostic || ""} onChange={e => setForm((f) => ({ ...f, diagnostic: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Traitement")}</label><textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 80, resize: "none" as const }} value={form.traitement || ""} onChange={e => setForm((f) => ({ ...f, traitement: e.target.value }))} /></div>
              </>}

              {modal === "add-exam" && <>
                <div><label style={labelStyle}>{tr("Patient *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">{tr("Choisir...")}</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Médecin prescripteur")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Catégorie *")}</label>
                  <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                    {(["laboratoire","imagerie"] as const).map(c => (
                      <button key={c} type="button" onClick={() => setForm((f) => ({ ...f, categorie: c }))}
                        style={{ flex: 1, padding: "8px", borderRadius: 8, border: `1.5px solid ${(form.categorie || "laboratoire") === c ? TEAL : "#e2e8f0"}`, background: (form.categorie || "laboratoire") === c ? "#f0fdfa" : "white", color: (form.categorie || "laboratoire") === c ? TEAL_DARK : "#64748b", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                        {c === "laboratoire" ? tr("🧪 Laboratoire") : tr("📷 Imagerie")}
                      </button>
                    ))}
                  </div>
                </div>
                <div><label style={labelStyle}>{tr("Type d'examen *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={form.categorie === "imagerie" ? tr("Ex: Radio thorax, Échographie abdominale...") : tr("Ex: NFS, Glycémie, Groupage sanguin...")} value={form.type_examen || ""} onChange={e => setForm((f) => ({ ...f, type_examen: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Date de prescription")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_prescription || new Date().toISOString().slice(0,10)} onChange={e => setForm((f) => ({ ...f, date_prescription: e.target.value }))} /></div>
              </>}

              {modal === "add-vaccination" && <>
                <div><label style={labelStyle}>{tr("Patient *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">{tr("Choisir...")}</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Administré par")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom}</option>)}</select></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Vaccin *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Ex: BCG, Rougeole, Fièvre jaune...")} value={form.vaccin || ""} onChange={e => setForm((f) => ({ ...f, vaccin: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Dose")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Ex: 1ère dose, Rappel...")} value={form.dose || ""} onChange={e => setForm((f) => ({ ...f, dose: e.target.value }))} /></div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Date d'administration")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_administration || new Date().toISOString().slice(0,10)} onChange={e => setForm((f) => ({ ...f, date_administration: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Prochain rappel")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.prochain_rappel || ""} onChange={e => setForm((f) => ({ ...f, prochain_rappel: e.target.value }))} /></div>
                </div>
                <div><label style={labelStyle}>{tr("Notes")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.notes || ""} onChange={e => setForm((f) => ({ ...f, notes: e.target.value }))} /></div>
              </>}

              {modal === "add-bed" && <>
                <div><label style={labelStyle}>{tr("Numéro de chambre/lit *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Ex: Chambre 12, Lit A3...")} value={form.numero || ""} onChange={e => setForm((f) => ({ ...f, numero: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Type")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.type_chambre || "commune"} onChange={e => setForm((f) => ({ ...f, type_chambre: e.target.value }))}>{["commune","privée","VIP","soins intensifs","maternité","pédiatrie"].map(t => <option key={t}>{t}</option>)}</select></div>
              </>}

              {modal === "add-admission" && <>
                <div><label style={labelStyle}>{tr("Patient *")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">{tr("Choisir...")}</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Médecin responsable")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Chambre/Lit")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.bed_id || ""} onChange={e => setForm((f) => ({ ...f, bed_id: e.target.value }))}><option value="">—</option>{beds.filter(b => b.statut === "libre").map(b => <option key={b.id} value={b.id}>{b.numero} ({b.type_chambre})</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Motif d'admission")}</label><textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 80, resize: "none" as const }} value={form.motif_admission || ""} onChange={e => setForm((f) => ({ ...f, motif_admission: e.target.value }))} /></div>
              </>}

              {modal === "add-payment" && <>
                <div><label style={labelStyle}>{tr("Patient")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">—</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                <div><label style={labelStyle}>{tr("Montant (GNF) *")}</label><input type="number" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.montant || ""} onChange={e => setForm((f) => ({ ...f, montant: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Motif")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Consultation, Médicaments...")} value={form.motif || ""} onChange={e => setForm((f) => ({ ...f, motif: e.target.value }))} /></div>
                <div><label style={labelStyle}>{tr("Mode de paiement")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.mode_paiement || "especes"} onChange={e => setForm((f) => ({ ...f, mode_paiement: e.target.value }))}>{PAYMENT_MODES.map(m => <option key={m} value={m}>{PAYMENT_LABELS[m]}</option>)}</select></div>
              </>}

              {(modal === "add-stock" || modal === "edit-stock") && <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div style={{ gridColumn: "1/-1" }}><label style={labelStyle}>{tr("Nom du médicament *")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.nom || ""} onChange={e => setForm((f)=>({...f,nom:e.target.value}))} placeholder={tr("Ex: Paracétamol, Amoxicilline...")} /></div>
                  <div><label style={labelStyle}>{tr("Forme")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.forme || "comprimé"} onChange={e => setForm((f)=>({...f,forme:e.target.value}))}>
                    {["comprimé","sirop","injection","crème","pommade","gélule","suppositoire","gouttes","spray","patch","autre"].map(f => <option key={f} value={f}>{tr(f)}</option>)}
                  </select></div>
                  <div><label style={labelStyle}>{tr("Dosage")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.dosage || ""} onChange={e => setForm((f)=>({...f,dosage:e.target.value}))} placeholder="Ex: 500mg, 1g..." /></div>
                  <div><label style={labelStyle}>{tr("Quantité en stock")}</label><input type="number" min={0} className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.quantite ?? 0} onChange={e => setForm((f)=>({...f,quantite:+e.target.value}))} /></div>
                  <div><label style={labelStyle}>{tr("Seuil d'alerte (rupture)")}</label><input type="number" min={0} className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.quantite_min ?? 5} onChange={e => setForm((f)=>({...f,quantite_min:+e.target.value}))} /></div>
                  <div><label style={labelStyle}>{tr("Prix unitaire (GNF)")}</label><input type="number" min={0} className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.prix_unitaire ?? 0} onChange={e => setForm((f)=>({...f,prix_unitaire:+e.target.value}))} /></div>
                  <div><label style={labelStyle}>{tr("Date d'expiration")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_expiration?.slice(0,10) || ""} onChange={e => setForm((f)=>({...f,date_expiration:e.target.value}))} /></div>
                </div>
              </>}

              {modal === "add-invoice" && <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Patient")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.patient_id || ""} onChange={e => setForm((f) => ({ ...f, patient_id: e.target.value }))}><option value="">—</option>{patients.map(p => <option key={p.id} value={p.id}>{p.prenom} {p.nom}</option>)}</select></div>
                  <div><label style={labelStyle}>{tr("Médecin")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.staff_id || ""} onChange={e => setForm((f) => ({ ...f, staff_id: e.target.value }))}><option value="">—</option>{staff.map(s => <option key={s.id} value={s.id}>{s.prenom} {s.nom} · {s.role}</option>)}</select></div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={labelStyle}>{tr("Date facture")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_facture || new Date().toISOString().split("T")[0]} onChange={e => setForm((f) => ({ ...f, date_facture: e.target.value }))} /></div>
                  <div><label style={labelStyle}>{tr("Statut")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.statut || "impaye"} onChange={e => setForm((f) => ({ ...f, statut: e.target.value }))}><option value="impaye">{tr("En attente")}</option><option value="paye">{tr("Payée")}</option></select></div>
                </div>

                <div>
                  <label style={labelStyle}>{tr("Lignes de facturation")}</label>
                  <div style={{ marginTop: 8 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,3fr) minmax(52px,1fr) minmax(0,2fr) 28px", gap: 6, marginBottom: 4 }}>
                      <span style={{ ...labelStyle, fontSize: 10 }}>{tr("Description")}</span>
                      <span style={{ ...labelStyle, fontSize: 10 }}>{tr("Qté")}</span>
                      <span style={{ ...labelStyle, fontSize: 10 }}>{tr("Prix (GNF)")}</span>
                      <span />
                    </div>
                    {(form.lignes || []).map((l, i) => (
                      <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0,3fr) minmax(52px,1fr) minmax(0,2fr) 28px", gap: 6, marginBottom: 7 }}>
                        <input value={l.description} onChange={e => updateLine(i, "description", e.target.value)} placeholder={tr("Ex: Consultation générale")} style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 10px", fontSize: 12, color: "#0f172a", outline: "none" }} />
                        <input type="number" min={1} value={l.quantite} onChange={e => updateLine(i, "quantite", +e.target.value || 1)} style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 8px", fontSize: 12, color: "#0f172a", outline: "none", textAlign: "center" }} />
                        <input type="number" min={0} value={l.prix_unitaire} onChange={e => updateLine(i, "prix_unitaire", +e.target.value || 0)} style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 10px", fontSize: 12, color: "#0f172a", outline: "none" }} />
                        <button onClick={() => removeLine(i)} style={{ width: 28, height: 32, display: "flex", alignItems: "center", justifyContent: "center", border: "none", background: "#fef2f2", color: "#ef4444", borderRadius: 6, cursor: "pointer", fontSize: 14, fontWeight: 700, flexShrink: 0 }}>×</button>
                      </div>
                    ))}
                    <button onClick={addLine} style={{ padding: "6px 14px", border: "1.5px dashed #cbd5e1", borderRadius: 6, background: "transparent", color: TEAL, cursor: "pointer", fontSize: 12, fontWeight: 600, marginTop: 4 }}>{tr("+ Ajouter une ligne")}</button>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, flex: 1 }}>
                    <div><label style={labelStyle}>{tr("Remise (GNF)")}</label><input type="number" min={0} className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.remise || 0} onChange={e => setForm((f) => ({ ...f, remise: +e.target.value || 0 }))} /></div>
                    <div><label style={labelStyle}>{tr("Mode paiement")}</label><select className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.mode_paiement || "especes"} onChange={e => setForm((f) => ({ ...f, mode_paiement: e.target.value }))}>{PAYMENT_MODES.map(m => <option key={m} value={m}>{PAYMENT_LABELS[m]}</option>)}</select></div>
                  </div>
                  <div style={{ background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 10, padding: "10px 16px", textAlign: "center", flexShrink: 0 }}>
                    <div style={{ fontSize: 10, color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>{tr("TOTAL")}</div>
                    <div style={{ fontSize: 20, fontWeight: 700, color: TEAL_DARK, marginTop: 2 }}>{fmtMoney(calcTotal(form.lignes || [], +form.remise || 0))}</div>
                  </div>
                </div>
                <div><label style={labelStyle}>{tr("Notes")}</label><input className={inp} style={{ ...inpStyle, marginTop: 4 }} placeholder={tr("Informations complémentaires...")} value={form.notes || ""} onChange={e => setForm((f) => ({ ...f, notes: e.target.value }))} /></div>
              </>}

            </div>

            <div style={{ padding: "16px 24px", borderTop: "1px solid #f1f5f9", display: "flex", gap: 10, flexShrink: 0 }}>
              <button onClick={() => setModal(null)} style={{ flex: 1, padding: "9px 16px", border: "1.5px solid #e2e8f0", borderRadius: 8, background: "white", color: "#475569", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{tr("Annuler")}</button>
              <button onClick={submit} disabled={saving} style={{ flex: 2, padding: "9px 16px", background: saving ? `${TEAL}88` : TEAL, color: "white", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: saving ? "not-allowed" : "pointer", transition: "background 0.15s" }}>
                {saving ? tr("Enregistrement...") : tr("Enregistrer")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL : historique / courbe du patient ── */}
      {lienPour && tenant && tenantCode && (() => {
        const lien = lienAppGestion("clinic", tenantCode);
        const tel = lienPour.telephone ? ` ${lienPour.telephone}` : "";
        const message = `Bonjour ${lienPour.prenom || ""} ! ${tenant.name} vous a ajouté(e) comme ${lienPour.role} dans son application. Ouvrez ce lien, connectez-vous avec votre numéro${tel} (la première fois, vous choisissez votre mot de passe), puis installez l'application : ${lien}`;
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", zIndex: 65, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
            onClick={e => { if (e.target === e.currentTarget) setLienPour(null); }}>
            <div style={{ background: "white", borderRadius: 16, padding: 22, width: "100%", maxWidth: 440, boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
              <h3 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 800 }}>{tr("📲 Envoyer le lien de l'application")}</h3>
              <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>{lienPour.prenom || "La personne"}{" "}{tr("ouvre ce lien, se connecte avec son numéro et choisit son mot de passe : elle arrive dans l'application de la clinique, avec seulement les rubriques de son rôle. Même sans compte Moftal.")}</p>
              <EnvoiLien lien={lien} tenantCode={tenantCode} message={message} telephone={lienPour.telephone} email={lienPour.email} sujet={`Application de ${tenant.name}`} />
              <button onClick={() => setLienPour(null)} style={{ marginTop: 12, width: "100%", padding: "10px", borderRadius: 10, border: "1px solid #e2e8f0", background: "white", fontWeight: 700, cursor: "pointer" }}>{tr("Fermer")}</button>
            </div>
          </div>
        );
      })()}

      {/* ── CARTE PATIENT : imprimer ou envoyer au patient ── */}
      {cartePatient && tenant && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={e => { if (e.target === e.currentTarget) setCartePatient(null); }}>
          <div style={{ background: "white", borderRadius: 16, padding: 22, width: "100%", maxWidth: 420, boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#0f172a" }}>{tr("🪪 Carte patient")}</h3>
              <button onClick={() => setCartePatient(null)} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#94a3b8" }}>✕</button>
            </div>
            <div ref={impressionCarte.ref} style={{ display: "flex", justifyContent: "center" }}>
              <CartePatient patient={cartePatient} clinique={{ name: tenant.name, logo_url: tenant.logo_url, phone: tenant.phone, address: tenant.address }} couleur={TEAL} />
            </div>
            <p style={{ fontSize: 12, color: "#64748b", margin: "12px 0" }}>
              {tr("Faite automatiquement depuis la fiche du patient. Pour la changer, modifiez sa fiche (photo, groupe sanguin, allergies…).")}
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={impressionCarte.imprimer} style={{ flex: 1, padding: "10px 12px", background: "white", color: TEAL_DARK, border: `1px solid ${TEAL}`, borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>{tr("🖨️ Imprimer")}</button>
              <button onClick={() => envoyerAuPatient(cartePatient.id, "carte")} disabled={envoiEnCours === `carte-${cartePatient.id}`}
                style={{ flex: 1, padding: "10px 12px", background: TEAL, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                {envoiEnCours === `carte-${cartePatient.id}` ? "…" : tr("📤 Envoyer au patient")}
              </button>
            </div>
          </div>
        </div>
      )}

      {historyPatient && (() => {
        const chrono = [...historyRecords].filter(r => r.poids).sort((a, b) => new Date(a.date_visite || a.created_at).getTime() - new Date(b.date_visite || b.created_at).getTime());
        const W = 520, H = 140, PAD = 20;
        const weights = chrono.map(r => +r.poids);
        const min = weights.length ? Math.min(...weights) : 0, max = weights.length ? Math.max(...weights) : 1;
        const range = max - min || 1;
        const points = chrono.map((r, i) => {
          const x = chrono.length > 1 ? PAD + (i / (chrono.length - 1)) * (W - PAD * 2) : W / 2;
          const y = H - PAD - ((+r.poids - min) / range) * (H - PAD * 2);
          return `${x},${y}`;
        });
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000, padding: 16, backdropFilter: "blur(2px)" }} onClick={e => { if (e.target === e.currentTarget) { setHistoryPatient(null); setHistoryRecords([]); } }}>
            <div style={{ background: "white", borderRadius: 16, width: "100%", maxWidth: 600, maxHeight: "85vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
              <div style={{ height: 3, background: `linear-gradient(90deg,${TEAL},${TEAL_LIGHT})` }} />
              <div style={{ padding: "20px 24px", borderBottom: "1px solid #f1f5f9" }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>{tr("Historique —")}{" "}{historyPatient.prenom} {historyPatient.nom}</h3>
                <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>{tr("Évolution du poids sur les consultations enregistrées")}</p>
              </div>
              <div style={{ padding: "20px 24px" }}>
                {chrono.length < 2 ? (
                  <p style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", padding: "20px 0" }}>{tr("Pas assez de mesures de poids pour tracer une courbe (minimum 2 consultations avec poids renseigné).")}</p>
                ) : (
                  <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ background: "#f8fafc", borderRadius: 10 }}>
                    <polyline points={points.join(" ")} fill="none" stroke={TEAL} strokeWidth={2.5} />
                    {chrono.map((r, i) => {
                      const [x, y] = points[i].split(",").map(Number);
                      return <circle key={i} cx={x} cy={y} r={4} fill={TEAL} />;
                    })}
                    <text x={PAD} y={16} fontSize={11} fill="#64748b">{max} kg</text>
                    <text x={PAD} y={H - 6} fontSize={11} fill="#64748b">{min} kg</text>
                  </svg>
                )}
                <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                  {historyRecords.length === 0 ? (
                    <p style={{ fontSize: 13, color: "#94a3b8", textAlign: "center" }}>{tr("Aucune consultation enregistrée pour ce patient")}</p>
                  ) : historyRecords.map(r => (
                    <div key={r.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 12px", background: "#f8fafc", borderRadius: 8, fontSize: 12 }}>
                      <span style={{ color: "#64748b" }}>{fmtDate(r.date_visite || r.created_at)}</span>
                      <span style={{ display: "flex", gap: 10 }}>
                        {r.poids && <span>⚖️ {r.poids} kg</span>}
                        {r.tension && <span>🩺 {r.tension}</span>}
                        {r.temperature && <span style={{ color: +r.temperature > 38 ? "#ef4444" : "inherit" }}>🌡️ {r.temperature}°C</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ padding: "16px 24px", borderTop: "1px solid #f1f5f9" }}>
                <button onClick={() => { setHistoryPatient(null); setHistoryRecords([]); }} style={{ width: "100%", padding: "9px 16px", border: "1.5px solid #e2e8f0", borderRadius: 8, background: "white", color: "#475569", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{tr("Fermer")}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL : saisir le résultat d'un examen ── */}
      {resultModalExam && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000, padding: 16, backdropFilter: "blur(2px)" }} onClick={e => { if (e.target === e.currentTarget) setResultModalExam(null); }}>
          <div style={{ background: "white", borderRadius: 16, width: "100%", maxWidth: 520, overflow: "hidden", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
            <div style={{ height: 3, background: `linear-gradient(90deg,${TEAL},${TEAL_LIGHT})` }} />
            <div style={{ padding: "20px 24px", borderBottom: "1px solid #f1f5f9" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>{tr("Résultat —")}{" "}{resultModalExam.type_examen}</h3>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>{tr("Patient :")}{" "}{resultModalExam.p_prenom} {resultModalExam.p_nom}</p>
            </div>
            <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 14 }}>
              <div><label style={labelStyle}>{tr("Résultat / Interprétation")}</label><textarea className={inp} style={{ ...inpStyle, marginTop: 4, height: 90, resize: "none" as const }} placeholder={tr("Résumé du résultat...")} value={form.resultat || ""} onChange={e => setForm((f) => ({ ...f, resultat: e.target.value }))} /></div>
              <div>
                <label style={labelStyle}>{tr("Joindre un fichier (image, PDF)")}</label>
                <input type="file" accept="image/*,.pdf" style={{ marginTop: 4 }} onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 6 * 1024 * 1024) { showToast(trHors("Fichier trop volumineux (max 6 Mo)"), false); return; }
                  const reader = new FileReader();
                  reader.onload = () => setForm((f) => ({ ...f, fichier: reader.result as string }));
                  reader.readAsDataURL(file);
                }} />
              </div>
              <div><label style={labelStyle}>{tr("Date du résultat")}</label><input type="date" className={inp} style={{ ...inpStyle, marginTop: 4 }} value={form.date_resultat || ""} onChange={e => setForm((f) => ({ ...f, date_resultat: e.target.value }))} /></div>
            </div>
            <div style={{ padding: "16px 24px", borderTop: "1px solid #f1f5f9", display: "flex", gap: 10 }}>
              <button onClick={() => setResultModalExam(null)} style={{ flex: 1, padding: "9px 16px", border: "1.5px solid #e2e8f0", borderRadius: 8, background: "white", color: "#475569", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{tr("Annuler")}</button>
              <button onClick={async () => {
                setSaving(true);
                try {
                  const d = await put(`/exams/${resultModalExam.id}`, { resultat: form.resultat, fichier: form.fichier, statut: "termine", date_resultat: form.date_resultat });
                  if (d.success) {
                    setExams(ex => ex.map(x => x.id === resultModalExam.id ? { ...x, resultat: form.resultat, statut: "termine", date_resultat: form.date_resultat } : x));
                    setResultModalExam(null); setForm({});
                    showToast(trHors("Résultat enregistré"));
                  } else showToast(trHors(d.message || "Erreur"), false);
                } finally { setSaving(false); }
              }} disabled={saving} style={{ flex: 2, padding: "9px 16px", background: saving ? `${TEAL}88` : TEAL, color: "white", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer" }}>
                {saving ? tr("Enregistrement...") : tr("✓ Enregistrer le résultat")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
