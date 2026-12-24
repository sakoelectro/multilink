import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const COUNTRY_CODES = [
  { code: "+229", label: "Bénin (+229)" },
  { code: "+225", label: "Côte d'Ivoire (+225)" },
  { code: "+221", label: "Sénégal (+221)" },
  { code: "+228", label: "Togo (+228)" },
  { code: "+237", label: "Cameroun (+237)" },
  { code: "+226", label: "Burkina Faso (+226)" },
  { code: "+223", label: "Mali (+223)" },
  { code: "+241", label: "Gabon (+241)" },
  { code: "+242", label: "Congo (+242)" },
  { code: "+243", label: "RD Congo (+243)" },
  { code: "+224", label: "Guinée (+224)" },
  { code: "+227", label: "Niger (+227)" },
  { code: "+33", label: "France (+33)" },
  { code: "+32", label: "Belgique (+32)" },
  { code: "+1", label: "USA / Canada (+1)" },
];

const ACCOUNT_COLORS = ["#0a6c4f", "#1d4ed8", "#7c3aed", "#c2410c", "#be123c", "#0f766e", "#374151"];

const STARTER_TEMPLATES = [
  {
    id: "tpl-welcome",
    title: "Bienvenue client",
    category: "Vente",
    body: "Bonjour {prenom} ! Merci pour votre message. Comment puis-je vous aider aujourd'hui ?",
  },
  {
    id: "tpl-order",
    title: "Confirmation de commande",
    category: "Livraison",
    body: "Bonjour {prenom}, votre commande pour {produit} ({montant}) est confirmée ce {date}. Nous vous prévenons dès l'expédition !",
  },
  {
    id: "tpl-followup",
    title: "Relance polie",
    category: "Suivi",
    body: "Bonjour {prenom}, je reviens vers vous au sujet de {produit}. Souhaitez-vous que l'on finalise ensemble ?",
  },
];

const RUNTIME_CFG = window.MULTILINK_CONFIG || {};
const DEFAULT_PAYMENT_LINK = "https://link.saspay.me/dpjb0rjk0xm";

const state = {
  ready: false,
  bootError: "",
  config: {
    paymentLink: RUNTIME_CFG.PAYMENT_LINK || DEFAULT_PAYMENT_LINK,
    amount: RUNTIME_CFG.PRICE_AMOUNT || "12000.00",
    currency: RUNTIME_CFG.CURRENCY || "XOF",
    durationDays: Number(RUNTIME_CFG.DURATION_DAYS || 30),
    firebase: RUNTIME_CFG.FIREBASE || null,
    androidApkUrl: RUNTIME_CFG.ANDROID_APK_URL || "",
  },
  auth: null,
  db: null,
  user: null,
  subUnsub: null,
  subscription: {
    status: "INACTIVE",
    active: false,
    planId: "none",
    expiresAtMillis: 0,
    daysRemaining: 0,
  },
  showRenewModal: false,
  refreshLoading: false,
  authLoading: false,
  syncError: "",
  deferredInstallPrompt: null,
  showInstallPrompt: false,
  installDismissed: (() => {
    try {
      return sessionStorage.getItem("multilink_install_dismissed") === "1";
    } catch {
      return false;
    }
  })(),
  tab: "accounts",
  workspace: null,
};

let toastTimer = null;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "checked" || k === "disabled" || k === "selected") node[k] = Boolean(v);
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = String(msg);
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3800);
}

function formatPrice(amount, currency) {
  const intPart = String(amount || "12000.00").split(".")[0].replace(/\D/g, "");
  const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const unit = ["XOF", "XAF"].includes(String(currency || "").toUpperCase()) ? "FCFA" : currency;
  return `${spaced || amount} ${unit}`;
}

function formatDate(ms) {
  if (!ms) return "";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function safeExternalUrl(raw) {
  try {
    const parsed = new URL(String(raw || ""));
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDigits(countryCode, rawPhone) {
  const cleaned = String(rawPhone || "").trim().replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) return cleaned.slice(1);
  if (cleaned.startsWith("00")) return cleaned.slice(2);
  const cc = String(countryCode || "+229").replace(/\D/g, "");
  const local = cleaned.startsWith("0") && cleaned.length > 6 ? cleaned.slice(1) : cleaned;
  return cc + local;
}

function buildWaMeUrl(countryCode, rawPhone, message) {
  const digits = sanitizeDigits(countryCode, rawPhone);
  const base = `https://wa.me/${encodeURIComponent(digits)}`;
  return message && message.trim() ? `${base}?text=${encodeURIComponent(message.trim())}` : base;
}


// Local Workspace Persistence scoped strictly by signed-in Firebase UID
function storageKey(uid) {
  return `multilink_web_data_v1_${uid}`;
}

function defaultWorkspace() {
  return {
    accounts: [],
    templates: STARTER_TEMPLATES.map((t) => ({ ...t })),
    drafts: [],
    notes: [],
    reminders: [],
    directLogs: [],
    prefs: {
      defaultCountryCode: "+229",
      globalAutoSignature: true,
      privacyMode: false,
      theme: "light",
    },
  };
}

function loadWorkspace(uid) {
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return defaultWorkspace();
    const parsed = JSON.parse(raw);
    return {
      ...defaultWorkspace(),
      ...parsed,
      prefs: { ...defaultWorkspace().prefs, ...(parsed.prefs || {}) },
    };
  } catch {
    return defaultWorkspace();
  }
}

function saveWorkspace() {
  if (!state.user || !state.workspace) return;
  try {
    localStorage.setItem(storageKey(state.user.uid), JSON.stringify(state.workspace));
  } catch {
    showToast("Espace de stockage local saturé.");
  }
  applyTheme();
}

function applyTheme() {
  const isDark = state.workspace?.prefs?.theme === "dark";
  document.body.classList.toggle("theme-dark", isDark);
}

function uidGen(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast("Copié dans le presse-papiers.");
  } catch {
    const ta = el("textarea", { value: text });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast("Copié dans le presse-papiers.");
  }
}

function applySignature(message, account, enabled) {
  const trimmed = String(message || "").trim();
  const prefs = state.workspace?.prefs;
  if (enabled && prefs?.globalAutoSignature && account?.autoSig && account?.signature?.trim()) {
    return `${trimmed}\n\n— ${account.signature.trim()}`;
  }
  return trimmed;
}

