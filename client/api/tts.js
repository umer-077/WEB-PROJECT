import { Readable } from 'node:stream';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { escapeXmlForSsml, refineUrduForFishAudio, refineUrduForTts } from '../lib/urduPhonetics.js';

/**
 * Unified Bilingual Male Voice Endpoint for Hasan (Brew House AI Barista)
 *
 * Uses ONE identical Fish Audio voice & calm monotonic tone (`DEFAULT_FISH_VOICE_ID` / `FISH_AUDIO_VOICE_ID`)
 * across BOTH English AND Urdu so Hasan never shifts voice or accent between languages:
 *  - Primary (BOTH English & Urdu when `FISH_AUDIO_API_KEY` is configured):
 *    Fish Audio (`s3-pro` -> `s3-pro-free` -> `s2-pro` -> `s2.1-pro-free`) using the single Hasan voice ID,
 *    with `refineUrduForFishAudio()` for Urdu and clean Latin-script greetings in English.
 *  - Reliable failover when Fish Audio is unavailable:
 *    - Urdu: `ur-PK-AsadNeural` (`refineUrduForTts` with aerab) -> `ur-IN-SalmanNeural` -> `en-US-BrianMultilingualNeural` -> Google `tl=ur`
 *    - English: `en-US-BrianMultilingualNeural` -> `en-US-GuyNeural` -> Google `tl=en`
 */

const EDGE_URDU_VOICE = 'ur-PK-AsadNeural';
const EDGE_EN_PRIMARY = 'en-US-BrianMultilingualNeural';
const EDGE_PROSODY = { rate: '-4%', pitch: 'default' };
const DEFAULT_ELEVENLABS_VOICE_ID = 'nPczCjzI2devNBz1zQrb';
const DEFAULT_ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5';
const DEFAULT_FISH_VOICE_ID = '99b6780ba37c4e75ae7aa1cb16d054b4';
const DEFAULT_FISH_URDU_VOICE_ID = '99b6780ba37c4e75ae7aa1cb16d054b4';
let cachedWorkingFishModel = null;
let cachedWorkingElevenModel = null;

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

export function sanitizeForFishAudio(raw, isUrdu = false) {
  if (isUrdu) {
    return refineUrduForFishAudio(raw);
  }
  return sanitizeForTts(raw, false);
}

