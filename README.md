# MultiLink PWA — Déploiement sur GitHub Pages (Choix A · Zéro serveur)

Ce dossier `pwa/` est **100 % autonome** et est déjà branché sur le projet Firebase **`afroface-a2a9b`** (même base Firestore que l'app Android).

## 1. Déployer sur GitHub Pages
1. Créez un dépôt GitHub et déposez **uniquement les fichiers du dossier `pwa/`** à la racine du dépôt (`index.html`, `app.js`, `config.js`, `styles.css`, `manifest.json`, `sw.js`, `icon.svg`, `.nojekyll`).
2. Allez dans **Settings → Pages → Build and deployment**.
3. Choisissez **Deploy from a branch** → branche `main` → dossier `/ (root)` → **Save**.

Votre PWA sera accessible à l'adresse `https://VOTRE_PSEUDO.github.io/NOM_DU_DEPOT/`.

## 2. Autoriser votre domaine GitHub Pages dans Firebase
Dans **Firebase Console → projet `afroface-a2a9b` → Authentication → Settings → Authorized domains**, ajoutez :
- `VOTRE_PSEUDO.github.io`

*(C'est indispensable pour que la connexion Google fonctionne depuis GitHub Pages.)*

## 3. Activer / prolonger un client après paiement (30 jours)
Le lien de paiement SasPay est déjà configuré : `https://link.saspay.me/dpjb0rjk0xm` (**12 000 FCFA / 30 jours**).

Dès que le paiement arrive sur SasPay :
1. Ouvrez **Firebase Console → projet `afroface-a2a9b` → Firestore Database → base `ai-studio-android-multilin-238bd93b-6cba-4d7b-a004-4d01fb6c7193` → collection `subscriptions`**.
2. Créez ou ouvrez le document ayant pour **ID** l'**UID Google** copié par le client depuis l'application.
3. Renseignez :
   - `status` (string) : `"ACTIVE"`
   - `expiresAt` (timestamp) : date du jour **+ 30 jours**
   - `planId` (string, optionnel) : `"monthly_pro"`
   - `currency` (string, optionnel) : `"XOF"`

Au bout de 30 jours (`expiresAt` dépassé), l'application Android et la PWA bloquent automatiquement l'accès jusqu'au prochain renouvellement.

## Installation sur iPhone / Android
- **iPhone / iPad** : ouvrez l'URL dans Safari → **Partager** → **Sur l'écran d'accueil**.
- **Android / PC** : ouvrez l'URL dans Chrome → **Installer l'application**.
