import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import admin from "firebase-admin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");

const PORT = Number(process.env.PORT || 8787);
const SASPAY_API_KEY = (process.env.SASPAY_API_KEY || "").trim();
const SASPAY_WEBHOOK_SECRET = (process.env.SASPAY_WEBHOOK_SECRET || "").trim();
const SASPAY_API_BASE_URL = (
  process.env.SASPAY_API_BASE_URL || "https://api.saspay.me/api/v1"
).replace(/\/+$/, "");
const MONTHLY_PRICE_AMOUNT = (process.env.MONTHLY_PRICE_AMOUNT || "12000.00").trim();
const MONTHLY_PRICE_CURRENCY = (process.env.MONTHLY_PRICE_CURRENCY || "XOF").trim().toUpperCase();
const MONTHLY_DURATION_DAYS = Math.max(1, Number(process.env.MONTHLY_DURATION_DAYS || 30));
const FIREBASE_DATABASE_ID = (
  process.env.FIREBASE_DATABASE_ID || "ai-studio-android-multilin-238bd93b-6cba-4d7b-a004-4d01fb6c7193"
).trim();
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// Public Firebase Web client config (non-secret by design; required for Web/iOS Google Sign-In & Firestore)
const FIREBASE_WEB_CONFIG = {
  apiKey: (process.env.FIREBASE_WEB_API_KEY || "AIzaSyDoYgxBMITwVHSGPEY-_ure4fojPg9vEuI").trim(),
  authDomain: (process.env.FIREBASE_WEB_AUTH_DOMAIN || "afroface-a2a9b.firebaseapp.com").trim(),
  projectId: (process.env.FIREBASE_PROJECT_ID || "afroface-a2a9b").trim(),
  storageBucket: (process.env.FIREBASE_STORAGE_BUCKET || "afroface-a2a9b.firebasestorage.app").trim(),
  messagingSenderId: (process.env.FIREBASE_MESSAGING_SENDER_ID || "644226396120").trim(),
  appId: (process.env.FIREBASE_WEB_APP_ID || "").trim(),
  databaseId: FIREBASE_DATABASE_ID,
};
const ANDROID_APK_URL = (
  process.env.ANDROID_APK_URL ||
  "https://github.com/VOTRE_PSEUDO/MultiLink/releases/latest/download/MultiLink.apk"
).trim();

// Supported SasPay Mobile Money network allowlist
const SUPPORTED_NETWORKS = [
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
];
const NETWORK_MAP = new Map(SUPPORTED_NETWORKS.map((n) => [n.code, n]));

// Initialize Firebase Admin SDK
if (!admin.apps.length) {
  const saRaw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (saRaw) {
    const credential = admin.credential.cert(JSON.parse(saRaw));
    admin.initializeApp({ credential });
  } else {
    admin.initializeApp();
  }
}

const db = admin.firestore();
if (FIREBASE_DATABASE_ID && FIREBASE_DATABASE_ID !== "(default)") {
  db.settings({ databaseId: FIREBASE_DATABASE_ID });
}

const app = express();
app.disable("x-powered-by");

// Restrictive CORS for optional web dashboard calls (mobile apps don't require wildcard CORS)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});

// Verify Firebase ID token on all authenticated routes
async function requireFirebaseAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Authentification Google requise." });
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return res.status(401).json({ error: "Jeton manquant." });
    }
    const decoded = await admin.auth().verifyIdToken(idToken);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || "",
      name: decoded.name || "",
    };
    next();
  } catch (err) {
    console.warn("[Auth] Invalid ID token:", err?.message || err);
    return res.status(401).json({ error: "Session invalide ou expirée." });
  }
}

// Verify SasPay HMAC-SHA256 webhook signature (timestamp tolerance: 300s)
function verifySasPaySignature(rawBodyBuffer, timestampHeader, signatureHeader) {
  if (!SASPAY_WEBHOOK_SECRET) return false;
  if (!timestampHeader || !signatureHeader) return false;

  const tsNum = Number(timestampHeader);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) return false;

  const signedPayload = `${timestampHeader}.${rawBodyBuffer.toString("utf8")}`;
  const expectedHex = crypto
    .createHmac("sha256", SASPAY_WEBHOOK_SECRET)
    .update(signedPayload, "utf8")
    .digest("hex");

  const received = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  if (received.length !== expectedHex.length) return false;

  return crypto.timingSafeEqual(
    Buffer.from(expectedHex, "utf8"),
    Buffer.from(received, "utf8")
  );
}

