// Configuration publique MultiLink PWA — branchée sur le même projet Firebase que l'app Android
// (zéro serveur backend, zéro clé secrète)
window.MULTILINK_CONFIG = {
  // Lien de paiement SasPay (12 000 FCFA / 30 jours)
  PAYMENT_LINK: "https://link.saspay.me/dpjb0rjk0xm",

  // Lien optionnel vers votre APK Android sur GitHub Releases
  ANDROID_APK_URL: "https://github.com/VOTRE_PSEUDO/MultiLink/releases/latest/download/MultiLink.apk",

  // Tarif affiché
  PRICE_AMOUNT: "12000.00",
  CURRENCY: "XOF",
  DURATION_DAYS: 30,

  // Configuration publique Firebase Web (projet afroface-a2a9b — identique à Android)
  FIREBASE: {
    apiKey: "AIzaSyDoYgxBMITwVHSGPEY-_ure4fojPg9vEuI",
    authDomain: "afroface-a2a9b.firebaseapp.com",
    projectId: "afroface-a2a9b",
    storageBucket: "afroface-a2a9b.firebasestorage.app",
    messagingSenderId: "644226396120",
    // Optionnel pour Auth + Firestore (vous pouvez ajouter l'appId Web si vous créez une app Web dans Firebase Console)
    appId: "",
    // Base Firestore partagée avec l'application Android
    databaseId: "ai-studio-android-multilin-238bd93b-6cba-4d7b-a004-4d01fb6c7193",
  },
};
