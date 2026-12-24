# Backend SasPay + Version Web PWA (iPhone / Android / PC) pour MultiLink

Ce serveur Node.js héberge à la fois :
- **L'API & le Webhook sécurisé SasPay** (`api.saspay.me`) qui vérifie cryptographiquement les paiements (**HMAC-SHA256 + tolérance 300s**) et active l'abonnement **12 000 FCFA / 30 jours** dans **Firestore** via Firebase Admin SDK.
- **L'application Web MultiLink (PWA)** dans `backend/public/`, accessible directement à la racine `https://VOTRE-DOMAINE/` pour les utilisateurs **iPhone (iOS), iPad, Android et PC**, connectée exactement au même Firebase et au même backend SasPay (aucun problème CORS).

## Aucune clé secrète dans l'APK ni dans le navigateur !
`SASPAY_API_KEY` et `SASPAY_WEBHOOK_SECRET` restent exclusivement dans les variables d'environnement de ce serveur.

## Déploiement rapide (Render / Railway / Fly.io / VPS)

1. Copiez `backend/.env.example` vers votre gestionnaire de variables d'environnement :
   - `SASPAY_API_KEY` (`sk_test_...` puis `sk_live_...`)
   - `SASPAY_WEBHOOK_SECRET` (depuis `app.saspay.me` → *Développeur → Webhooks*)
   - `SASPAY_API_BASE_URL` (`https://sandbox-api.saspay.me/api/v1` pour tester, `https://api.saspay.me/api/v1` en production)
   - `MONTHLY_PRICE_AMOUNT` (`12000.00` = 12 000 FCFA / mois, format décimal strict — aucune offre gratuite)
   - `MONTHLY_PRICE_CURRENCY` (`XOF`)
   - `MONTHLY_DURATION_DAYS` (`30`)
   - `FIREBASE_DATABASE_ID` (`ai-studio-android-multilin-238bd93b-6cba-4d7b-a004-4d01fb6c7193`)
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON complet du compte de service Firebase Console)
   - `FIREBASE_WEB_APP_ID` *(optionnel : ID de l'app Web Firebase)*
   - `ANDROID_APK_URL` *(optionnel : lien vers votre Release GitHub `MultiLink.apk`)*
2. Démarrez avec :
   ```bash
   npm install
   npm start
   ```
3. **Pour Google Sign-In sur la version Web (iPhone / PC)** : dans la **Console Firebase** (*Authentication → Settings → Authorized domains*), ajoutez le domaine public de votre serveur (ex. `votre-app.onrender.com`).
4. Dans le tableau de bord **SasPay** (`app.saspay.me` → *Développeur → Webhooks*), ajoutez l'URL :
   ```
   https://VOTRE-DOMAINE/api/webhooks/saspay
   ```
   et cochez les événements :
   - `transaction.success`
   - `transaction.failed`
   - `transaction.cancelled`
5. Renseignez l'URL publique de votre backend dans `app/build.gradle.kts` pour l'app Android :
   ```kotlin
   buildConfigField("String", "SASPAY_BACKEND_URL", "\"https://VOTRE-DOMAINE\"")
   ```
6. Vos utilisateurs peuvent alors :
   - **Sur Android** : télécharger `MultiLink.apk` depuis GitHub Releases (ou utiliser la version Web).
   - **Sur iPhone / iPad** : ouvrir `https://VOTRE-DOMAINE/` dans Safari → *Partager → Sur l'écran d'accueil*.
