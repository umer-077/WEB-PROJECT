import { Readable } from 'node:stream';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { escapeXmlForSsml, refineUrduForTts } from '../lib/urduPhonetics.js';

/**
 * Unified Bilingual Male Voice Endpoint for Hasan (Brew House AI Barista)
 *
 * Uses ONE identical Pakistani male neural voice & tone (`ur-PK-AsadNeural`, rate `-4%`)
 * across BOTH Urdu AND English (and the pre-generated opening greeting) so Hasan never
 * changes voice, pitch, or character when switching between English and Urdu:
 *  - Primary (BOTH Urdu & English): `ur-PK-AsadNeural` (`{ rate: '-4%', pitch: 'default' }`)
 *    with Urdu number-to-words & aerab refinement for Urdu, and authentic Pakistani Salam in English.
 *    (Optional override: if `FISH_URDU_VOICE_ID` is explicitly set in env, Fish Audio uses that
 *    single bilingual voice for both languages.)
 *  - Secondary failover:
 *    - Urdu: `ur-IN-SalmanNeural` -> `en-US-BrianMultilingualNeural` -> Google `tl=ur`
 *    - English: `en-US-BrianMultilingualNeural` -> `en-US-GuyNeural` -> Google `tl=en`
 */

const UNIFIED_VOICE = 'ur-PK-AsadNeural';
const UNIFIED_PROSODY = { rate: '-4%', pitch: 'default' };
const DEFAULT_FISH_VOICE_ID = '802e3bc2b27e49c2995d23ef70e6ac89';
let cachedWorkingFishModel = null;

const URDU_CHAR_RE = /[\u0600-\u06FF]/g;

export function isUrduSpeech(rawText, langParam = '') {
  const lang = String(langParam || '').trim().toLowerCase();
  if (lang.startsWith('ur')) return true;

  const strippedGreeting = String(rawText || '')
    .replace(/(?:السلامُ?\s*عل[یي]کم|وعل[یي]کمُ?\s*السلام|الحمدُ?\s*لل[ہه])/g, '')
    .trim();
  const urduMatches = strippedGreeting.match(URDU_CHAR_RE) || [];
  if (urduMatches.length >= 4) return true;
  if (lang.startsWith('en')) return false;
  return false;
}