// ---------------------------------------------------------------------------
// Firebase Auth + Firestore Subscription Sync (Same backend & DB as Android)
// ---------------------------------------------------------------------------
async function syncUserProfile(user) {
  if (!state.db || !user) return;
  state.syncError = "";

  try {
    const ref = doc(state.db, "users", user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: user.uid,
        email: user.email || "",
        displayName: String(user.displayName || "").slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: user.email || "",
        displayName: String(user.displayName || "").slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn("syncUserProfile(users):", err?.message || err);
    state.syncError = err?.message || "Erreur d'écriture dans users.";
  }

  try {
    const subRef = doc(state.db, "subscriptions", user.uid);
    const subSnap = await getDoc(subRef);
    if (!subSnap.exists()) {
      await setDoc(subRef, {
        userId: user.uid,
        email: user.email || "",
        displayName: String(user.displayName || "").slice(0, 120),
        status: "INACTIVE",
        planId: "none",
        currency: state.config.currency || "XOF",
        expiresAt: null,
        paymentMethod: "",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn("syncUserProfile(subscriptions):", err?.message || err);
    state.syncError = err?.message || "Erreur d'écriture dans subscriptions.";
  }

  if (state.syncError) render();
}

function parseSubscriptionSnapshot(snap) {
  if (!snap || !snap.exists()) {
    return {
      status: "INACTIVE",
      active: false,
      planId: "none",
      expiresAtMillis: 0,
      daysRemaining: 0,
    };
  }
  const data = snap.data() || {};
  const expiresMs = data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0;
  const active = data.status === "ACTIVE" && expiresMs > Date.now();
  const daysRemaining = active ? Math.max(1, Math.ceil((expiresMs - Date.now()) / 86400000)) : 0;
  return {
    status: active ? "ACTIVE" : expiresMs > 0 ? "EXPIRED" : data.status || "INACTIVE",
    active,
    planId: active ? data.planId || "monthly_pro" : "none",
    expiresAtMillis: expiresMs,
    daysRemaining,
  };
}

async function refreshSubscriptionFromFirestore(showFeedback = false) {
  if (!state.db || !state.user || state.refreshLoading) return;
  state.refreshLoading = true;
  render();
  try {
    const snap = await getDoc(doc(state.db, "subscriptions", state.user.uid));
    state.subscription = parseSubscriptionSnapshot(snap);
    if (showFeedback) {
      if (state.subscription.active) {
        showToast(`Abonnement actif ! (${state.subscription.daysRemaining} jour(s) restant(s))`);
      } else if (state.subscription.status === "EXPIRED") {
        showToast("Votre abonnement de 30 jours a expiré. Renouvelez via SasPay.");
      } else {
        showToast("Aucun abonnement actif détecté pour le moment.");
      }
    }
  } catch (err) {
    console.warn("refreshSubscriptionFromFirestore:", err?.message || err);
    if (showFeedback) showToast("Impossible de vérifier l'abonnement pour le moment.");
  } finally {
    state.refreshLoading = false;
    render();
  }
}

function attachSubscriptionListener(uid) {
  if (state.subUnsub) {
    state.subUnsub();
    state.subUnsub = null;
  }
  if (!state.db || !uid) return;
  const subRef = doc(state.db, "subscriptions", uid);
  state.subUnsub = onSnapshot(
    subRef,
    (snap) => {
      state.subscription = parseSubscriptionSnapshot(snap);
      render();
    },
    (err) => {
      console.warn("Firestore listener error:", err?.message || err);
      state.syncError = err?.message || "Impossible de lire Firestore.";
      render();
    }
  );
}

async function handleGoogleSignIn() {
  if (!state.auth || state.authLoading) return;
  state.authLoading = true;
  render();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(state.auth, provider);
    showToast("Compte Google connecté.");
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      try {
        await signInWithRedirect(state.auth, provider);
        return;
      } catch (redirErr) {
        showToast(redirErr?.message || "Connexion Google impossible.");
      }
    } else if (code === "auth/unauthorized-domain") {
      showToast("Domaine non autorisé dans Firebase Console → Authentication → Authorized domains.");
    } else if (code !== "auth/popup-closed-by-user") {
      showToast(err?.message || "Échec de connexion Google.");
    }
  } finally {
    state.authLoading = false;
    render();
  }
}

async function handleSignOut() {
  if (!state.auth) return;
  if (state.subUnsub) {
    state.subUnsub();
    state.subUnsub = null;
  }
  await signOut(state.auth);
  state.user = null;
  state.workspace = null;
  state.showRenewModal = false;
  document.body.classList.remove("theme-dark");
  showToast("Déconnecté.");
  render();
}

// ---------------------------------------------------------------------------
// Modal helper
// ---------------------------------------------------------------------------
function closeModal() {
  const root = document.getElementById("modal-root");
  if (root) root.replaceChildren();
}

function openModal(title, bodyNode) {
  const root = document.getElementById("modal-root");
  if (!root) return;
  const backdrop = el("div", {
    class: "modal-backdrop",
    onclick: (e) => {
      if (e.target === backdrop) closeModal();
    },
  });
  const card = el("div", { class: "modal-card stack" }, [
    el("div", { class: "row-between" }, [
      el("h3", { text: title }),
      el("button", { class: "btn btn-outline btn-sm", text: "Fermer", onclick: closeModal }),
    ]),
    bodyNode,
  ]);
  backdrop.appendChild(card);
  root.replaceChildren(backdrop);
}

// ---------------------------------------------------------------------------
// Safe WhatsApp Markdown Preview builder (no raw innerHTML)
// ---------------------------------------------------------------------------
function appendFormattedInline(target, line) {
  const tokenRegex = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`)/g;
  let lastIdx = 0;
  let match;
  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      target.appendChild(document.createTextNode(line.slice(lastIdx, match.index)));
    }
    const raw = match[0];
    const inner = raw.slice(1, -1);
    if (raw.startsWith("*")) target.appendChild(el("strong", { text: inner }));
    else if (raw.startsWith("_")) target.appendChild(el("em", { text: inner }));
    else if (raw.startsWith("~")) target.appendChild(el("s", { text: inner }));
    else target.appendChild(el("code", { class: "mono", text: inner }));
    lastIdx = match.index + raw.length;
  }
  if (lastIdx < line.length) {
    target.appendChild(document.createTextNode(line.slice(lastIdx)));
  }
}

function renderFormattedPreview(text) {
  const box = el("div", { class: "preview-box" });
  const content = String(text || "");
  if (!content.trim()) {
    box.appendChild(el("span", { class: "muted", text: "L'aperçu formaté apparaîtra ici…" }));
    return box;
  }
  const lines = content.split("\n");
  lines.forEach((line, idx) => {
    if (idx > 0) box.appendChild(el("br"));
    if (line.startsWith("> ")) {
      const quote = el("span", {
        style: "border-left:3px solid var(--primary);padding-left:8px;color:var(--muted);",
      });
      appendFormattedInline(quote, line.slice(2));
      box.appendChild(quote);
    } else {
      appendFormattedInline(box, line);
    }
  });
  return box;
}

// ---------------------------------------------------------------------------
// Paywall / Simple SasPay Payment Link View (Choix A — zéro backend)
// ---------------------------------------------------------------------------
function buildPaymentCard(isRenew) {
  const priceLabel = formatPrice(state.config.amount, state.config.currency);
  const paymentUrl = safeExternalUrl(state.config.paymentLink);

  return el("div", { class: "card stack-sm" }, [
    el("h3", {
      text: isRenew
        ? `Prolonger l'abonnement (+${state.config.durationDays} jours)`
        : "2. Payer par SasPay (activation 30 jours)",
    }),
    el("p", {
      class: "small muted",
      text: isRenew
        ? `Effectuez un nouveau règlement de ${priceLabel} sur SasPay puis appuyez sur « Actualiser mon accès » une fois la prolongation validée.`
        : `Réglez ${priceLabel} via notre lien sécurisé SasPay. Indiquez votre identifiant Google ci-dessus si demandé, puis appuyez sur « Actualiser mon accès » dès validation (valable ${state.config.durationDays} jours, blocage automatique à expiration).`,
    }),
    paymentUrl
      ? el("a", {
          class: "btn btn-primary btn-full",
          href: paymentUrl,
          target: "_blank",
          rel: "noopener noreferrer",
          text: `Payer ${priceLabel} (SasPay)`,
        })
      : el("div", {
          class: "notice notice-amber small",
          text: "Lien de paiement SasPay invalide dans config.js.",
        }),
    el("button", {
      type: "button",
      class: "btn btn-outline btn-full",
      disabled: state.refreshLoading,
      text: state.refreshLoading ? "Vérification…" : "Actualiser mon accès",
      onclick: () => refreshSubscriptionFromFirestore(true),
    }),
  ]);
}

