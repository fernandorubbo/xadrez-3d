import fs from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

function readFirebaseAuthDomain(mode = 'production') {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const fromEnv = (env.VITE_FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  if (fromEnv) return /^[a-z0-9.-]+$/i.test(fromEnv) ? fromEnv : '';
  try {
    const src = fs.readFileSync(new URL('./src/engine/firebaseConfig.js', import.meta.url), 'utf8');
    const m = src.match(/authDomain\s*:\s*['"]([^'"]+)['"]/);
    const domain = m ? m[1].trim() : '';
    return /^[a-z0-9.-]+$/i.test(domain) ? domain : '';
  } catch {
    return '';
  }
}

function productionCspPlugin(mode) {
  return {
    name: 'xadrez3d-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const authDomain = readFirebaseAuthDomain(mode);
      const frameSrc = authDomain
        ? `https://accounts.google.com https://${authDomain}`
        : "'none'";
      const directives = [
        "default-src 'self'",
        "script-src 'self' https://apis.google.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "connect-src 'self' blob: https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.googleapis.com",
        `frame-src ${frameSrc}`,
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
      ].join('; ');
      const tag = `  <meta http-equiv="Content-Security-Policy" content="${directives}" />\n`;
      return html.replace('  <title>', `${tag}  <title>`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [productionCspPlugin(mode)],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
  worker: {
    format: 'es',
  },
}));
