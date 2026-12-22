// Public Firebase Web App configuration (NO secrets belong here!).
// Security is enforced server-side by Firestore Security Rules (see firestore.rules.example),
// Firebase Auth Authorized Domains (only https://fernandorubbo.github.io), and API key referrer restrictions.
//
// Injected at build time via VITE_FIREBASE_* env vars (GitHub Actions repository variables)
// so forks/local builds stay 100% local (cloud sync button stays hidden) and no API key string lives in git.
export const FIREBASE_CONFIG = {
  apiKey: String((import.meta.env && import.meta.env.VITE_FIREBASE_API_KEY) || '').trim(),
  authDomain: String((import.meta.env && import.meta.env.VITE_FIREBASE_AUTH_DOMAIN) || '').trim(),
  projectId: String((import.meta.env && import.meta.env.VITE_FIREBASE_PROJECT_ID) || '').trim(),
  appId: String((import.meta.env && import.meta.env.VITE_FIREBASE_APP_ID) || '').trim(),
};

export function isFirebaseConfigured() {
  return Boolean(
    FIREBASE_CONFIG.apiKey
    && FIREBASE_CONFIG.authDomain
    && FIREBASE_CONFIG.projectId
    && FIREBASE_CONFIG.appId
  );
}