function renderPaywall() {
  const priceLabel = formatPrice(state.config.amount, state.config.currency);
  const apkUrl = safeExternalUrl(state.config.androidApkUrl);

  return el("div", { class: "paywall-shell stack" }, [
    el("div", { class: "paywall-header" }, [
      el("div", { class: "row" }, [
        el("div", { class: "brand-mark", text: "M" }),
        el("div", {}, [
          el("h2", { text: "MultiLink Web" }),
          el("p", { class: "small muted", text: "iPhone · iPad · Android · PC" }),
        ]),
      ]),
      el("div", { class: "row", style: "gap:8px;" }, [
        !isStandaloneMode()
          ? el("button", {
              type: "button",
              class: "btn btn-soft btn-sm",
              text: "Installer",
              onclick: openInstallPrompt,
            })
          : null,
        state.user
          ? el("button", {
              class: "btn btn-outline btn-sm",
              text: "Déconnexion",
              onclick: handleSignOut,
            })
          : null,
      ]),
    ]),

    el("div", { class: "hero-card" }, [
      el("span", { class: "hero-badge", text: "ACCÈS PAYANT · SANS OFFRE GRATUITE" }),
      el("div", { class: "hero-price", text: `${priceLabel} / ${state.config.durationDays} jours` }),
      el("p", {
        class: "hero-sub",
        text: "Un seul abonnement lié à votre compte Google fonctionne sur la version Web (iPhone / PC) ET sur l'application Android MultiLink.",
      }),
    ]),

    el("div", { class: "card stack-sm" }, [
      el("h3", { text: "Inclus dans l'abonnement" }),
      ...[
        "Répertoire illimité de comptes WhatsApp & raccourcis Web",
        "Message direct sans enregistrer le numéro (wa.me)",
        "Réponses rapides avec variables {prenom}, {date}, {produit}",
        "Formateur WhatsApp en direct & brouillons",
        "Notes CRM contacts & rappels locaux avec notifications",
        "Synchronisation temps réel de votre abonnement Google + SasPay",
      ].map((text) =>
        el("div", { class: "perk-item" }, [
          el("span", { class: "perk-check", text: "✓" }),
          el("span", { text }),
        ])
      ),
    ]),

    el("div", { class: "card stack-sm" }, [
      el("h3", { text: "1. Compte abonné (Google)" }),
      !state.user
        ? el("div", { class: "stack-sm" }, [
            el("p", {
              class: "small muted",
              text: "Connectez-vous avec Google pour activer ou retrouver votre abonnement mensuel existant.",
            }),
            el("button", {
              type: "button",
              class: "btn btn-primary btn-full",
              disabled: state.authLoading,
              text: state.authLoading ? "Connexion Google…" : "Continuer avec Google",
              onclick: handleGoogleSignIn,
            }),
          ])
        : el("div", { class: "stack-sm" }, [
            el("div", { class: "row-between" }, [
              el("div", { class: "grow" }, [
                el("strong", { text: state.user.displayName || "Utilisateur Google" }),
                el("p", { class: "small muted", text: state.user.email || state.user.uid }),
              ]),
              el("span", {
                class: `pill ${state.subscription.status === "EXPIRED" ? "pill-danger" : "pill-amber"}`,
                text: state.subscription.status === "EXPIRED" ? "EXPIRÉ" : "INACTIF",
              }),
            ]),
            el("div", { class: "notice stack-sm" }, [
              el("span", { class: "small muted", text: "Votre identifiant Google (UID) à communiquer pour activation :" }),
              el("div", { class: "row-between", style: "gap:8px;flex-wrap:wrap;" }, [
                el("code", { class: "mono small", style: "word-break:break-all;", text: state.user.uid }),
                el("button", {
                  type: "button",
                  class: "btn btn-soft btn-sm",
                  text: "Copier l'UID",
                  onclick: () => copyText(state.user.uid),
                }),
              ]),
            ]),
            state.syncError
              ? el("div", {
                  class: "notice notice-amber small",
                  text: `Erreur Firestore : ${state.syncError}`,
                })
              : null,
            el("p", {
              class: "small muted",
              text:
                state.subscription.status === "EXPIRED"
                  ? "Votre abonnement de 30 jours a expiré. Renouvelez ci-dessous pour retrouver l'accès."
                  : "Aucun abonnement actif sur ce compte. Réglez ci-dessous pour débloquer MultiLink.",
            }),
          ]),
    ]),

    state.user ? buildPaymentCard(false) : null,

    el("div", { class: "notice small muted" }, [
      el("strong", { text: "Astuce iPhone / iPad : " }),
      "Ouvrez cette page dans Safari → appuyez sur ",
      el("strong", { text: "Partager" }),
      " → ",
      el("strong", { text: "Sur l'écran d'accueil" }),
      " pour l'utiliser comme une application.",
    ]),

    apkUrl
      ? el("div", { class: "row-between small muted" }, [
          el("span", { text: "Vous utilisez un téléphone Android ?" }),
          el("a", {
            href: apkUrl,
            target: "_blank",
            rel: "noopener noreferrer",
            style: "color:var(--primary);font-weight:700;text-decoration:none;",
            text: "Télécharger l'APK →",
          }),
        ])
      : null,

    el("div", { class: "legal-footer row-between row-wrap" }, [
      el("div", { class: "row-wrap", style: "gap:14px;" }, [
        el("a", { href: "./privacy.html", text: "Politique de confidentialité" }),
        el("a", { href: "./terms.html", text: "Conditions générales" }),
        el("button", {
          type: "button",
          class: "link-btn",
          text: "Gérer les cookies",
          onclick: openCookieSettingsModal,
        }),
      ]),
      el("span", { class: "small muted", text: "MultiLink © 2026" }),
    ]),
  ]);
}

// ---------------------------------------------------------------------------
// Workspace Views (Unlocked ONLY when subscription.active === true)
// ---------------------------------------------------------------------------
function maskPhone(phone) {
  if (!state.workspace?.prefs?.privacyMode) return phone;
  return phone ? "•••• ••••" : "";
}

function openAccountModal(existing = null) {
  let name = existing?.name || "";
  let role = existing?.role || "Pro";
  let phone = existing?.phone || "";
  let signature = existing?.signature || "";
  let autoSig = existing?.autoSig ?? true;
  let color = existing?.color || ACCOUNT_COLORS[0];

  const form = el("div", { class: "stack-sm" });
  const nameIn = el("input", { class: "input", placeholder: "Ex: Boutique Principal", value: name });
  const roleIn = el("input", { class: "input", placeholder: "Perso, Pro, Support…", value: role });
  const phoneIn = el("input", { class: "input mono", type: "tel", placeholder: "+229…", value: phone });
  const sigIn = el("input", { class: "input", placeholder: "Ex: L'équipe MultiLink", value: signature });
  const autoCb = el("input", { type: "checkbox", checked: autoSig });

  const dotsWrap = el("div", { class: "color-dots" });
  const drawDots = () => {
    dotsWrap.replaceChildren(
      ...ACCOUNT_COLORS.map((hex) =>
        el("button", {
          type: "button",
          class: `color-dot${color === hex ? " selected" : ""}`,
          style: `background:${hex}`,
          "aria-label": `Couleur ${hex}`,
          onclick: () => {
            color = hex;
            drawDots();
          },
        })
      )
    );
  };
  drawDots();

  form.append(
    el("div", { class: "field" }, [el("label", { text: "Nom du compte" }), nameIn]),
    el("div", { class: "field" }, [el("label", { text: "Rôle / Catégorie" }), roleIn]),
    el("div", { class: "field" }, [el("label", { text: "Numéro (indicatif)" }), phoneIn]),
    el("div", { class: "field" }, [el("label", { text: "Signature automatique" }), sigIn]),
    el("label", { class: "switch-row small" }, [
      el("span", { text: "Ajouter la signature sur les messages directs" }),
      autoCb,
    ]),
    el("div", { class: "field" }, [el("label", { text: "Couleur" }), dotsWrap]),
    el("button", {
      type: "button",
      class: "btn btn-primary btn-full",
      text: "Enregistrer",
      onclick: () => {
        const cleanName = nameIn.value.trim();
        if (!cleanName) return showToast("Indiquez un nom de compte.");
        if (existing) {
          Object.assign(existing, {
            name: cleanName,
            role: roleIn.value.trim() || "Perso",
            phone: phoneIn.value.trim(),
            signature: sigIn.value.trim(),
            autoSig: autoCb.checked,
            color,
          });
        } else {
          state.workspace.accounts.push({
            id: uidGen("acc"),
            name: cleanName,
            role: roleIn.value.trim() || "Perso",
            phone: phoneIn.value.trim(),
            signature: sigIn.value.trim(),
            autoSig: autoCb.checked,
            color,
            isDefault: state.workspace.accounts.length === 0,
          });
        }
        saveWorkspace();
        closeModal();
        render();
        showToast("Compte enregistré.");
      },
    })
  );

  openModal(existing ? "Modifier le compte" : "Ajouter un compte WhatsApp", form);
}