// Re-verify transaction directly against SasPay API before granting access
async function fetchSasPayVerification(paymentId) {
  if (!SASPAY_API_KEY) {
    throw new Error("SASPAY_API_KEY non configurée sur le serveur.");
  }
  const safeId = encodeURIComponent(String(paymentId));
  const resp = await fetch(`${SASPAY_API_BASE_URL}/payments/${safeId}/verify/`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${SASPAY_API_KEY}`,
      Accept: "application/json",
    },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(`SasPay verify HTTP ${resp.status}`);
  }
  return data;
}

// Activate/extend subscription atomically and idempotently in Firestore
async function activateSubscriptionIfPaid({ paymentId, uid, network, verifiedData }) {
  const rawStatus = String(
    verifiedData?.status ||
      verifiedData?.data?.status ||
      verifiedData?.payment_status ||
      ""
  ).toUpperCase();

  if (rawStatus !== "SUCCESS" && rawStatus !== "SUCCEEDED" && rawStatus !== "COMPLETED" && rawStatus !== "PAID") {
    return { activated: false, status: rawStatus || "PENDING" };
  }

  const paidAmountStr = String(
    verifiedData?.amount ?? verifiedData?.data?.amount ?? ""
  ).trim();
  const paidAmountNum = Number(paidAmountStr);
  const expectedAmountNum = Number(MONTHLY_PRICE_AMOUNT);
  if (!Number.isFinite(paidAmountNum) || paidAmountNum + 0.001 < expectedAmountNum) {
    console.warn("[Webhook] Underpayment rejected:", { paymentId, paidAmountStr, MONTHLY_PRICE_AMOUNT });
    return { activated: false, status: "AMOUNT_MISMATCH" };
  }

  const eventRef = db.collection("payment_events").doc(String(paymentId));
  const subRef = db.collection("subscriptions").doc(uid);

  const result = await db.runTransaction(async (tx) => {
    const eventSnap = await tx.get(eventRef);
    const subSnap = await tx.get(subRef);

    if (eventSnap.exists && eventSnap.data()?.status === "SUCCESS") {
      return { activated: true, alreadyProcessed: true, status: "ACTIVE" };
    }

    const nowMs = Date.now();
    const existingExpires = subSnap.exists ? subSnap.data()?.expiresAt?.toMillis?.() || 0 : 0;
    const baseMs = Math.max(nowMs, existingExpires);
    const newExpiresAt = admin.firestore.Timestamp.fromMillis(
      baseMs + MONTHLY_DURATION_DAYS * 24 * 60 * 60 * 1000
    );

    tx.set(
      eventRef,
      {
        paymentId: String(paymentId),
        userId: uid,
        status: "SUCCESS",
        amount: MONTHLY_PRICE_AMOUNT,
        currency: MONTHLY_PRICE_CURRENCY,
        network: network || eventSnap.data()?.network || "",
        processedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(
      subRef,
      {
        userId: uid,
        status: "ACTIVE",
        planId: "monthly_pro",
        expiresAt: newExpiresAt,
        lastPaymentId: String(paymentId),
        currency: MONTHLY_PRICE_CURRENCY,
        network: network || eventSnap.data()?.network || "",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return {
      activated: true,
      alreadyProcessed: false,
      status: "ACTIVE",
      expiresAtMillis: newExpiresAt.toMillis(),
    };
  });

  return result;
}

// ---------------------------------------------------------------------------
// 1. Webhook route MUST mount BEFORE express.json() to preserve rawBody bytes
// ---------------------------------------------------------------------------
app.post(
  "/api/webhooks/saspay",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req, res) => {
    try {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
      const timestamp = String(req.headers["x-webhook-timestamp"] || "");
      const signature = String(req.headers["x-webhook-signature"] || "");

      if (!verifySasPaySignature(rawBody, timestamp, signature)) {
        return res.status(401).json({ error: "Signature webhook invalide." });
      }

      const payload = JSON.parse(rawBody.toString("utf8"));
      const eventType = String(payload?.event || payload?.type || "").toLowerCase();

      if (eventType === "webhook.test") {
        return res.json({ ok: true, message: "Test webhook reçu." });
      }

      const paymentId = String(
        payload?.data?.id || payload?.data?.payment_id || payload?.payment_id || ""
      ).trim();

      if (!paymentId) {
        return res.status(400).json({ error: "payment_id absent." });
      }

      const eventRef = db.collection("payment_events").doc(paymentId);
      const eventSnap = await eventRef.get();
      if (!eventSnap.exists) {
        return res.status(200).json({ ok: true, ignored: "unknown_payment" });
      }

      const uid = eventSnap.data().userId;
      const network = eventSnap.data().network || "";

      if (eventType === "transaction.failed" || eventType === "transaction.cancelled") {
        await eventRef.set(
          {
            status: eventType === "transaction.failed" ? "FAILED" : "CANCELLED",
            processedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return res.json({ ok: true, recorded: eventType });
      }

      if (eventType === "transaction.success") {
        const verifiedData = await fetchSasPayVerification(paymentId);
        const activation = await activateSubscriptionIfPaid({
          paymentId,
          uid,
          network,
          verifiedData,
        });
        return res.json({ ok: true, ...activation });
      }

      return res.json({ ok: true, ignored: eventType });
    } catch (err) {
      console.error("[Webhook] Error:", err?.message || err);
      return res.status(500).json({ error: "Erreur traitement webhook." });
    }
  }
);

// Parse JSON for all standard API routes
app.use(express.json({ limit: "256kb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "multilink-saspay-backend" });
});

app.get("/api/config", (_req, res) => {
  res.json({
    planId: "monthly_pro",
    amount: MONTHLY_PRICE_AMOUNT,
    currency: MONTHLY_PRICE_CURRENCY,
    durationDays: MONTHLY_DURATION_DAYS,
    configured: Boolean(SASPAY_API_KEY && SASPAY_WEBHOOK_SECRET),
    networks: SUPPORTED_NETWORKS,
    firebase: FIREBASE_WEB_CONFIG,
    androidApkUrl: ANDROID_APK_URL,
  });
});

// Authenticated: get verified subscription status
app.get("/api/subscriptions/me", requireFirebaseAuth, async (req, res) => {
  try {
    const snap = await db.collection("subscriptions").doc(req.user.uid).get();
    if (!snap.exists) {
      return res.json({
        status: "INACTIVE",
        active: false,
        planId: "none",
        expiresAtMillis: 0,
        daysRemaining: 0,
      });
    }
    const data = snap.data();
    const expiresAtMillis = data?.expiresAt?.toMillis?.() || 0;
    const active = data?.status === "ACTIVE" && expiresAtMillis > Date.now();
    const daysRemaining = active
      ? Math.max(1, Math.ceil((expiresAtMillis - Date.now()) / (24 * 60 * 60 * 1000)))
      : 0;

    return res.json({
      status: active ? "ACTIVE" : expiresAtMillis > 0 ? "EXPIRED" : data?.status || "INACTIVE",
      active,
      planId: active ? data?.planId || "monthly_pro" : "none",
      expiresAtMillis,
      daysRemaining,
      lastPaymentId: data?.lastPaymentId || "",
      currency: data?.currency || MONTHLY_PRICE_CURRENCY,
    });
  } catch (err) {
    console.error("[Subscriptions/me] Error:", err?.message || err);
    return res.status(500).json({ error: "Impossible de charger l'abonnement." });
  }
});

// Authenticated: initiate real SasPay Softpay / Mobile Money monthly payment
app.post("/api/subscriptions/checkout", requireFirebaseAuth, async (req, res) => {
  try {
    if (!SASPAY_API_KEY) {
      return res.status(503).json({
        error: "SasPay n'est pas encore configuré sur le serveur (SASPAY_API_KEY manquante).",
      });
    }

    const network = String(req.body?.network || "").trim().toLowerCase();
    const phone = String(req.body?.phone || "").trim().replace(/[^\d+]/g, "");
    const firstName = String(req.body?.firstName || req.user.name || "Client").trim().slice(0, 60);
    const lastName = String(req.body?.lastName || "MultiLink").trim().slice(0, 60);

    const netInfo = NETWORK_MAP.get(network);
    if (!netInfo) {
      return res.status(400).json({ error: "Réseau Mobile Money non pris en charge." });
    }
    if (!/^\+?\d{8,15}$/.test(phone)) {
      return res.status(400).json({ error: "Numéro de téléphone invalide." });
    }

    const idempotencyKey = crypto.randomUUID();
    const payload = {
      amount: MONTHLY_PRICE_AMOUNT,
      currency: MONTHLY_PRICE_CURRENCY,
      country: netInfo.country,
      network: netInfo.code,
      description: `Abonnement MultiLink Pro (${MONTHLY_DURATION_DAYS} jours)`,
      customer: {
        email: req.user.email || `${req.user.uid}@users.multilink.app`,
        first_name: firstName,
        last_name: lastName,
        phone: phone.startsWith("+") ? phone : `+${phone}`,
      },
      metadata: {
        user_id: req.user.uid,
        plan_id: "monthly_pro",
      },
    };

    const sasResp = await fetch(`${SASPAY_API_BASE_URL}/payments/softpay/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SASPAY_API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(payload),
    });

    const sasData = await sasResp.json().catch(() => ({}));
    if (!sasResp.ok) {
      console.warn("[Checkout] SasPay rejected:", sasResp.status, sasData);
      return res.status(502).json({
        error: sasData?.message || sasData?.detail || "Échec d'initiation du paiement SasPay.",
      });
    }

    const paymentId = String(
      sasData?.id || sasData?.data?.id || sasData?.payment_id || idempotencyKey
    );
    const checkoutUrl = String(
      sasData?.checkout_url || sasData?.payment_url || sasData?.data?.checkout_url || ""
    );
    const instructions = String(
      sasData?.message ||
        sasData?.data?.instructions ||
        "Validez la demande Mobile Money sur votre téléphone, puis revenez dans MultiLink."
    );

    // Record pending transaction bound strictly to verified Firebase UID
    await db.collection("payment_events").doc(paymentId).set({
      paymentId,
      userId: req.user.uid,
      status: "PENDING",
      amount: MONTHLY_PRICE_AMOUNT,
      currency: MONTHLY_PRICE_CURRENCY,
      network: netInfo.code,
      idempotencyKey,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Surface pending state without granting Pro access
    const subRef = db.collection("subscriptions").doc(req.user.uid);
    const subSnap = await subRef.get();
    const isCurrentlyActive =
      subSnap.exists &&
      subSnap.data()?.status === "ACTIVE" &&
      (subSnap.data()?.expiresAt?.toMillis?.() || 0) > Date.now();

    if (!isCurrentlyActive) {
      await subRef.set(
        {
          userId: req.user.uid,
          status: "PENDING",
          planId: "monthly_pro",
          lastPaymentId: paymentId,
          currency: MONTHLY_PRICE_CURRENCY,
          network: netInfo.code,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    return res.status(201).json({
      paymentId,
      status: "PENDING",
      amount: MONTHLY_PRICE_AMOUNT,
      currency: MONTHLY_PRICE_CURRENCY,
      checkoutUrl,
      instructions,
    });
  } catch (err) {
    console.error("[Checkout] Error:", err?.message || err);
    return res.status(500).json({ error: "Erreur serveur lors du paiement." });
  }
});

// Authenticated: force server-side re-verification of user's own pending payment
app.post("/api/subscriptions/verify", requireFirebaseAuth, async (req, res) => {
  try {
    const paymentId = String(req.body?.paymentId || "").trim();
    if (!paymentId || !/^[a-zA-Z0-9_-]{4,128}$/.test(paymentId)) {
      return res.status(400).json({ error: "Identifiant de paiement invalide." });
    }

    const eventRef = db.collection("payment_events").doc(paymentId);
    const eventSnap = await eventRef.get();
    if (!eventSnap.exists) {
      return res.status(404).json({ error: "Transaction introuvable." });
    }
    if (eventSnap.data().userId !== req.user.uid) {
      return res.status(403).json({ error: "Accès refusé à cette transaction." });
    }

    const verifiedData = await fetchSasPayVerification(paymentId);
    const activation = await activateSubscriptionIfPaid({
      paymentId,
      uid: req.user.uid,
      network: eventSnap.data().network || "",
      verifiedData,
    });

    return res.json({ ok: true, ...activation });
  } catch (err) {
    console.error("[Verify] Error:", err?.message || err);
    return res.status(502).json({ error: "Vérification SasPay indisponible pour le moment." });
  }
});

// Serve MultiLink Web App (PWA for iPhone, iPad, Android browser, Desktop) on the same origin
app.use(
  express.static(PUBLIC_DIR, {
    index: "index.html",
    setHeaders(res, filePath) {
      if (filePath.endsWith("sw.js") || filePath.endsWith("index.html")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

// SPA fallback for non-API GET routes only
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/") || req.path === "/health") {
    return next();
  }
  return res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(PORT, () => {
  console.log(`MultiLink SasPay backend + Web PWA running on :${PORT}`);
});
