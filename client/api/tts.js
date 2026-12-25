import { Readable } from 'node:stream';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

/**
 * High-Definition Unified Bilingual Male Voice Endpoint for Hasan (Brew House AI Barista)
 *
 * Keeps ONE consistent character voice & accent across BOTH Urdu and English:
 *  1. Primary (both Urdu & English): Fish Audio Neural TTS (`s3-pro` / `FISH_MODEL`) using
 *     `FISH_AUDIO_VOICE_ID` (with optional `FISH_URDU_VOICE_ID` override only if explicitly set)
 *     and script-aware normalization for accurate Urdu & English pronunciation.
 *  2. Secondary failover (when Fish Audio is unconfigured/unavailable):
 *     - Urdu: Microsoft Edge Neural `ur-PK-AsadNeural` -> `ur-IN-SalmanNeural` -> Google Urdu (`tl=ur`)
 *     - English: Microsoft Edge Neural `en-US-AndrewMultilingualNeural` -> `en-US-GuyNeural` -> Google English (`tl=en`)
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
  let out = String(raw || '')
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[`#_~<>[\](){}"']/g, ' ')
    .replace(/[✓★☕🔥🧾📌📱]/g, '');

  if (isUrdu) {
    out = out
      // Normalize Arabic codepoints to proper Pakistani Urdu Nastaliq characters
      .replace(/ك/g, 'ک')
      .replace(/ي/g, 'ی')
      .replace(/ة/g, 'ہ')
      .replace(/السلام علیکم|السلام عليكم/g, 'السلام علیکم')
      .replace(/وعلیکم السلام|وعليكم السلام/g, 'وعلیکم السلام')
      .replace(/الحمد للہ|الحمد لله|الحمدللہ/g, 'الحمدللہ')
      .replace(/\bwa[\s-]*a?la[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعلیکم السلام')
      .replace(/\bwala[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعلیکم السلام')
      .replace(/\bas[\s-]*salaa?m[\s-]*(?:o|u|al)?[\s-]*a?la[iy]kum\b/gi, 'السلام علیکم')
      .replace(/\bassalam[\s-]*(?:o|u)?[\s-]*alaikum\b/gi, 'السلام علیکم')
      .replace(/\balhamdulillah\b/gi, 'الحمدللہ')
      // Speak prices naturally in Urdu ("650 روپے") instead of breaking into English
      .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, num) => `${String(num).replace(/,/g, '')} روپے`)
      .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, num) => `${String(num).replace(/,/g, '')} روپے`)
      .replace(/([\d,]+)\s*rupees?\b/gi, (_, num) => `${String(num).replace(/,/g, '')} روپے`)
      .replace(/\b(?:US\s+)?dollars?\b/gi, 'روپے')
      .replace(/&/g, ' اور ')
      .replace(/[—–·•]/g, '، ')
      .replace(/\s+-\s+/g, '، ')
      .replace(/،\s*،+/g, '، ')
      .replace(/\s+،/g, '،')
      .replace(/\s+/g, ' ')
      .trim();
    return out;
  }

  return out
    .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, 'rupees')
    .replace(/&/g, ' and ')
    .replace(/[—–·•]/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\bwa[\s-]*a?la[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعليكم السلام')
    .replace(/\bwala[iy]kum[\s-]*as[\s-]*salaa?m\b/gi, 'وعليكم السلام')
    .replace(/\bas[\s-]*salaa?m[\s-]*(?:o|u|al)?[\s-]*a?la[iy]kum\b/gi, 'السلام عليكم')
    .replace(/\bassalam[\s-]*(?:o|u)?[\s-]*alaikum\b/gi, 'السلام عليكم')
    .replace(/\balhamdulillah\b/gi, 'الحمد لله')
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

async function runEdgeOnce(voiceName, text, timeoutMs = 8000) {
  const tts = new MsEdgeTTS();
  let timerId = null;

  const task = (async () => {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text);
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

async function synthesizeEdgeReliable(voiceName, text) {
  let buf = await runEdgeOnce(voiceName, text, 8000);
  if (buf) return buf;
  buf = await runEdgeOnce(voiceName, text, 8000);
  return buf;
}

async function synthesizeGoogleTts(text, tl = 'en') {
  const cleanText = tl === 'en'
    ? String(text || '')
      .replace(/السلام علیکم|السلام عليكم/g, 'Assalamu Alaikum')
      .replace(/وعلیکم السلام|وعليكم السلام/g, 'Wa Alaikum Assalam')
      .replace(/الحمدللہ|الحمد لله/g, 'Alhamdulillah')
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
  // URDU MODE: Same Fish Audio character voice primary (optional override via FISH_URDU_VOICE_ID),
  // falling back to Edge ur-PK-AsadNeural only if Fish Audio is unavailable.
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

    let urduBuf = await synthesizeEdgeReliable('ur-PK-AsadNeural', prepared);
    let engineUsed = 'ms-ur-PK-AsadNeural';

    if (!urduBuf) {
      urduBuf = await synthesizeEdgeReliable('ur-IN-SalmanNeural', prepared);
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

  audioBuf = await synthesizeEdgeReliable('en-US-AndrewMultilingualNeural', edgeEnglish);
  engineUsed = 'ms-male-en-US-AndrewMultilingualNeural';

  if (!audioBuf) {
    audioBuf = await synthesizeEdgeReliable('en-US-GuyNeural', edgeEnglish);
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
