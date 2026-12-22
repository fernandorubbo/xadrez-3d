// Public Firebase Web App configuration (NO secrets belong here!).
// Security is enforced server-side by Firestore Security Rules (see firestore.rules.example)
// and Firebase Auth Authorized Domains (only https://fernandorubbo.github.io).
//
// Leave empty to run 100% locally (cloud sync button stays hidden).
export const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: '',
};

export function isFirebaseConfigured() {
  return Boolean(
    FIREBASE_CONFIG.apiKey
    && FIREBASE_CONFIG.authDomain
    && FIREBASE_CONFIG.projectId
    && FIREBASE_CONFIG.appId
  );
}