function renderAccountsTab() {
  const ws = state.workspace;
  return el("div", { class: "stack" }, [
    el("div", { class: "row-between" }, [
      el("div", {}, [
        el("h1", { text: "Vos comptes" }),
        el("p", { class: "small muted", text: "Gestion rapide de vos profils WhatsApp & raccourcis Web" }),
      ]),
      el("button", { class: "btn btn-primary btn-sm", text: "+ Ajouter", onclick: () => openAccountModal() }),
    ]),

    el("div", { class: "notice small" }, [
      el("strong", { text: "Note navigateurs (iPhone / PC) : " }),
      "Par sécurité, WhatsApp interdit l'affichage intégré de ",
      el("code", { class: "mono", text: "web.whatsapp.com" }),
      " dans une page tierce. Pour isoler plusieurs comptes sur iPhone ou PC, utilisez les ",
      el("strong", { text: "Profils Safari / Chrome" }),
      " ou l'APK Android MultiLink.",
    ]),

    ws.accounts.length === 0
      ? el("div", { class: "card card-flat stack-sm" }, [
          el("h3", { text: "Aucun profil enregistré" }),
          el("p", {
            class: "muted small",
            text: "Ajoutez vos comptes Perso, Pro ou Boutique pour gérer vos signatures et envoyer vos messages directs en un clic.",
          }),
          el("div", { class: "row-wrap" }, [
            el("button", { class: "btn btn-primary btn-sm", text: "Créer mon premier profil", onclick: () => openAccountModal() }),
            el("a", {
              class: "btn btn-outline btn-sm",
              href: "https://web.whatsapp.com/",
              target: "_blank",
              rel: "noopener noreferrer",
              text: "Ouvrir WhatsApp Web",
            }),
          ]),
        ])
      : el(
          "div",
          { class: "stack" },
          ws.accounts.map((acc) =>
            el("div", { class: "card card-flat stack-sm" }, [
              el("div", { class: "row" }, [
                el("div", {
                  class: "avatar",
                  style: `background:${acc.color || ACCOUNT_COLORS[0]}`,
                  text: (acc.name || "?").slice(0, 2).toUpperCase(),
                }),
                el("div", { class: "grow" }, [
                  el("div", { class: "row" }, [
                    el("strong", { text: acc.name }),
                    acc.isDefault ? el("span", { class: "pill", text: "Principal" }) : null,
                  ]),
                  el("p", {
                    class: "small muted",
                    text: `${acc.role || "Perso"}${acc.phone ? " · " + maskPhone(acc.phone) : ""}`,
                  }),
                ]),
              ]),
              acc.signature && !ws.prefs.privacyMode
                ? el("p", { class: "small muted", text: `Signature : « ${acc.signature} »` })
                : null,
              el("div", { class: "row-wrap" }, [
                el("a", {
                  class: "btn btn-primary btn-sm",
                  href: "https://web.whatsapp.com/",
                  target: "_blank",
                  rel: "noopener noreferrer",
                  text: "Ouvrir WhatsApp Web",
                }),
                el("button", {
                  class: "btn btn-soft btn-sm",
                  text: "Définir principal",
                  onclick: () => {
                    ws.accounts.forEach((a) => {
                      a.isDefault = a.id === acc.id;
                    });
                    saveWorkspace();
                    render();
                  },
                }),
                el("button", { class: "btn btn-outline btn-sm", text: "Modifier", onclick: () => openAccountModal(acc) }),
                el("button", {
                  class: "btn btn-danger btn-sm",
                  text: "Supprimer",
                  onclick: () => {
                    ws.accounts = ws.accounts.filter((a) => a.id !== acc.id);
                    saveWorkspace();
                    render();
                  },
                }),
              ]),
            ])
          )
        ),
  ]);
}

function renderDirectTab() {
  const ws = state.workspace;
  const ccSelect = el(
    "select",
    { class: "select" },
    COUNTRY_CODES.map((c) =>
      el("option", { value: c.code, text: c.label, selected: c.code === ws.prefs.defaultCountryCode })
    )
  );
  const accSelect = el("select", { class: "select" }, [
    el("option", { value: "", text: "Sans signature de compte" }),
    ...ws.accounts.map((a) => el("option", { value: a.id, text: `${a.name} (${a.role})`, selected: a.isDefault })),
  ]);
  const phoneIn = el("input", { class: "input mono", type: "tel", placeholder: "Numéro sans indicatif (ex: 0197000000)" });
  const msgIn = el("textarea", { class: "textarea", placeholder: "Votre message…" });
  const sigCb = el("input", { type: "checkbox", checked: ws.prefs.globalAutoSignature });

  const openWa = () => {
    const raw = phoneIn.value.trim();
    if (raw.replace(/\D/g, "").length < 6) {
      return showToast("Saisissez un numéro de téléphone valide.");
    }
    const account = ws.accounts.find((a) => a.id === accSelect.value);
    const finalMsg = applySignature(msgIn.value, account, sigCb.checked);
    const url = buildWaMeUrl(ccSelect.value, raw, finalMsg);
    ws.directLogs.unshift({
      id: uidGen("log"),
      cc: ccSelect.value,
      phone: raw,
      preview: finalMsg.slice(0, 70),
      at: Date.now(),
    });
    ws.directLogs = ws.directLogs.slice(0, 20);
    saveWorkspace();
    window.open(url, "_blank", "noopener,noreferrer");
    render();
  };

  return el("div", { class: "stack" }, [
    el("div", {}, [
      el("h1", { text: "Message direct" }),
      el("p", { class: "small muted", text: "Envoyez un message WhatsApp sans enregistrer le numéro dans vos contacts" }),
    ]),
    el("div", { class: "card card-flat stack-sm" }, [
      el("div", { class: "grid-2" }, [
        el("div", { class: "field" }, [el("label", { text: "Indicatif pays" }), ccSelect]),
        el("div", { class: "field" }, [el("label", { text: "Compte / signature" }), accSelect]),
      ]),
      el("div", { class: "field" }, [el("label", { text: "Numéro WhatsApp" }), phoneIn]),
      el("div", { class: "field" }, [el("label", { text: "Message" }), msgIn]),
      el("label", { class: "switch-row small" }, [
        el("span", { text: "Ajouter automatiquement la signature du compte" }),
        sigCb,
      ]),
      el("div", { class: "row-wrap" }, [
        el("button", { class: "btn btn-primary", text: "Ouvrir dans WhatsApp", onclick: openWa }),
        el("button", {
          class: "btn btn-outline",
          text: "Copier le message",
          onclick: () => {
            const account = ws.accounts.find((a) => a.id === accSelect.value);
            copyText(applySignature(msgIn.value, account, sigCb.checked));
          },
        }),
      ]),
    ]),
    ws.directLogs.length
      ? el("div", { class: "card card-flat stack-sm" }, [
          el("div", { class: "row-between" }, [
            el("h3", { text: "Historique récent" }),
            el("button", {
              class: "btn btn-outline btn-sm",
              text: "Effacer",
              onclick: () => {
                ws.directLogs = [];
                saveWorkspace();
                render();
              },
            }),
          ]),
          ...ws.directLogs.map((log) =>
            el("div", { class: "row-between", style: "padding:6px 0;border-bottom:1px solid var(--border);" }, [
              el("div", { class: "grow" }, [
                el("strong", { class: "mono small", text: `${log.cc} ${maskPhone(log.phone)}` }),
                el("p", { class: "small muted", text: log.preview || "(Sans texte)" }),
              ]),
              el("a", {
                class: "btn btn-soft btn-sm",
                href: buildWaMeUrl(log.cc, log.phone, ""),
                target: "_blank",
                rel: "noopener noreferrer",
                text: "Rouvrir",
              }),
            ])
          ),
        ])
      : null,
  ]);
}

