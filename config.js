// Configuration publique MultiLink PWA (AUCUNE clé secrète SasPay ici !)
// Renseignez l'URL HTTPS de votre serveur backend (Render / Railway / VPS) ci-dessous.
window.MULTILINK_CONFIG = {
  // Exemple : "https://multilink-backend.onrender.com" (sans slash final)
  BACKEND_URL: "",

  // Lien optionnel vers votre APK Android sur GitHub Releases
  ANDROID_APK_URL: "https://github.com/VOTRE_PSEUDO/MultiLink/releases/latest/download/MultiLink.apk",

  // Tarif affiché par défaut (le serveur backend impose toujours le vrai montant côté SasPay)
  PRICE_AMOUNT: "12000.00",
  CURRENCY: "XOF",
  DURATION_DAYS: 30,

  // Configuration publique Firebase Web (partagée avec l'app Android)
  FIREBASE: {
    apiKey: "AIzaSyDoYgxBMITwVHSGPEY-_ure4fojPg9vEuI",
    authDomain: "afroface-a2a9b.firebaseapp.com",
    projectId: "afroface-a2a9b",
    storageBucket: "afroface-a2a9b.firebasestorage.app",
    messagingSenderId: "644226396120",
    appId: "",
    databaseId: "ai-studio-android-multilin-238bd93b-6cba-4d7b-a004-4d01fb6c7193",
  },

  // Réseaux Mobile Money SasPay affichés avant réponse du backend
  NETWORKS: [
    { code: "mtn_bj", country: "BJ", label: "MTN MoMo Bénin" },
    { code: "moov_bj", country: "BJ", label: "Moov Money Bénin" },
    { code: "orange_ci", country: "CI", label: "Orange Money Côte d'Ivoire" },
    { code: "mtn_ci", country: "CI", label: "MTN MoMo Côte d'Ivoire" },
    { code: "wave_ci", country: "CI", label: "Wave Côte d'Ivoire" },
    { code: "moov_ci", country: "CI", label: "Moov Money Côte d'Ivoire" },
    { code: "wave_sn", country: "SN", label: "Wave Sénégal" },
    { code: "orange_sn", country: "SN", label: "Orange Money Sénégal" },
    { code: "tmoney_tg", country: "TG", label: "TMoney / Mixx Togo" },
    { code: "moov_tg", country: "TG", label: "Moov Money Togo" },
    { code: "mtn_cm", country: "CM", label: "MTN MoMo Cameroun" },
    { code: "orange_cm", country: "CM", label: "Orange Money Cameroun" },
    { code: "orange_bf", country: "BF", label: "Orange Money Burkina" },
    { code: "moov_bf", country: "BF", label: "Moov Money Burkina" },
    { code: "orange_ml", country: "ML", label: "Orange Money Mali" },
    { code: "moov_ml", country: "ML", label: "Moov Money Mali" },
  ],
};
