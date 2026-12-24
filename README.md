# MultiLink PWA — Déploiement sur GitHub Pages (Choix A · Zéro serveur)

URL publique : **`https://sakoelectro.github.io/multilink/`**

Ce dossier `pwa/` est **100 % autonome** et est branché sur le projet Firebase **`afroface-a2a9b`** (même base Firestore que l'app Android). Dès qu'un visiteur ouvre le lien, une fenêtre propose automatiquement d'**installer l'application MultiLink**.

## 1. Mettre à jour GitHub Pages
Déposez tout le contenu de `pwa/` à la racine de votre dépôt `sakoelectro/multilink` (y compris `icon-192.png`, `icon-512.png`, `og-preview.png`, `manifest.json`, `sw.js`, `index.html`, `privacy.html`, `terms.html`, `app.js`, `config.js`, `styles.css`, `icon.svg`, `.nojekyll`).

## 2. Autoriser le domaine dans Firebase
Dans **Firebase Console → projet `afroface-a2a9b` → Authentication → Settings → Authorized domains**, ajoutez :
- `sakoelectro.github.io`

## 3. Activer / prolonger un client (SasPay ou espèces — 30 jours)
Dès qu'un client se connecte avec Google (Web ou Android), **son document `subscriptions/{UID}` est automatiquement créé** avec son `email`, son `displayName`, `status: "INACTIVE"` et `expiresAt: null`.

Pour l'activer après paiement (**12 000 FCFA** en espèces ou via `https://link.saspay.me/dpjb0rjk0xm`) :
1. Ouvrez **Firebase Console → projet `afroface-a2a9b` → Firestore Database → base `ai-studio-android-multilin-238bd93b-6cba-4d7b-a004-4d01fb6c7193` → collection `subscriptions`**.
2. Cliquez sur le document du client (repérable grâce à son **UID**, son **email** ou son **nom**).
3. Modifiez uniquement :
   - `status` : `"ACTIVE"`
   - `planId` : `"monthly_pro"`
   - `expiresAt` (type **timestamp**) : date du jour **+ 30 jours**
   - `paymentMethod` (optionnel) : `"ESPECES"` (ou `"SASPAY"`)
4. Enregistrez. Son accès se débloque instantanément et se rebloque automatiquement au bout de 30 jours.