function openTemplateModal(existing = null) {
  const titleIn = el("input", { class: "input", placeholder: "Titre du modèle", value: existing?.title || "" });
  const catIn = el("input", { class: "input", placeholder: "Catégorie (Vente, Suivi…)", value: existing?.category || "Général" });
  const bodyIn = el("textarea", {
    class: "textarea",
    placeholder: "Bonjour {prenom}, merci pour votre commande {produit} ({montant})…",
  });
  bodyIn.value = existing?.body || "";

  openModal(
    existing ? "Modifier le modèle" : "Nouveau modèle rapide",
    el("div", { class: "stack-sm" }, [
      el("div", { class: "field" }, [el("label", { text: "Titre" }), titleIn]),
      el("div", { class: "field" }, [el("label", { text: "Catégorie" }), catIn]),
      el("div", { class: "field" }, [el("label", { text: "Message (variables : {prenom}, {date}, {produit}, {montant})" }), bodyIn]),
      el("button", {
        class: "btn btn-primary btn-full",
        text: "Enregistrer le modèle",
        onclick: () => {
          if (!titleIn.value.trim() || !bodyIn.value.trim()) {
            return showToast("Renseignez un titre et un message.");
          }
          if (existing) {
            existing.title = titleIn.value.trim();
            existing.category = catIn.value.trim() || "Général";
            existing.body = bodyIn.value.trim();
          } else {
            state.workspace.templates.unshift({
              id: uidGen("tpl"),
              title: titleIn.value.trim(),
              category: catIn.value.trim() || "Général",
              body: bodyIn.value.trim(),
            });
          }
          saveWorkspace();
          closeModal();
          render();
          showToast("Modèle sauvegardé.");
        },
      }),
    ])
  );
}

function openUseTemplateModal(tpl) {
  const vars = Array.from(new Set((tpl.body.match(/\{[a-zA-Z0-9_]+\}/g) || []).map((v) => v.slice(1, -1))));
  const values = {};
  const today = new Intl.DateTimeFormat("fr-FR").format(new Date());
  const previewNode = el("div", { class: "preview-box" });
  const buildText = () => {
    let out = tpl.body;
    for (const v of vars) {
      out = out.replaceAll(`{${v}}`, values[v] || (v === "date" ? today : `{${v}}`));
    }
    return out;
  };
  const updatePreview = () => {
    previewNode.textContent = buildText();
  };

  const fields = vars.map((v) => {
    const inp = el("input", {
      class: "input",
      placeholder: v === "date" ? today : `Valeur pour ${v}`,
      value: v === "date" ? today : "",
      oninput: (e) => {
        values[v] = e.target.value;
        updatePreview();
      },
    });
    if (v === "date") values[v] = today;
    return el("div", { class: "field" }, [el("label", { text: `{${v}}` }), inp]);
  });

  const phoneIn = el("input", { class: "input mono", type: "tel", placeholder: "Numéro destinataire (optionnel)" });
  updatePreview();

  openModal(
    tpl.title,
    el("div", { class: "stack-sm" }, [
      ...fields,
      el("div", { class: "field" }, [el("label", { text: "Aperçu" }), previewNode]),
      el("div", { class: "field" }, [el("label", { text: "Envoyer à (optionnel)" }), phoneIn]),
      el("div", { class: "row-wrap" }, [
        el("button", {
          class: "btn btn-primary",
          text: "Copier le texte",
          onclick: () => copyText(buildText()),
        }),
        el("button", {
          class: "btn btn-soft",
          text: "Ouvrir WhatsApp",
          onclick: () => {
            const p = phoneIn.value.trim();
            const text = buildText();
            if (p) {
              window.open(buildWaMeUrl(state.workspace.prefs.defaultCountryCode, p, text), "_blank", "noopener,noreferrer");
            } else {
              window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
            }
          },
        }),
      ]),
    ])
  );
}

function renderTemplatesTab() {
  const ws = state.workspace;
  return el("div", { class: "stack" }, [
    el("div", { class: "row-between" }, [
      el("div", {}, [
        el("h1", { text: "Réponses rapides" }),
        el("p", { class: "small muted", text: "Modèles réutilisables avec variables dynamiques" }),
      ]),
      el("button", { class: "btn btn-primary btn-sm", text: "+ Modèle", onclick: () => openTemplateModal() }),
    ]),
    ...ws.templates.map((tpl) =>
      el("div", { class: "card card-flat stack-sm" }, [
        el("div", { class: "row-between" }, [
          el("h3", { text: tpl.title }),
          el("span", { class: "pill", text: tpl.category || "Général" }),
        ]),
        el("p", { class: "small muted", text: tpl.body }),
        el("div", { class: "row-wrap" }, [
          el("button", { class: "btn btn-primary btn-sm", text: "Utiliser", onclick: () => openUseTemplateModal(tpl) }),
          el("button", { class: "btn btn-outline btn-sm", text: "Copier", onclick: () => copyText(tpl.body) }),
          el("button", { class: "btn btn-outline btn-sm", text: "Modifier", onclick: () => openTemplateModal(tpl) }),
          el("button", {
            class: "btn btn-danger btn-sm",
            text: "Supprimer",
            onclick: () => {
              ws.templates = ws.templates.filter((t) => t.id !== tpl.id);
              saveWorkspace();
              render();
            },
          }),
        ]),
      ])
    ),
  ]);
}

function renderFormatterTab() {
  const ws = state.workspace;
  const textarea = el("textarea", {
    class: "textarea",
    placeholder: "Écrivez votre message puis utilisez la barre de style WhatsApp…",
  });
  const previewContainer = el("div");
  const refreshPreview = () => {
    previewContainer.replaceChildren(renderFormattedPreview(textarea.value));
  };
  textarea.addEventListener("input", refreshPreview);
  refreshPreview();

  const wrapSelection = (before, after) => {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    const selected = val.slice(start, end) || "texte";
    textarea.value = val.slice(0, start) + before + selected + after + val.slice(end);
    textarea.focus();
    refreshPreview();
  };

  return el("div", { class: "stack" }, [
    el("div", {}, [
      el("h1", { text: "Formateur & Brouillons" }),
      el("p", { class: "small muted", text: "Prévisualisez le rendu WhatsApp en direct avant d'envoyer" }),
    ]),
    el("div", { class: "card card-flat stack-sm" }, [
      el("div", { class: "row-wrap" }, [
        el("button", { class: "chip", text: "Gras *...*", onclick: () => wrapSelection("*", "*") }),
        el("button", { class: "chip", text: "Italique _..._", onclick: () => wrapSelection("_", "_") }),
        el("button", { class: "chip", text: "Barré ~...~", onclick: () => wrapSelection("~", "~") }),
        el("button", { class: "chip", text: "Code `...`", onclick: () => wrapSelection("`", "`") }),
        el("button", { class: "chip", text: "Citation >", onclick: () => wrapSelection("> ", "") }),
      ]),
      textarea,
      el("div", { class: "field" }, [el("label", { text: "Aperçu en direct" }), previewContainer]),
      el("div", { class: "row-wrap" }, [
        el("button", { class: "btn btn-primary btn-sm", text: "Copier", onclick: () => copyText(textarea.value) }),
        el("button", {
          class: "btn btn-soft btn-sm",
          text: "Sauver en brouillon",
          onclick: () => {
            if (!textarea.value.trim()) return;
            ws.drafts.unshift({ id: uidGen("drf"), body: textarea.value.trim(), at: Date.now() });
            saveWorkspace();
            render();
            showToast("Brouillon sauvegardé.");
          },
        }),
        el("button", {
          class: "btn btn-outline btn-sm",
          text: "Envoyer via WhatsApp",
          onclick: () => {
            if (!textarea.value.trim()) return;
            window.open(`https://wa.me/?text=${encodeURIComponent(textarea.value.trim())}`, "_blank", "noopener,noreferrer");
          },
        }),
      ]),
    ]),
    ws.drafts.length
      ? el("div", { class: "card card-flat stack-sm" }, [
          el("h3", { text: "Brouillons enregistrés" }),
          ...ws.drafts.map((d) =>
            el("div", { class: "row-between", style: "border-bottom:1px solid var(--border);padding:8px 0;" }, [
              el("p", { class: "small grow", text: d.body }),
              el("div", { class: "row" }, [
                el("button", { class: "btn btn-soft btn-sm", text: "Copier", onclick: () => copyText(d.body) }),
                el("button", {
                  class: "btn btn-danger btn-sm",
                  text: "Suppr.",
                  onclick: () => {
                    ws.drafts = ws.drafts.filter((x) => x.id !== d.id);
                    saveWorkspace();
                    render();
                  },
                }),
              ]),
            ])
          ),
        ])
      : null,
  ]);
}

