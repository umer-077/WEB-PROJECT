import { Readable } from 'node:stream';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

/**
 * High-Definition Male English Voice Endpoint for Hasan (Brew House AI Barista)
 * - Primary: Fish Audio Neural TTS (`s3-pro` or `FISH_MODEL` env, `normalize: true`)
 *   using voice `802e3bc2b27e49c2995d23ef70e6ac89` (overrideable via FISH_AUDIO_VOICE_ID)
 *   with automatic failover to `s2.1-pro-free` / `s3-pro-free` if the primary model tier is unavailable
 * - Secondary (auto-failover): Warm pooled Microsoft Edge Neural (`en-US-AndrewNeural` -> `en-US-BrianMultilingualNeural`)
 * - Last-resort failover: Google English MP3
 */

const DEFAULT_FISH_VOICE_ID = '802e3bc2b27e49c2995d23ef70e6ac89';
let cachedWorkingFishModel = null;

/**
 * Sanitizes text before sending to Fish Audio TTS:
 * - Converts `Rs 1,250` / `Rs. 1,250` / `PKR 1,250` -> `1250 rupees`
 * - Converts `&` -> ` and `
 * - Strips markdown (`*`, `_`, `` ` ``, `#`, `~`), bullets/dashes (`—`, `–`, `·`, `•`, ` - `), brackets, and symbols
 * - Preserves natural Arabic pronunciation for Assalamu Alaikum / Wa Alaikum Assalam
 */
export function sanitizeForFishAudio(raw) {
  return String(raw || '')
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/&/g, ' and ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[`#_~<>[\](){}"']/g, ' ')
    .replace(/[—–·•]/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/[✓★☕🔥🧾📌📱]/g, '')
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

async function openFishAudioStream(text, apiKey) {
  const voiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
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

const cachedClients = new Map();

async function getEdgeClient(voiceName, forceFresh = false) {
  if (!forceFresh && cachedClients.has(voiceName)) {
    return cachedClients.get(voiceName);
  }
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  cachedClients.set(voiceName, tts);
  return tts;
}

async function runEdgeOnce(voiceName, text, forceFresh, timeoutMs) {
  const task = (async () => {
    const tts = await getEdgeClient(voiceName, forceFresh);
    const { audioStream } = tts.toStream(text);
    const chunks = [];
    for await (const chunk of audioStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length) chunks.push(buf);
    }
    const merged = Buffer.concat(chunks);
    return merged.length > 400 ? merged : null;
  })();

  const timer = new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs));
  try {
    return await Promise.race([task, timer]);
  } catch {
    cachedClients.delete(voiceName);
    return null;
  }
}

async function synthesizeEdgeReliable(voiceName, text) {
  const hadWarm = cachedClients.has(voiceName);
  let buf = await runEdgeOnce(voiceName, text, false, hadWarm ? 3600 : 5200);
  if (buf) return buf;

  cachedClients.delete(voiceName);
  buf = await runEdgeOnce(voiceName, text, true, 5200);
  return buf;
}

async function synthesizeGoogleEnglish(text) {
  const englishClean = String(text || '')
    .replace(/السلام علیکم|السلام عليكم/g, 'Assalamu Alaikum')
    .replace(/وعلیکم السلام|وعليكم السلام/g, 'Wa Alaikum Assalam')
    .replace(/الحمدللہ|الحمد لله/g, 'Alhamdulillah')
    .trim();

  const words = englishClean.split(/\s+/);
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
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=en&client=tw-ob&q=${encodeURIComponent(part)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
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
  res.setHeader('Access-Control-Expose-Headers', 'X-Voice-Engine');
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
  const preferredModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro';
  const warm = req.method === 'GET' ? req.query?.warm : parsedBody?.warm;

  if (warm === '1' || warm === 'true') {
    if (!fishKey) {
      try {
        await getEdgeClient('en-US-AndrewNeural', false);
      } catch { /* ignore */ }
    }
    return res.status(200).json({
      ok: true,
      warm: true,
      hasFishKey: Boolean(fishKey),
      voiceId: process.env.FISH_AUDIO_VOICE_ID || DEFAULT_FISH_VOICE_ID,
      engine: fishKey ? `fish-audio-${preferredModel}` : 'en-US-AndrewNeural',
    });
  }

  const rawText = req.method === 'GET' ? req.query?.text : parsedBody?.text;
  const text = String(rawText || '').trim().slice(0, 420);

  if (!text) {
    return res.status(400).json({ error: 'Missing text parameter' });
  }

  const prepared = sanitizeForFishAudio(text);
  if (!prepared) {
    return res.status(400).json({ error: 'Text contains no speakable content' });
  }

  // 1. Primary: Stream Fish Audio MP3 chunks directly as they arrive (zero server buffering!)
  if (fishKey) {
    const fishStream = await openFishAudioStream(prepared, fishKey);
    if (fishStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('X-Voice-Engine', fishStream.engine);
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

  // 2. Fallback: Warm pooled Microsoft Edge Neural Male voice
  if (!audioBuf) {
    const edgeEnglish = prepared
      .replace(/وعليكم السلام/g, 'Wa Alaikum Assalam')
      .replace(/السلام عليكم/g, 'Assalamu Alaikum')
      .replace(/الحمد لله/g, 'Al-hamdu-lillah');
    audioBuf = await synthesizeEdgeReliable('en-US-AndrewNeural', edgeEnglish);
    engineUsed = 'ms-male-en-US-AndrewNeural';
  }

  if (!audioBuf) {
    audioBuf = await synthesizeEdgeReliable('en-US-BrianMultilingualNeural', prepared);
    engineUsed = 'ms-male-en-US-BrianMultilingualNeural';
  }

  // 3. Last-resort failover
  if (!audioBuf) {
    try {
      audioBuf = await synthesizeGoogleEnglish(prepared);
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
  return res.end(audioBuf);
}