async function openElevenLabsStream(text, apiKey, voiceId, isUrdu = false) {
  const modelsToTry = Array.from(
    new Set([cachedWorkingElevenModel, process.env.ELEVENLABS_MODEL_ID, 'eleven_flash_v2_5', 'eleven_multilingual_v2'].filter(Boolean))
  );
  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128&optimize_streaming_latency=3`;

  for (const modelId of modelsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'audio/mpeg',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          voice_settings: {
            stability: 0.65,
            similarity_boost: 0.78,
            style: 0.0,
            use_speaker_boost: true,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (resp.ok && resp.body) {
        cachedWorkingElevenModel = modelId;
        return { body: resp.body, engine: `elevenlabs-${modelId}${isUrdu ? '-ur' : ''}` };
      }
      if (resp.status === 401 || resp.status === 402 || resp.status === 429) {
        return null;
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function openFishAudioStream(text, apiKey, voiceId, isUrdu = false) {
  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL, 's3-pro-free', 's3-pro', 's2-pro', 's2.1-pro-free'].filter(Boolean))
  );

  for (const model of modelsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const isS3 = String(model || '').startsWith('s3-');
      const body = isS3
        ? {
            text,
            reference_id: voiceId,
            format: 'mp3',
            mp3_bitrate: 64,
            normalize: true,
            latency: 'low',
          }
        : {
            text,
            reference_id: voiceId,
            format: 'mp3',
            mp3_bitrate: 64,
            chunk_length: 120,
            temperature: 0.25,
            top_p: 0.5,
            prosody: {
              speed: 1.0,
              volume: 0,
            },
            normalize: !isUrdu,
            latency: 'low',
          };

      const resp = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          model,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (resp.ok && resp.body) {
        cachedWorkingFishModel = model;
        return { body: resp.body, engine: `fish-audio-${model}${isUrdu ? '-ur' : ''}` };
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function runEdgeOnce(voiceName, text, prosody = EDGE_PROSODY, timeoutMs = 8500) {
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

async function synthesizeEdgeReliable(voiceName, text, prosody = EDGE_PROSODY) {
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

  const elevenKey = process.env.ELEVENLABS_API_KEY || process.env.XI_API_KEY || '';
  const elevenVoiceId = process.env.ELEVENLABS_VOICE_ID || DEFAULT_ELEVENLABS_VOICE_ID;
  const elevenUrduVoiceId = process.env.ELEVENLABS_URDU_VOICE_ID || elevenVoiceId;
  const preferredElevenModel = cachedWorkingElevenModel || process.env.ELEVENLABS_MODEL_ID || DEFAULT_ELEVENLABS_MODEL_ID;

  const fishKey = process.env.FISH_AUDIO_API_KEY || process.env.FISH_API_KEY || '';
  const fishEnVoiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
  const fishUrduVoiceId = process.env.FISH_URDU_VOICE_ID || process.env.FISH_AUDIO_URDU_VOICE_ID || DEFAULT_FISH_URDU_VOICE_ID;
  const preferredModel = cachedWorkingFishModel || process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro-free';
  const warm = req.method === 'GET' ? req.query?.warm : parsedBody?.warm;

  if (warm === '1' || warm === 'true') {
    const provider = elevenKey ? 'elevenlabs' : (fishKey ? 'fish-audio' : 'edge-neural');
    const primaryEngine = elevenKey
      ? `elevenlabs-${preferredElevenModel}`
      : (fishKey ? `fish-audio-${preferredModel}` : `ms-${EDGE_EN_PRIMARY}`);
    return res.status(200).json({
      ok: true,
      warm: true,
      unifiedVoice: true,
      provider,
      useUnifiedNodeTts: !(elevenKey || fishKey),
      primaryVoice: primaryEngine,
      hasElevenLabsKey: Boolean(elevenKey),
      hasFishKey: Boolean(elevenKey || fishKey),
      hasUrduFishVoice: Boolean(elevenKey || fishKey),
      monotonicProsody: true,
      urduEngine: elevenKey
        ? `elevenlabs-${preferredElevenModel}-ur`
        : (fishKey ? `fish-audio-${preferredModel}-ur` : `ms-${EDGE_URDU_VOICE}`),
      voiceId: elevenKey ? elevenVoiceId : fishEnVoiceId,
      urduVoiceId: elevenKey ? elevenUrduVoiceId : fishUrduVoiceId,
      edgeVoices: {
        ur: EDGE_URDU_VOICE,
        en: EDGE_EN_PRIMARY,
      },
      engine: primaryEngine,
    });
  }

  const rawText = req.method === 'GET' ? req.query?.text : parsedBody?.text;
  const rawLang = req.method === 'GET' ? req.query?.lang : parsedBody?.lang;
  const text = String(rawText || '').trim().slice(0, 420);

  if (!text) {
    return res.status(400).json({ error: 'Missing text parameter' });
  }

  const isUrdu = isUrduSpeech(text, rawLang);
  const fishPrepared = sanitizeForFishAudio(text, isUrdu);
  const edgePrepared = sanitizeForTts(text, isUrdu);
  if (!fishPrepared && !edgePrepared) {
    return res.status(400).json({ error: 'Text contains no speakable content' });
  }

  const voiceLangHeader = isUrdu ? 'ur-PK' : 'en-US';

  // 1. Primary: ElevenLabs bilingual stream (native Urdu + identical English voice)
  if (elevenKey) {
    const activeElevenVoice = isUrdu ? elevenUrduVoiceId : elevenVoiceId;
    const elStream = await openElevenLabsStream(fishPrepared, elevenKey, activeElevenVoice, isUrdu);
    if (elStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Voice-Engine', elStream.engine);
      res.setHeader('X-Voice-Lang', voiceLangHeader);
      res.flushHeaders?.();
      try {
        await new Promise((resolve) => {
          const nodeStream = Readable.fromWeb(elStream.body);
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

  // 2. Fallback: Fish Audio stream (if ElevenLabs is unconfigured or quota exhausted)
  if (fishKey) {
    const activeFishVoiceId = (isUrdu && fishUrduVoiceId) ? fishUrduVoiceId : fishEnVoiceId;
    const fishStream = await openFishAudioStream(fishPrepared, fishKey, activeFishVoiceId, isUrdu);
    if (fishStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Voice-Engine', fishStream.engine);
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

  // Reliable Edge Neural failover if Fish Audio is unavailable
  let audioBuf = null;
  let engineUsed = '';

  if (isUrdu) {
    audioBuf = await synthesizeEdgeReliable(EDGE_URDU_VOICE, edgePrepared, EDGE_PROSODY);
    engineUsed = `ms-${EDGE_URDU_VOICE}`;
    if (!audioBuf) {
      audioBuf = await synthesizeEdgeReliable('ur-IN-SalmanNeural', edgePrepared, EDGE_PROSODY);
      engineUsed = 'ms-ur-IN-SalmanNeural';
    }
    if (!audioBuf) {
      audioBuf = await synthesizeEdgeReliable(EDGE_EN_PRIMARY, edgePrepared, EDGE_PROSODY);
      engineUsed = `ms-${EDGE_EN_PRIMARY}`;
    }
  } else {
    const enClean = edgePrepared
      .replace(/وعلیکمُ?\s*السلام|وعليكم السلام/g, 'Wa Alaikum Assalam')
      .replace(/السلامُ?\s*علیکم|السلام عليكم/g, 'Assalamu Alaikum')
      .replace(/الحمدُ?\s*للہ|الحمد لله|الحمدللہ/g, 'Alhamdulillah');
    audioBuf = await synthesizeEdgeReliable(EDGE_EN_PRIMARY, enClean, EDGE_PROSODY);
    engineUsed = `ms-${EDGE_EN_PRIMARY}`;
    if (!audioBuf) {
      audioBuf = await synthesizeEdgeReliable('en-US-GuyNeural', enClean, EDGE_PROSODY);
      engineUsed = 'ms-en-US-GuyNeural';
    }
  }

  if (!audioBuf) {
    try {
      audioBuf = await synthesizeGoogleTts(edgePrepared, isUrdu ? 'ur' : 'en');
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