function renderCrmTab() {
  const ws = state.workspace;

  const openNoteModal = () => {
    const nameIn = el("input", { class: "input", placeholder: "Nom du contact / client" });
    const phoneIn = el("input", { class: "input mono", type: "tel", placeholder: "+229…" });
    const tagIn = el("input", { class: "input", placeholder: "Prospect, VIP, Relance…" });
    const noteIn = el("textarea", { class: "textarea", placeholder: "Notes de suivi, préférences, montant dû…" });
    openModal(
      "Nouvelle note contact",
      el("div", { class: "stack-sm" }, [
        nameIn,
        phoneIn,
        tagIn,
        noteIn,
        el("button", {
          class: "btn btn-primary btn-full",
          text: "Enregistrer",
          onclick: () => {
            if (!nameIn.value.trim()) return showToast("Saisissez le nom du contact.");
            ws.notes.unshift({
              id: uidGen("note"),
              name: nameIn.value.trim(),
              phone: phoneIn.value.trim(),
              tag: tagIn.value.trim() || "Client",
              note: noteIn.value.trim(),
              at: Date.now(),
            });
            saveWorkspace();
            closeModal();
            render();
            showToast("Note enregistrée.");
          },
        }),
      ])
    );
  };

  const openReminderModal = () => {
    const nameIn = el("input", { class: "input", placeholder: "Destinataire" });
    const phoneIn = el("input", { class: "input mono", type: "tel", placeholder: "Numéro WhatsApp" });
    const bodyIn = el("textarea", { class: "textarea", placeholder: "Message à préparer…" });
    const dtDefault = new Date(Date.now() + 3600000).toISOString().slice(0, 16);
    const dtIn = el("input", { class: "input", type: "datetime-local", value: dtDefault });
    openModal(
      "Nouveau rappel d'envoi",
      el("div", { class: "stack-sm" }, [
        nameIn,
        phoneIn,
        bodyIn,
        el("div", { class: "field" }, [el("label", { text: "Date et heure" }), dtIn]),
        el("button", {
          class: "btn btn-primary btn-full",
          text: "Programmer le rappel",
          onclick: () => {
            if (!bodyIn.value.trim()) return showToast("Indiquez le message du rappel.");
            ws.reminders.push({
              id: uidGen("rem"),
              recipient: nameIn.value.trim() || "Contact",
              phone: phoneIn.value.trim(),
              body: bodyIn.value.trim(),
              triggerAt: new Date(dtIn.value).getTime() || Date.now() + 3600000,
              done: false,
            });
            ws.reminders.sort((a, b) => a.triggerAt - b.triggerAt);
            saveWorkspace();
            closeModal();
            render();
            showToast("Rappel enregistré.");
          },
        }),
      ])
    );
  };

  return el("div", { class: "stack" }, [
    el("div", { class: "row-between" }, [
      el("div", {}, [
        el("h1", { text: "CRM & Rappels" }),
        el("p", { class: "small muted", text: "Notes privées clients & messages à relancer" }),
      ]),
    ]),
    el("div", { class: "card card-flat stack-sm" }, [
      el("div", { class: "row-between" }, [
        el("h3", { text: `Rappels (${ws.reminders.length})` }),
        el("button", { class: "btn btn-primary btn-sm", text: "+ Rappel", onclick: openReminderModal }),
      ]),
      ws.reminders.length === 0
        ? el("p", { class: "small muted", text: "Aucun rappel programmé." })
        : el(
            "div",
            { class: "stack-sm" },
            ws.reminders.map((r) =>
              el("div", { class: "notice stack-sm" }, [
                el("div", { class: "row-between" }, [
                  el("strong", { text: r.recipient }),
                  el("span", { class: "pill pill-amber", text: formatDate(r.triggerAt) }),
                ]),
                el("p", { class: "small", text: r.body }),
                el("div", { class: "row-wrap" }, [
                  el("a", {
                    class: "btn btn-primary btn-sm",
                    href: r.phone
                      ? buildWaMeUrl(ws.prefs.defaultCountryCode, r.phone, r.body)
                      : `https://wa.me/?text=${encodeURIComponent(r.body)}`,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    text: "Envoyer maintenant",
                  }),
                  el("button", {
                    class: "btn btn-danger btn-sm",
                    text: "Supprimer",
                    onclick: () => {
                      ws.reminders = ws.reminders.filter((x) => x.id !== r.id);
                      saveWorkspace();
                      render();
                    },
                  }),
                ]),
              ])
            )
          ),
    ]),
    el("div", { class: "card card-flat stack-sm" }, [
      el("div", { class: "row-between" }, [
        el("h3", { text: `Notes contacts (${ws.notes.length})` }),
        el("button", { class: "btn btn-soft btn-sm", text: "+ Note", onclick: openNoteModal }),
      ]),
      ws.notes.length === 0
        ? el("p", { class: "small muted", text: "Aucune note contact enregistrée." })
        : el(
            "div",
            { class: "stack-sm" },
            ws.notes.map((n) =>
              el("div", { class: "notice stack-sm" }, [
                el("div", { class: "row-between" }, [
                  el("strong", { text: n.name }),
                  el("span", { class: "pill", text: n.tag }),
                ]),
                n.phone ? el("p", { class: "small mono muted", text: maskPhone(n.phone) }) : null,
                n.note ? el("p", { class: "small", text: n.note }) : null,
                el("div", { class: "row-wrap" }, [
                  n.phone
                    ? el("a", {
                        class: "btn btn-soft btn-sm",
                        href: buildWaMeUrl(ws.prefs.defaultCountryCode, n.phone, ""),
                        target: "_blank",
                        rel: "noopener noreferrer",
                        text: "Ouvrir WhatsApp",
                      })
                    : null,
                  el("button", {
                    class: "btn btn-danger btn-sm",
                    text: "Supprimer",
                    onclick: () => {
                      ws.notes = ws.notes.filter((x) => x.id !== n.id);
                      saveWorkspace();
                      render();
                    },
                  }),
                ]),
              ])
            )
          ),
    ]),
  ]);
}

