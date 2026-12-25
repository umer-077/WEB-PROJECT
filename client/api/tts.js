import { Readable } from 'node:stream';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { escapeXmlForSsml, refineUrduForTts } from '../lib/urduPhonetics.js';

/**
 * High-Definition Unified Bilingual Male Voice Endpoint for Hasan (Brew House AI Barista)
 *
 * Keeps ONE consistent character voice & calm monotonic tone across BOTH Urdu and English:
 *  1. Primary (both Urdu & English): Fish Audio Neural TTS (`s3-pro` / `FISH_MODEL`) using
 *     `FISH_AUDIO_VOICE_ID` (optional `FISH_URDU_VOICE_ID` override only if explicitly set) with
 *     low-variance sampling (`temperature: 0.25`, `top_p: 0.5`, `chunk_length: 200`, `prosody: { speed: 1, volume: 0 }`).
 *     Urdu uses `refineUrduForTts()` (number words + aerab); English stays strictly in Latin script.
 *  2. Failover (only when Fish Audio is unavailable):
 *     - Urdu: Microsoft Edge Neural `ur-PK-AsadNeural` (`-5%` rate, `+0Hz` pitch) -> `ur-IN-SalmanNeural` -> Google Urdu
 *     - English: Microsoft Edge Neural `en-US-AndrewMultilingualNeural` (`0%` rate, `+0Hz` pitch) -> `en-US-GuyNeural` -> Google English
 */

const DEFAULT_FISH_VOICE_ID = '802e3bc2b27e49c2995d23ef70e6ac89';
let cachedWorkingFishModel = null;

const URDU_CHAR_RE = /[\u0600-\u06FF]/g;

/**
 * Determines whether a spoken phrase should use native Pakistani Urdu TTS vs English TTS.
 * Ignores isolated Arabic greeting tokens inside otherwise-English sentences so English replies
 * starting with "Assalamu Alaikum!" stay on the English male voice.
 */
export function isUrduSpeech(rawText, langParam = '') {
  const lang = String(langParam || '').trim().toLowerCase();
  if (lang.startsWith('ur')) return true;

  const strippedGreeting = String(rawText || '')
    .replace(/(?:السلام\s*عل[یي]کم|وعل[یي]کم\s*السلام|الحمد\s*لل[ہه])/g, '')
    .trim();
  const urduMatches = strippedGreeting.match(URDU_CHAR_RE) || [];
  if (urduMatches.length >= 4) return true;
  if (lang.startsWith('en')) return false;
  return false;
}

