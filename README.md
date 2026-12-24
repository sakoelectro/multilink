# MultiLink PWA — Déploiement sur GitHub Pages

Ce dossier `pwa/` est **100 % autonome** : vous pouvez déposer **uniquement son contenu** dans un dépôt GitHub et activer GitHub Pages.

## 1. Configurer l'URL du backend
Ouvrez `config.js` et remplacez `BACKEND_URL` par l'adresse HTTPS publique de votre serveur `backend/` (ex. `https://multilink-backend.onrender.com`) :
```js
BACKEND_URL: "https://multilink-backend.onrender.com",
```
*(Ne mettez jamais `SASPAY_API_KEY` ni `SASPAY_WEBHOOK_SECRET` ici — ces clés restent uniquement sur votre serveur backend.)*

## 2. Déployer sur GitHub Pages
1. Créez un dépôt GitHub et déposez **uniquement les fichiers du dossier `pwa/`** à la racine du dépôt (`index.html`, `app.js`, `config.js`, `styles.css`, `manifest.json`, `sw.js`, `icon.svg`, `.nojekyll`).
2. Allez dans **Settings → Pages → Build and deployment**.
3. Choisissez **Deploy from a branch** → branche `main` → dossier `/ (root)` → **Save**.

Votre PWA sera accessible à l'adresse `https://VOTRE_PSEUDO.github.io/NOM_DU_DEPOT/`.

## 3. Autoriser le domaine GitHub Pages
- **Firebase Console** → *Authentication → Settings → Authorized domains* → ajoutez `VOTRE_PSEUDO.github.io`.
- **Serveur backend (`ALLOWED_ORIGINS`)** → ajoutez `https://VOTRE_PSEUDO.github.io` pour autoriser les appels API SasPay depuis la PWA.

## Installation sur iPhone / Android
- **iPhone / iPad** : ouvrez l'URL dans Safari → **Partager** → **Sur l'écran d'accueil**.
- **Android / PC** : ouvrez l'URL dans Chrome → **Installer l'application**.