function renderSettingsTab() {
  const ws = state.workspace;
  const priceLabel = formatPrice(state.config.amount, state.config.currency);
  const apkUrl = safeExternalUrl(state.config.androidApkUrl);

  const ccSelect = el(
    "select",
    {
      class: "select",
      onchange: (e) => {
        ws.prefs.defaultCountryCode = e.target.value;
        saveWorkspace();
      },
    },
    COUNTRY_CODES.map((c) =>
      el("option", { value: c.code, text: c.label, selected: c.code === ws.prefs.defaultCountryCode })
    )
  );

  return el("div", { class: "stack" }, [
    el("h1", { text: "Réglages" }),
    el("div", { class: "card card-flat stack-sm" }, [
      el("div", { class: "row-between" }, [
        el("h3", { text: "Abonnement MultiLink" }),
        el("span", { class: "pill", text: "ACTIF" }),
      ]),
      el("p", {
        class: "small muted",
        text: `${priceLabel} / mois · Valable encore ${state.subscription.daysRemaining} jour(s) (jusqu'au ${formatDate(state.subscription.expiresAtMillis)}).`,
      }),
      el("p", { class: "small muted", text: `Compte Google : ${state.user?.email || state.user?.uid}` }),
      el("div", { class: "row-wrap" }, [
        el("button", {
          class: "btn btn-primary btn-sm",
          text: `Prolonger (+${state.config.durationDays} jours)`,
          onclick: () => {
            state.showRenewModal = !state.showRenewModal;
            render();
          },
        }),
        el("button", { class: "btn btn-outline btn-sm", text: "Déconnexion", onclick: handleSignOut }),
      ]),
    ]),
    state.showRenewModal ? buildPaymentCard(true) : null,
    el("div", { class: "card card-flat stack-sm" }, [
      el("h3", { text: "Préférences" }),
      el("label", { class: "switch-row small" }, [
        el("span", { text: "Mode sombre" }),
        el("input", {
          type: "checkbox",
          checked: ws.prefs.theme === "dark",
          onchange: (e) => {
            ws.prefs.theme = e.target.checked ? "dark" : "light";
            saveWorkspace();
          },
        }),
      ]),
      el("label", { class: "switch-row small" }, [
        el("span", { text: "Mode discret (masque les numéros)" }),
        el("input", {
          type: "checkbox",
          checked: ws.prefs.privacyMode,
          onchange: (e) => {
            ws.prefs.privacyMode = e.target.checked;
            saveWorkspace();
            render();
          },
        }),
      ]),
      el("label", { class: "switch-row small" }, [
        el("span", { text: "Signature automatique globale" }),
        el("input", {
          type: "checkbox",
          checked: ws.prefs.globalAutoSignature,
          onchange: (e) => {
            ws.prefs.globalAutoSignature = e.target.checked;
            saveWorkspace();
          },
        }),
      ]),
      el("div", { class: "field" }, [el("label", { text: "Indicatif pays par défaut" }), ccSelect]),
      el("div", { class: "row-wrap" }, [
        el("button", {
          class: "btn btn-outline btn-sm",
          text: "Exporter modèles JSON",
          onclick: () => copyText(JSON.stringify(ws.templates, null, 2)),
        }),
        !isStandaloneMode()
          ? el("button", {
              type: "button",
              class: "btn btn-primary btn-sm",
              text: "Installer l'application (PWA)",
              onclick: openInstallPrompt,
            })
          : null,
        apkUrl
          ? el("a", {
              class: "btn btn-soft btn-sm",
              href: apkUrl,
              target: "_blank",
              rel: "noopener noreferrer",
              text: "Télécharger APK Android",
            })
          : null,
      ]),
    ]),
    el("div", { class: "card card-flat stack-sm" }, [
      el("h3", { text: "Informations légales & Cookies" }),
      el("p", {
        class: "small muted",
        text: "Consultez nos engagements sur la vie privée ou ajustez votre consentement au stockage local.",
      }),
      el("div", { class: "row-wrap" }, [
        el("a", {
          class: "btn btn-outline btn-sm",
          href: "./privacy.html",
          text: "Politique de confidentialité",
        }),
        el("a", {
          class: "btn btn-outline btn-sm",
          href: "./terms.html",
          text: "Conditions générales",
        }),
        el("button", {
          type: "button",
          class: "btn btn-soft btn-sm",
          text: "Préférences cookies",
          onclick: openCookieSettingsModal,
        }),
      ]),
    ]),
  ]);
}

const TABS = [
  { id: "accounts", label: "Comptes", icon: "◉" },
  { id: "direct", label: "Direct", icon: "➤" },
  { id: "templates", label: "Modèles", icon: "⚡" },
  { id: "formatter", label: "Format", icon: "Aa" },
  { id: "crm", label: "CRM", icon: "★" },
  { id: "settings", label: "Réglages", icon: "⚙" },
];

function renderWorkspace() {
  const navItemsMobile = TABS.filter((t) => t.id !== "formatter");
  let content;
  switch (state.tab) {
    case "direct":
      content = renderDirectTab();
      break;
    case "templates":
      content = renderTemplatesTab();
      break;
    case "formatter":
      content = renderFormatterTab();
      break;
    case "crm":
      content = renderCrmTab();
      break;
    case "settings":
      content = renderSettingsTab();
      break;
    default:
      content = renderAccountsTab();
      break;
  }

  return el("div", { class: "app-shell" }, [
    el("aside", { class: "sidebar" }, [
      el("div", { class: "row" }, [
        el("div", { class: "brand-mark", text: "M" }),
        el("div", {}, [
          el("strong", { text: "MultiLink" }),
          el("p", { class: "small muted", text: `${state.subscription.daysRemaining} j restants` }),
        ]),
      ]),
      el(
        "nav",
        { class: "sidebar-nav" },
        TABS.map((t) =>
          el("button", {
            class: `side-btn${state.tab === t.id ? " active" : ""}`,
            onclick: () => {
              state.tab = t.id;
              render();
            },
          }, [el("span", { text: t.icon }), el("span", { text: t.label })])
        )
      ),
      el("button", { class: "btn btn-outline btn-sm btn-full", text: "Déconnexion", onclick: handleSignOut }),
    ]),
    el("main", { class: "main-area" }, [
      el("div", { class: "topbar" }, [
        el("span", { class: "pill", text: `Abonnement actif · ${state.subscription.daysRemaining} j` }),
        el("button", {
          class: "btn btn-outline btn-sm",
          text: state.tab === "formatter" ? "Retour" : "Formateur",
          onclick: () => {
            state.tab = state.tab === "formatter" ? "accounts" : "formatter";
            render();
          },
        }),
      ]),
      content,
    ]),
    el(
      "nav",
      { class: "bottom-nav" },
      navItemsMobile.map((t) =>
        el("button", {
          class: `nav-btn${state.tab === t.id ? " active" : ""}`,
          onclick: () => {
            state.tab = t.id;
            render();
          },
        }, [el("span", { class: "nav-ico", text: t.icon }), el("span", { text: t.label })])
      )
    ),
  ]);
}

function render() {
  const root = document.getElementById("app");
  if (!root) return;
  if (!state.ready) {
    root.replaceChildren(
      el("div", { class: "loading-screen" }, [
        el("div", { class: "brand-mark", text: "M" }),
        el("div", { class: "spinner" }),
        el("p", { class: "muted", text: "Chargement de MultiLink…" }),
      ])
    );
    return;
  }
  if (state.bootError) {
    root.replaceChildren(
      el("div", { class: "paywall-shell" }, [
        el("div", { class: "card stack-sm" }, [
          el("h2", { text: "Impossible d'initialiser MultiLink Web" }),
          el("p", { class: "muted small", text: state.bootError }),
          el("button", { class: "btn btn-primary", text: "Réessayer", onclick: () => location.reload() }),
        ]),
      ])
    );
    return;
  }
  if (!state.user || !state.subscription.active) {
    root.replaceChildren(renderPaywall());
    return;
  }
  root.replaceChildren(renderWorkspace());
}

function isStandaloneMode() {
  try {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  } catch {
    return false;
  }
}

function isIosDevice() {
  const ua = String(navigator.userAgent || "").toLowerCase();
  const isTouchMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || isTouchMac;
}

function openInstallPrompt() {
  state.installDismissed = false;
  state.showInstallPrompt = true;
  renderInstallOverlay();
}

function dismissInstallPrompt() {
  state.showInstallPrompt = false;
  state.installDismissed = true;
  try {
    sessionStorage.setItem("multilink_install_dismissed", "1");
  } catch {}
  renderInstallOverlay();
}

async function triggerNativeInstall() {
  const promptEvent = state.deferredInstallPrompt;
  if (!promptEvent) return;
  try {
    promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    state.deferredInstallPrompt = null;
    if (choice && choice.outcome === "accepted") {
      state.showInstallPrompt = false;
      state.installDismissed = true;
      showToast("Installation de MultiLink lancée !");
    }
  } catch {
    showToast("Utilisez le menu de votre navigateur → Installer l'application.");
  }
  renderInstallOverlay();
}