/**
 * Normalizes and cleans spoken text for natural pronunciation in either Urdu or English.
 */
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
    // Keep English greetings in Latin script so Fish Audio never shifts register mid-sentence!
    .replace(/السلامُ?\s*عل[یي]کم/g, 'Assalam-o-Alaikum')
    .replace(/وعل[یي]کمُ?\s*السلام/g, 'Wa-Alaikum-Assalam')
    .replace(/الحمدُ?\s*لل[ہه]|الحمدللہ/g, 'Alhamdulillah')
    .replace(/\bwa[\s-]*a?la[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'Wa-Alaikum-Assalam')
    .replace(/\bwala[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'Wa-Alaikum-Assalam')
    .replace(/\bas[\s-]*salaa?m[\s-]*(?:o|u|al)?[\s-]*a?la[iy]kum\b/gi, 'Assalam-o-Alaikum')
    .replace(/\bassalam[\s-]*(?:o|u)?[\s-]*alaikum\b/gi, 'Assalam-o-Alaikum')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

// Backwards-compatible export name
export function sanitizeForFishAudio(raw) {
  return sanitizeForTts(raw, false);
}

async function openFishAudioStream(text, apiKey, voiceId) {
  const envModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro';
  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, envModel, 's3-pro', 's2.1-pro-free', 's3-pro-free'].filter(Boolean))
  );

  for (const model of modelsToTry) {
    const isFreeTier = String(model || '').endsWith('-free');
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
          mp3_bitrate: 64,
          chunk_length: 200,
          temperature: 0.25,
          top_p: 0.5,
          prosody: {
            speed: 1.0,
            volume: 0,
          },
          normalize: true,
          latency: isFreeTier ? 'balanced' : 'low',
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

async function runEdgeOnce(voiceName, text, prosody = {}, timeoutMs = 8000) {
  const tts = new MsEdgeTTS();
  let timerId = null;

  const task = (async () => {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const safeXmlText = escapeXmlForSsml(text);
    const { audioStream } = tts.toStream(safeXmlText, prosody);
    // Prevent unhandled stream 'error' events when Edge closes sockets early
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

async function synthesizeEdgeReliable(voiceName, text, prosody = {}) {
  let buf = await runEdgeOnce(voiceName, text, prosody, 8000);
  if (buf) return buf;
  buf = await runEdgeOnce(voiceName, text, prosody, 8000);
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
      hasFishKey: Boolean(fishKey),
      hasUrduFishVoice: Boolean(fishKey),
      unifiedVoice: true,
      monotonicProsody: true,
      urduEngine: fishKey ? `fish-audio-${preferredModel}-ur` : 'ms-ur-PK-AsadNeural',
      voiceId: fishEnVoiceId,
      edgeVoices: {
        ur: 'ur-PK-AsadNeural',
        en: 'en-US-AndrewMultilingualNeural',
      },
      engine: fishKey ? `fish-audio-${preferredModel}` : 'edge-neural-bilingual',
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

  // =========================================================================
  // URDU MODE: Same Fish Audio character voice primary with monotonic prosody
  // (override only if FISH_URDU_VOICE_ID is set); Edge ur-PK-AsadNeural failover.
  // =========================================================================
  if (isUrdu) {
    if (fishKey) {
      const fishStream = await openFishAudioStream(prepared, fishKey, fishUrduVoiceId || fishEnVoiceId);
      if (fishStream) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('X-Voice-Engine', `${fishStream.engine}-ur`);
        res.setHeader('X-Voice-Lang', 'ur-PK');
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

    const urduProsody = { rate: '-5%', pitch: 'default' };
    let urduBuf = await synthesizeEdgeReliable('ur-PK-AsadNeural', prepared, urduProsody);
    let engineUsed = 'ms-ur-PK-AsadNeural';

    if (!urduBuf) {
      urduBuf = await synthesizeEdgeReliable('ur-IN-SalmanNeural', prepared, urduProsody);
      engineUsed = 'ms-ur-IN-SalmanNeural';
    }

    if (!urduBuf) {
      try {
        urduBuf = await synthesizeGoogleTts(prepared, 'ur');
        engineUsed = 'fallback-ur-tts';
      } catch {
        urduBuf = null;
      }
    }

    if (!urduBuf) {
      return res.status(502).json({ error: 'Urdu TTS temporarily unavailable' });
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(urduBuf.length));
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    res.setHeader('X-Voice-Engine', engineUsed);
    res.setHeader('X-Voice-Lang', 'ur-PK');
    return res.end(urduBuf);
  }

  // =========================================================================
  // ENGLISH MODE: Fish Audio primary -> Edge Male Neural (Guy / Ryan) -> Google
  // =========================================================================
  if (fishKey) {
    const fishStream = await openFishAudioStream(prepared, fishKey, fishEnVoiceId);
    if (fishStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Voice-Engine', fishStream.engine);
      res.setHeader('X-Voice-Lang', 'en-US');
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

  let audioBuf = null;
  let engineUsed = '';

  const edgeEnglish = prepared
    .replace(/وعليكم السلام|وعلیکم السلام/g, 'Wa Alaikum Assalam')
    .replace(/السلام عليكم|السلام علیکم/g, 'Assalamu Alaikum')
    .replace(/الحمد لله|الحمدللہ/g, 'Alhamdulillah');

  const englishProsody = { rate: '0%', pitch: '+0Hz' };
  audioBuf = await synthesizeEdgeReliable('en-US-AndrewMultilingualNeural', edgeEnglish, englishProsody);
  engineUsed = 'ms-male-en-US-AndrewMultilingualNeural';

  if (!audioBuf) {
    audioBuf = await synthesizeEdgeReliable('en-US-GuyNeural', edgeEnglish, englishProsody);
    engineUsed = 'ms-male-en-US-GuyNeural';
  }

  if (!audioBuf) {
    try {
      audioBuf = await synthesizeGoogleTts(edgeEnglish, 'en');
      engineUsed = 'fallback-en-tts';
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
  res.setHeader('X-Voice-Lang', 'en-US');
  return res.end(audioBuf);
}
