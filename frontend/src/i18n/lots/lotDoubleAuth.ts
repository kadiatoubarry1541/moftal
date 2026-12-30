import type { Lot } from "./type";

// Mots de passe et double authentification (décembre 2026). Mandingue et pular
// laissés vides : le français s'affiche en attendant une traduction relue (une
// erreur de sens pourrait bloquer l'accès au compte).
const lot: Lot = {
  "Ce mot de passe est trop facile à deviner. Choisissez-en un autre.": ["This password is too easy to guess. Choose another one.", "كلمة المرور هذه سهلة التخمين. اختر كلمة أخرى.", "", ""],
  "Le mot de passe ne doit pas être votre téléphone, votre e-mail ou votre nom.": ["The password must not be your phone number, email or name.", "يجب ألا تكون كلمة المرور رقم هاتفك أو بريدك أو اسمك.", "", ""],
  "Double authentification": ["Two-step verification", "التحقق بخطوتين", "", ""],
  "Un code du téléphone en plus du mot de passe": ["A code from your phone in addition to the password", "رمز من الهاتف بالإضافة إلى كلمة المرور", "", ""],
  "La double authentification est active.": ["Two-step verification is on.", "التحقق بخطوتين مفعّل.", "", ""],
  "La double authentification est désactivée.": ["Two-step verification is off.", "تم إيقاف التحقق بخطوتين.", "", ""],
  "La double authentification est déjà active.": ["Two-step verification is already on.", "التحقق بخطوتين مفعّل بالفعل.", "", ""],
  "Notez ces codes de secours sur un papier. Ils ne seront plus jamais affichés. Chaque code marche une seule fois, si vous perdez votre téléphone.": ["Write these backup codes on paper. They will never be shown again. Each code works only once, if you lose your phone.", "اكتب رموز الطوارئ هذه على ورقة. لن تظهر مرة أخرى أبدًا. كل رمز يعمل مرة واحدة فقط، إذا فقدت هاتفك.", "", ""],
  "Copier les codes": ["Copy the codes", "نسخ الرموز", "", ""],
  "Copier la clé": ["Copy the key", "نسخ المفتاح", "", ""],
  "Copié.": ["Copied.", "تم النسخ.", "", ""],
  "La copie n'a pas marché : recopiez à la main.": ["Copying did not work: write it down by hand.", "لم ينجح النسخ: انقله يدويًا.", "", ""],
  "J'ai noté mes codes de secours": ["I have written down my backup codes", "لقد كتبت رموز الطوارئ", "", ""],
  "1. Installez une application d'authentification sur votre téléphone.": ["1. Install an authenticator app on your phone.", "1. ثبّت تطبيق مصادقة على هاتفك.", "", ""],
  "2. Scannez ce dessin avec elle. Si vous êtes déjà sur ce téléphone, touchez le bouton ou recopiez la clé.": ["2. Scan this code with it. If you are already on that phone, tap the button or copy the key.", "2. امسح هذا الرمز به. إذا كنت على الهاتف نفسه، فاضغط الزر أو انسخ المفتاح.", "", ""],
  "Ouvrir dans l'application d'authentification": ["Open in the authenticator app", "فتح في تطبيق المصادقة", "", ""],
  "3. Écrivez le code à 6 chiffres qu'elle affiche.": ["3. Enter the 6-digit code it shows.", "3. اكتب الرمز المكوّن من 6 أرقام الذي يظهره.", "", ""],
  "Code à 6 chiffres": ["6-digit code", "رمز من 6 أرقام", "", ""],
  "Code à 6 chiffres ou code de secours": ["6-digit code or backup code", "رمز من 6 أرقام أو رمز طوارئ", "", ""],
  "Codes de secours restants : {n}": ["Backup codes left: {n}", "رموز الطوارئ المتبقية: {n}", "", ""],
  "Créer de nouveaux codes de secours": ["Create new backup codes", "إنشاء رموز طوارئ جديدة", "", ""],
  "Désactiver la double authentification ? Votre compte sera moins protégé.": ["Turn off two-step verification? Your account will be less protected.", "إيقاف التحقق بخطوتين؟ سيكون حسابك أقل حماية.", "", ""],
  "Même si quelqu'un vole votre mot de passe, il ne pourra pas entrer sans le code affiché sur votre téléphone.": ["Even if someone steals your password, they cannot get in without the code shown on your phone.", "حتى لو سرق أحد كلمة مرورك، فلن يتمكن من الدخول دون الرمز الظاهر على هاتفك.", "", ""],
  "Vos autres appareils seront déconnectés.": ["Your other devices will be logged out.", "سيتم تسجيل خروج أجهزتك الأخرى.", "", ""],
  "Réservé aux administrateurs.": ["Administrators only.", "للمسؤولين فقط.", "", ""],
  "Saisissez le code à 6 chiffres de votre application, ou un code de secours.": ["Enter the 6-digit code from your app, or a backup code.", "أدخل الرمز المكوّن من 6 أرقام من تطبيقك، أو رمز طوارئ.", "", ""],
  "Code incorrect ou déjà utilisé. Attendez le code suivant et réessayez.": ["Wrong or already used code. Wait for the next code and try again.", "الرمز خاطئ أو مستعمل. انتظر الرمز التالي ثم أعد المحاولة.", "", ""],
  "Trop d'essais. Réessayez dans 15 minutes.": ["Too many attempts. Try again in 15 minutes.", "محاولات كثيرة جدًا. أعد المحاولة بعد 15 دقيقة.", "", ""],
};

export default lot;
