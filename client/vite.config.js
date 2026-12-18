import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import baristaChatHandler from './api/barista-chat.js';
import posSyncHandler from './api/pos-sync.js';
import ttsStreamHandler from './api/tts/stream.js';
import ttsLegacyHandler from './api/tts.js';
import authLoginHandler from './api/auth/login.js';
import authLogoutHandler from './api/auth/logout.js';
import authMeHandler from './api/auth/me.js';

// Load local .env.local keys into process.env for local Vite dev (never exposes values to client bundle)
try {
  const envDir = path.dirname(fileURLToPath(import.meta.url));
  for (const envName of ['.env', '.env.local']) {
    const envPath = path.join(envDir, envName);
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k && !process.env[k]) process.env[k] = v;
    }
  }
} catch { /* ignore env read errors */ }

function wrapExpressRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    if (!res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

/**
 * Local dev/preview handler for Vercel serverless endpoints (`/api/tts`, `/api/barista-chat`, `/api/pos-sync`)
 * so standalone Vite dev produces ZERO 500 proxy errors and supports live cross-device POS sync over LAN Wi-Fi.
 * On Vercel production, `client/api/*.js` handles these natively with Vercel Blob cloud persistence.
 */
function localVoiceApiMiddleware() {
  const attach = (middlewares) => {
    middlewares.use(async (req, res, next) => {
      const url = req.url || '';
      if (!process.env.VITE_API_URL && url.startsWith('/api/auth/login')) {
        req.body = req.method === 'POST' ? await readJsonBody(req) : {};
        await authLoginHandler(req, wrapExpressRes(res));
        return;
      }
      if (!process.env.VITE_API_URL && url.startsWith('/api/auth/logout')) {
        await authLogoutHandler(req, wrapExpressRes(res));
        return;
      }
      if (!process.env.VITE_API_URL && url.startsWith('/api/auth/me')) {
        await authMeHandler(req, wrapExpressRes(res));
        return;
      }
      if (url.startsWith('/api/pos-sync')) {
        const parsedUrl = new URL(url, 'http://localhost');
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
        req.body = req.method === 'POST' ? await readJsonBody(req) : {};
        await posSyncHandler(req, wrapExpressRes(res));
        return;
      }
      if (url.startsWith('/api/tts/stream')) {
        const abortController = new AbortController();
        req.on('close', () => {
          if (!res.writableEnded) abortController.abort();
        });
        const webReq = new Request(`http://localhost${url}`, {
          method: req.method,
          headers: req.headers,
          signal: abortController.signal,
        });
        const edgeRes = await ttsStreamHandler(webReq);
        res.statusCode = edgeRes.status;
        edgeRes.headers.forEach((v, k) => res.setHeader(k, v));
        res.flushHeaders?.();
        if (edgeRes.body) {
          const nodeStream = Readable.fromWeb(edgeRes.body);
          nodeStream.on('error', () => {
            if (!res.writableEnded) res.end();
          });
          nodeStream.pipe(res);
        } else {
          res.end();
        }
        return;
      }
      if (url.startsWith('/api/tts')) {
        const parsedUrl = new URL(url, 'http://localhost');
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
        await ttsLegacyHandler(req, wrapExpressRes(res));
        return;
      }
      if (url.startsWith('/api/barista-chat')) {
        const parsedUrl = new URL(url, 'http://localhost');
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());
        req.body = req.method === 'POST' ? await readJsonBody(req) : {};
        await baristaChatHandler(req, wrapExpressRes(res));
        return;
      }
      next();
    });
  };
  return {
    name: 'brew-house-local-voice-api',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), localVoiceApiMiddleware()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-motion': ['framer-motion'],
          'vendor-three': ['three'],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: false,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:4000',
        ws: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: false,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:4000',
        ws: true,
      },
    },
  },
});