export function sanitizeForTts(raw, isUrdu = false) {
  if (isUrdu) {
    return refineUrduForTts(raw);
  }

  return String(raw || '')
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[`#_~<>[\](){}"']/g, ' ')
    .replace(/[✓★☕🔥🧾📌📱]/g, '')
    .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, 'rupees')
    .replace(/&/g, ' and ')
    .replace(/[—–·•]/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\bwa[\s-]*a?la[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعلیکمُ السلام')
    .replace(/\bwala[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعلیکمُ السلام')
    .replace(/\bas[\s-]*salaa?m[\s-]*(?:o|u|al)?[\s-]*a?la[iy]kum\b/gi, 'السلامُ علیکم')
    .replace(/\bassalam[\s-]*(?:o|u)?[\s-]*alaikum\b/gi, 'السلامُ علیکم')
    .replace(/\balhamdulillah\b/gi, 'الحمدُ للہ')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeForFishAudio(raw) {
  return sanitizeForTts(raw, false);
}

async function openFishAudioStream(text, apiKey, voiceId) {
  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL, 's2.1-pro-free', 's3-pro', 's3-pro-free'].filter(Boolean))
  );

  for (const model of modelsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          model,
        },
        body: JSON.stringify({
          text,
          reference_id: voiceId,
          format: 'mp3',
          latency: 'balanced',
          chunk_length: 120,
          normalize: true,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (resp.ok && resp.body) {
        cachedWorkingFishModel = model;
        return { body: resp.body, engine: `fish-audio-${model}` };
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function runEdgeOnce(voiceName, text, prosody = UNIFIED_PROSODY, timeoutMs = 8500) {
  const tts = new MsEdgeTTS();
  let timerId = null;

  const task = (async () => {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const safeXmlText = escapeXmlForSsml(text);
    const { audioStream } = tts.toStream(safeXmlText, prosody);
    audioStream.on('error', () => {});
    const chunks = [];
    for await (const chunk of audioStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length) chunks.push(buf);
    }
    const merged = Buffer.concat(chunks);
    return merged.length > 400 ? merged : null;
  })();

  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    return await Promise.race([task, timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timerId) clearTimeout(timerId);
    try { tts.close(); } catch { /* ignore */ }
  }
}

async function synthesizeEdgeReliable(voiceName, text, prosody = UNIFIED_PROSODY) {
  let buf = await runEdgeOnce(voiceName, text, prosody, 8500);
  if (buf) return buf;
  buf = await runEdgeOnce(voiceName, text, prosody, 8500);
  return buf;
}

async function synthesizeGoogleTts(text, tl = 'en') {
  const cleanText = tl === 'en'
    ? String(text || '')
      .replace(/السلامُ?\s*علیکم|السلام عليكم/g, 'Assalamu Alaikum')
      .replace(/وعلیکمُ?\s*السلام|وعليكم السلام/g, 'Wa Alaikum Assalam')
      .replace(/الحمدُ?\s*للہ|الحمد لله|الحمدللہ/g, 'Alhamdulillah')
      .trim()
    : String(text || '').trim();

  const words = cleanText.split(/\s+/);
  const parts = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 175 && cur) {
      parts.push(cur.trim());
      cur = w;
    } else {
      cur = `${cur} ${w}`.trim();
    }
  }
  if (cur) parts.push(cur.trim());

  const buffers = [];
  for (const part of parts.slice(0, 3)) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(tl)}&client=tw-ob&q=${encodeURIComponent(part)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal });
      clearTimeout(timer);
      if (!r.ok) return null;
      const arr = await r.arrayBuffer();
      if (arr.byteLength > 200) buffers.push(Buffer.from(arr));
    } catch {
      clearTimeout(timer);
      return null;
    }
  }
  const merged = Buffer.concat(buffers);
  return merged.length > 400 ? merged : null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'X-Voice-Engine, X-Voice-Lang');
  if (req.method === 'OPTIONS') return res.status(204).end();

  let parsedBody = {};
  if (req.method === 'POST') {
    if (typeof req.body === 'string') {
      try {
        parsedBody = JSON.parse(req.body || '{}');
      } catch {
        return res.status(400).json({ error: 'Invalid JSON request body' });
      }
    } else if (req.body && typeof req.body === 'object') {
      parsedBody = req.body;
    }
  }

  const fishKey = process.env.FISH_AUDIO_API_KEY || process.env.FISH_API_KEY;
  const fishEnVoiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
  const fishUrduVoiceId = process.env.FISH_URDU_VOICE_ID || process.env.FISH_AUDIO_URDU_VOICE_ID || '';
  const preferredModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro';
  const warm = req.method === 'GET' ? req.query?.warm : parsedBody?.warm;

  if (warm === '1' || warm === 'true') {
    return res.status(200).json({
      ok: true,
      warm: true,
      unifiedVoice: true,
      useUnifiedNodeTts: !(fishKey && fishUrduVoiceId),
      primaryVoice: (fishKey && fishUrduVoiceId) ? `fish-audio-${preferredModel}-bilingual` : UNIFIED_VOICE,
      hasFishKey: Boolean(fishKey),
      hasUrduFishVoice: Boolean(fishKey && fishUrduVoiceId),
      urduEngine: (fishKey && fishUrduVoiceId) ? `fish-audio-${preferredModel}-ur` : `ms-${UNIFIED_VOICE}`,
      voiceId: fishEnVoiceId,
      edgeVoices: {
        ur: UNIFIED_VOICE,
        en: UNIFIED_VOICE,
      },
      engine: (fishKey && fishUrduVoiceId) ? `fish-audio-${preferredModel}` : `ms-${UNIFIED_VOICE}`,
    });
  }

  const rawText = req.method === 'GET' ? req.query?.text : parsedBody?.text;
  const rawLang = req.method === 'GET' ? req.query?.lang : parsedBody?.lang;
  const text = String(rawText || '').trim().slice(0, 420);

  if (!text) {
    return res.status(400).json({ error: 'Missing text parameter' });
  }

  const isUrdu = isUrduSpeech(text, rawLang);
  const prepared = sanitizeForTts(text, isUrdu);
  if (!prepared) {
    return res.status(400).json({ error: 'Text contains no speakable content' });
  }

  const voiceLangHeader = isUrdu ? 'ur-PK' : 'en-US';

  // Optional bilingual Fish Audio override ONLY when an explicit Urdu-capable voice ID is configured
  if (fishKey && fishUrduVoiceId) {
    const fishStream = await openFishAudioStream(prepared, fishKey, fishUrduVoiceId);
    if (fishStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Voice-Engine', `${fishStream.engine}-bilingual`);
      res.setHeader('X-Voice-Lang', voiceLangHeader);
      res.flushHeaders?.();
      try {
        await new Promise((resolve) => {
          const nodeStream = Readable.fromWeb(fishStream.body);
          nodeStream.on('error', () => {
            if (!res.writableEnded) res.end();
            resolve();
          });
          res.on('finish', resolve);
          res.on('close', resolve);
          nodeStream.pipe(res);
        });
        return;
      } catch {
        if (res.headersSent) return res.end();
      }
    }
  }

  // Primary for BOTH English & Urdu: ONE identical Hasan voice (`ur-PK-AsadNeural`, rate `-4%`)
  let audioBuf = await synthesizeEdgeReliable(UNIFIED_VOICE, prepared, UNIFIED_PROSODY);
  let engineUsed = `ms-${UNIFIED_VOICE}`;

  // Failover chain if primary Edge voice is temporarily unreachable
  if (!audioBuf) {
    if (isUrdu) {
      audioBuf = await synthesizeEdgeReliable('ur-IN-SalmanNeural', prepared, UNIFIED_PROSODY);
      engineUsed = 'ms-ur-IN-SalmanNeural';
    } else {
      const enClean = prepared
        .replace(/وعلیکمُ?\s*السلام|وعليكم السلام/g, 'Wa Alaikum Assalam')
        .replace(/السلامُ?\s*علیکم|السلام عليكم/g, 'Assalamu Alaikum')
        .replace(/الحمدُ?\s*للہ|الحمد لله|الحمدللہ/g, 'Alhamdulillah');
      audioBuf = await synthesizeEdgeReliable('en-US-BrianMultilingualNeural', enClean, UNIFIED_PROSODY);
      engineUsed = 'ms-en-US-BrianMultilingualNeural';
      if (!audioBuf) {
        audioBuf = await synthesizeEdgeReliable('en-US-GuyNeural', enClean, UNIFIED_PROSODY);
        engineUsed = 'ms-en-US-GuyNeural';
      }
    }
  }

  if (!audioBuf && isUrdu) {
    audioBuf = await synthesizeEdgeReliable('en-US-BrianMultilingualNeural', prepared, UNIFIED_PROSODY);
    engineUsed = 'ms-en-US-BrianMultilingualNeural';
  }

  if (!audioBuf) {
    try {
      audioBuf = await synthesizeGoogleTts(prepared, isUrdu ? 'ur' : 'en');
      engineUsed = isUrdu ? 'fallback-ur-tts' : 'fallback-en-tts';
    } catch {
      audioBuf = null;
    }
  }

  if (!audioBuf) {
    return res.status(502).json({ error: 'TTS temporarily unavailable' });
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Length', String(audioBuf.length));
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
  res.setHeader('X-Voice-Engine', engineUsed);
  res.setHeader('X-Voice-Lang', voiceLangHeader);
  return res.end(audioBuf);
}
