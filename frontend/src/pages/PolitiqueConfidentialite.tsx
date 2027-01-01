import { useNavigate } from 'react-router-dom';
import { useTraduction } from '../i18n/traduction';
import BoutonRetour from '../components/BoutonRetour';
import ChoixSuivi from '../components/ChoixSuivi';

export default function PolitiqueConfidentialite() {
  const navigate = useNavigate();
  const { tr } = useTraduction();

  return (
    <div className="min-h-screen" style={{ background: '#f8f9ff' }}>

      {/* Header */}
      <div className="relative w-full py-10 px-4 text-center" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' }}>
        <BoutonRetour forme="fleche" secours="/" className="absolute top-3 left-2" />
        <div className="text-4xl mb-3">🔒</div>
        <h1 className="text-white font-black text-2xl sm:text-3xl">{tr("Politique de Confidentialité")}</h1>
        <p className="text-blue-200 text-sm mt-1">{tr("Moftal · Janvier 2027")}</p>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">

        {/* Intro */}
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5">
          <p className="text-gray-700 text-sm leading-relaxed">
            {tr("La plateforme")} <strong>Moftal</strong> {tr("respecte votre vie privée. Ce document explique quelles données nous collectons, pourquoi, et comment nous les protégeons. En vous inscrivant, vous acceptez librement cette politique.")}
          </p>
        </div>

        {/* Section 1 */}
        <Section titre="1. Qui sommes-nous ?">
          <p>
            {tr("Moftal est une plateforme numérique guinéenne proposant des services de généalogie familiale, santé, éducation, solidarité et échanges. Elle est hébergée sur des serveurs internationaux sécurisés.")}
          </p>
          <p className="mt-2">
            {tr("Contact :")} <strong>{tr("support@moftal.com")}</strong>
          </p>
        </Section>

        {/* Section 2 */}
        <Section titre="2. Données collectées">
          <ul className="space-y-2 text-sm text-gray-700 list-none">
            <Ligne icon="👤" text="Identité : prénom, nom de famille, date de naissance" />
            <Ligne icon="📧" text="Contact : téléphone et adresse email (pour la connexion et les notifications)" />
            <Ligne icon="🔐" text="Sécurité : mot de passe chiffré (jamais lisible, même par nous)" />
            <Ligne icon="👨‍👩‍👧" text="Famille : liens de parenté que vous ajoutez volontairement" />
            <Ligne icon="📍" text="Localisation : ville et pays ; position du téléphone seulement si vous l'autorisez (professionnels proches, itinéraire)" />
            <Ligne icon="🕌" text="Religion : uniquement si vous l'indiquez (pour la Zakat)" />
            <Ligne icon="🩺" text="Santé : vos rendez-vous et le dossier tenu par la clinique où vous êtes suivi" />
            <Ligne icon="🖼️" text="Photos/vidéos : uniquement celles que vous publiez vous-même" />
            <Ligne icon="🎓" text="Établissements : ce que votre école, clinique ou commerce enregistre sur vous dans sa gestion" />
            <Ligne icon="💳" text="Paiements : montant, date et numéro utilisé ; jamais votre code secret" />
            <Ligne icon="💬" text="Messages : vos discussions et vos questions au Professeur IA (gardées 3 mois)" />
            <Ligne icon="📱" text="Appareils : les téléphones et ordinateurs connectés à votre compte, et les erreurs techniques rencontrées" />
          </ul>
          <p className="mt-3 text-sm text-gray-500 italic">
            {tr("Ces données viennent de ce que vous écrivez, de l'utilisation du site, ou d'un établissement ou d'un parent qui vous a ajouté.")}
          </p>
        </Section>

        {/* Section 3 */}
        <Section titre="3. Pourquoi nous collectons ces données">
          <ul className="space-y-1 text-sm text-gray-700 list-disc list-inside">
            <li>{tr("Créer et gérer votre compte personnel")}</li>
            <li>{tr("Afficher votre arbre généalogique familial")}</li>
            <li>{tr("Faciliter les rendez-vous avec des professionnels de santé")}</li>
            <li>{tr("Vous permettre d'accéder aux services éducatifs et solidaires")}</li>
            <li>{tr("Vous envoyer des notifications importantes (confirmations, alertes)")}</li>
          </ul>
          <p className="mt-2 text-sm font-semibold text-red-600">
            {tr("Nous ne vendons jamais vos données à des tiers.")}
          </p>
        </Section>

        {/* Section 4 */}
        <Section titre="4. Comment nous protégeons vos données">
          <ul className="space-y-2 text-sm text-gray-700">
            <Ligne icon="🔒" text="Connexion HTTPS chiffrée sur toutes les pages (certificat SSL)" />
            <Ligne icon="🔑" text="Mots de passe hachés avec bcrypt — impossible à lire même pour nous" />
            <Ligne icon="🎫" text="Authentification par tokens JWT sécurisés" />
            <Ligne icon="🌍" text="Serveurs hébergés hors de Guinée (protection internationale)" />
            <Ligne icon="🤝" text="Des prestataires techniques (hébergement, stockage des fichiers, envoi des emails, paiement, cartes) traitent seulement ce qui est nécessaire au service" />
            <Ligne icon="👮" text="Accès réservé aux administrateurs de Moftal pour la gestion du site" />
            <Ligne icon="💾" text="Sauvegarde chiffrée chaque nuit : gardée 35 jours, et une par mois pendant un an" />
          </ul>
        </Section>

        {/* Section 5 */}
        <Section titre="5. Vos droits">
          <ul className="space-y-1 text-sm text-gray-700 list-disc list-inside">
            <li><strong>{tr("Droit d'accès")}</strong>{tr(" : vous pouvez voir toutes vos données depuis votre profil")}</li>
            <li><strong>{tr("Droit de modification")}</strong>{tr(" : vous pouvez modifier vos informations à tout moment")}</li>
            <li><strong>{tr("Droit de suppression")}</strong>{tr(" : vous pouvez supprimer votre compte et vos données personnelles depuis votre page Identité. Elles disparaissent des sauvegardes au bout d'un an au plus. Un établissement garde les dossiers qu'il tient lui-même")}</li>
            <li><strong>{tr("Droit de retrait")}</strong>{tr(" : vous pouvez retirer votre consentement à tout moment")}</li>
          </ul>
          <p className="mt-2 text-sm text-gray-600">
            {tr("Pour exercer ces droits, contactez-nous à")} <strong>{tr("support@moftal.com")}</strong>
          </p>
        </Section>

        {/* Section 6 */}
        <Section titre="6. Données des mineurs">
          <p className="text-sm text-gray-700">
            {tr("Les enfants apparaissant dans les arbres généalogiques sont ajoutés par leurs parents ou tuteurs légaux. En ajoutant un enfant, le parent confirme qu'il en a l'autorité parentale. Nous ne collectons pas directement de données auprès des enfants de moins de 13 ans.")}
          </p>
        </Section>

        {/* Section 7 */}
        <Section titre="7. Données de santé">
          <p className="text-sm text-gray-700">
            {tr("Les rendez-vous médicaux sont strictement confidentiels. Seuls vous et le professionnel concerné y avez accès. Aucun tiers, aucun employeur, aucune autorité n'y a accès sans décision judiciaire.")}
          </p>
        </Section>

        {/* Section 8 */}
        <Section titre="8. Cookies et données de navigation">
          <p className="text-sm text-gray-700">
            {tr("Votre appareil garde ce qui est nécessaire au fonctionnement : votre connexion, votre langue et vos brouillons. Nous n'utilisons aucun traceur publicitaire.")}
          </p>
          <p className="mt-2 text-sm text-gray-700">
            {tr("Avec votre accord seulement, un service de suivi externe enregistre les pages ouvertes, les clics et les erreurs, pour corriger le site. Vos textes, vos photos, vos montants et vos mots de passe ne lui sont jamais envoyés.")}
          </p>
          <p className="mt-2 text-sm text-gray-700">
            {tr("Notre hébergeur mesure aussi les visites du site, sans cookie et sans demander votre accord : l'adresse de la page ouverte, le site d'où vous venez, le type de navigateur et d'appareil, le pays et la vitesse d'affichage. Ces mesures servent à des statistiques générales, jamais à la publicité. Le choix ci-dessous ne les arrête pas.")}
          </p>
          <ChoixSuivi />
        </Section>

        {/* Section 9 */}
        <Section titre="9. Modifications de cette politique">
          <p className="text-sm text-gray-700">
            {tr("En cas de modification importante, vous serez notifié par email et/ou notification dans l'application. La date de dernière mise à jour est indiquée en haut de ce document.")}
          </p>
        </Section>

        {/* Section 10 */}
        <Section titre="10. Conformité légale">
          <p className="text-sm text-gray-700">
            {tr("Cette politique est conforme aux principes de protection des données personnelles reconnus internationalement. La plateforme est un service volontaire — aucun utilisateur n'est obligé de s'inscrire.")}{" "}
            {tr("Les données de votre compte sont celles que vous choisissez de nous confier.")}
          </p>
        </Section>

        {/* Contact */}
        <div className="bg-green-50 border border-green-200 rounded-2xl p-5 text-center">
          <div className="text-2xl mb-2">✉️</div>
          <p className="text-sm text-gray-700">
            {tr("Pour toute question sur vos données personnelles :")}
          </p>
          <p className="font-bold text-green-700 mt-1">{tr("support@moftal.com")}</p>
        </div>

        <button
          onClick={() => navigate(-1)}
          className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
        >
          {tr("← Retour")}
        </button>

      </div>
    </div>
  );
}

function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  const { tr } = useTraduction();
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
      <h2 className="font-bold text-gray-800 text-base mb-3">{tr(titre)}</h2>
      <div className="text-sm text-gray-700 leading-relaxed">{children}</div>
    </div>
  );
}

function Ligne({ icon, text }: { icon: string; text: string }) {
  const { tr } = useTraduction();
  return (
    <li className="flex items-start gap-2">
      <span className="flex-shrink-0">{icon}</span>
      <span>{tr(text)}</span>
    </li>
  );
}