function renderInstallOverlay() {
  const root = document.getElementById("install-root");
  if (!root) return;
  if (isStandaloneMode() || !state.showInstallPrompt) {
    root.replaceChildren();
    return;
  }

  const ios = isIosDevice();
  const hasNativePrompt = Boolean(state.deferredInstallPrompt);

  const instructions = hasNativePrompt
    ? el("p", {
        class: "small muted",
        text: "Ajoutez MultiLink sur votre écran d'accueil pour l'ouvrir en plein écran comme une vraie application.",
      })
    : ios
      ? el("div", { class: "stack-sm" }, [
          el("div", { class: "install-step" }, [
            el("span", { class: "install-step-num", text: "1" }),
            el("span", {}, [
              "Appuyez sur le bouton ",
              el("strong", { text: "Partager" }),
              " (carré avec flèche ↑) dans Safari.",
            ]),
          ]),
          el("div", { class: "install-step" }, [
            el("span", { class: "install-step-num", text: "2" }),
            el("span", {}, [
              "Choisissez ",
              el("strong", { text: "Sur l'écran d'accueil" }),
              ".",
            ]),
          ]),
          el("div", { class: "install-step" }, [
            el("span", { class: "install-step-num", text: "3" }),
            el("span", {}, [
              "Appuyez sur ",
              el("strong", { text: "Ajouter" }),
              " en haut à droite.",
            ]),
          ]),
        ])
      : el("div", { class: "stack-sm" }, [
          el("div", { class: "install-step" }, [
            el("span", { class: "install-step-num", text: "1" }),
            el("span", {}, [
              "Ouvrez le ",
              el("strong", { text: "menu de votre navigateur" }),
              " (⋮ ou icône dans la barre d'adresse).",
            ]),
          ]),
          el("div", { class: "install-step" }, [
            el("span", { class: "install-step-num", text: "2" }),
            el("span", {}, [
              "Appuyez sur ",
              el("strong", { text: "Installer l'application" }),
              " ou ",
              el("strong", { text: "Ajouter à l'écran d'accueil" }),
              ".",
            ]),
          ]),
        ]);

  const backdrop = el("div", {
    class: "install-backdrop",
    role: "dialog",
    "aria-modal": "true",
    "aria-label": "Installer MultiLink",
    onclick: (e) => {
      if (e.target === backdrop) dismissInstallPrompt();
    },
  });

  const card = el("div", { class: "install-card stack" }, [
    el("div", { class: "row" }, [
      el("img", {
        class: "install-icon",
        src: "./icon-192.png",
        alt: "Icône MultiLink",
      }),
      el("div", { class: "grow" }, [
        el("h2", { text: "Installer MultiLink" }),
        el("p", { class: "small muted", text: "Accès rapide en plein écran sur votre téléphone" }),
      ]),
    ]),
    instructions,
    el("div", { class: "stack-sm" }, [
      hasNativePrompt
        ? el("button", {
            type: "button",
            class: "btn btn-primary btn-full",
            text: "Installer l'application maintenant",
            onclick: triggerNativeInstall,
          })
        : el("button", {
            type: "button",
            class: "btn btn-primary btn-full",
            text: "J'ai compris",
            onclick: dismissInstallPrompt,
          }),
      hasNativePrompt
        ? el("button", {
            type: "button",
            class: "btn btn-outline btn-full",
            text: "Plus tard",
            onclick: dismissInstallPrompt,
          })
        : null,
    ]),
  ]);

  backdrop.appendChild(card);
  root.replaceChildren(backdrop);
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.deferredInstallPrompt = event;
  if (!isStandaloneMode() && !state.installDismissed) {
    state.showInstallPrompt = true;
  }
  renderInstallOverlay();
});

window.addEventListener("appinstalled", () => {
  state.deferredInstallPrompt = null;
  state.showInstallPrompt = false;
  state.installDismissed = true;
  renderInstallOverlay();
  showToast("MultiLink a été installé sur votre appareil !");
});

const COOKIE_STORAGE_KEY = "multilink_cookie_consent_v1";

function getCookieConsent() {
  try {
    const raw = localStorage.getItem(COOKIE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setCookieConsent(choice) {
  try {
    localStorage.setItem(
      COOKIE_STORAGE_KEY,
      JSON.stringify({ choice, updatedAt: Date.now() })
    );
  } catch {}
  renderCookieBanner();
  showToast(
    choice === "all"
      ? "Préférences cookies enregistrées (tout accepté)."
      : "Préférences cookies enregistrées (essentiels uniquement)."
  );
}

function openCookieSettingsModal() {
  const current = getCookieConsent();
  const statusText = current
    ? `Choix actuel : ${current.choice === "all" ? "Tout accepté" : "Essentiels uniquement"}`
    : "Aucun choix enregistré pour le moment.";

  openModal(
    "Préférences de cookies",
    el("div", { class: "stack-sm" }, [
      el("p", {
        class: "small muted",
        text: "MultiLink utilise des cookies techniques et le stockage local (Firebase/Google Auth, cache hors ligne, modèles rapides et notes CRM sur votre appareil).",
      }),
      el("div", { class: "notice small", text: statusText }),
      el("div", { class: "row-wrap" }, [
        el("button", {
          type: "button",
          class: "btn btn-outline btn-sm",
          text: "Essentiels uniquement",
          onclick: () => {
            setCookieConsent("essential");
            closeModal();
          },
        }),
        el("button", {
          type: "button",
          class: "btn btn-primary btn-sm",
          text: "Tout accepter",
          onclick: () => {
            setCookieConsent("all");
            closeModal();
          },
        }),
      ]),
      el("a", {
        class: "small",
        href: "./privacy.html",
        style: "color:var(--primary);font-weight:700;text-decoration:none;",
        text: "Lire la politique de confidentialité →",
      }),
    ])
  );
}

function renderCookieBanner() {
  const root = document.getElementById("cookie-root");
  if (!root) return;
  if (getCookieConsent()) {
    root.replaceChildren();
    return;
  }

  root.replaceChildren(
    el("div", { class: "cookie-banner", role: "region", "aria-label": "Consentement aux cookies" }, [
      el("div", { class: "cookie-card stack-sm" }, [
        el("div", { class: "row-between row-wrap" }, [
          el("strong", { text: "Cookies et stockage local" }),
          el("a", {
            href: "./privacy.html",
            class: "small",
            style: "color:var(--primary);font-weight:700;text-decoration:none;",
            text: "Politique de confidentialité",
          }),
        ]),
        el("p", {
          class: "small muted",
          text: "MultiLink utilise des cookies nécessaires à la connexion Google/Firebase ainsi que le stockage local pour conserver vos comptes, modèles rapides et notes sur cet appareil.",
        }),
        el("div", { class: "row-wrap" }, [
          el("button", {
            type: "button",
            class: "btn btn-outline btn-sm",
            text: "Essentiels uniquement",
            onclick: () => setCookieConsent("essential"),
          }),
          el("button", {
            type: "button",
            class: "btn btn-primary btn-sm",
            text: "Tout accepter",
            onclick: () => setCookieConsent("all"),
          }),
        ]),
      ]),
    ])
  );
}

async function boot() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  renderCookieBanner();
  // Prompt immediately on page open if not already installed as standalone app
  if (!isStandaloneMode() && !state.installDismissed) {
    state.showInstallPrompt = true;
    renderInstallOverlay();
  }
  try {
    const fb = state.config.firebase;
    if (!fb?.apiKey || !fb?.projectId) {
      throw new Error("Configuration Firebase Web absente dans config.js.");
    }
    const firebaseConfig = {
      apiKey: fb.apiKey,
      authDomain: fb.authDomain,
      projectId: fb.projectId,
      storageBucket: fb.storageBucket,
      messagingSenderId: fb.messagingSenderId,
    };
    if (fb.appId) firebaseConfig.appId = fb.appId;

    const app = initializeApp(firebaseConfig);
    state.auth = getAuth(app);
    state.db = fb.databaseId && fb.databaseId !== "(default)"
      ? getFirestore(app, fb.databaseId)
      : getFirestore(app);

    await getRedirectResult(state.auth).catch(() => {});

    onAuthStateChanged(state.auth, async (user) => {
      state.user = user;
      if (user) {
        state.workspace = loadWorkspace(user.uid);
        applyTheme();
        syncUserProfile(user);
        attachSubscriptionListener(user.uid);
      } else {
        if (state.subUnsub) {
          state.subUnsub();
          state.subUnsub = null;
        }
        state.workspace = null;
        state.subscription = {
          status: "INACTIVE",
          active: false,
          planId: "none",
          expiresAtMillis: 0,
          daysRemaining: 0,
        };
      }
      state.ready = true;
      render();
    });
  } catch (err) {
    state.bootError = err?.message || "Erreur réseau lors du chargement.";
    state.ready = true;
    render();
  }
}

boot();
