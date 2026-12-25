import { Router } from 'express';
import { Readable } from 'node:stream';

const router = Router();
const DEFAULT_FISH_VOICE_ID = '2b123a520d8946839a339de6768508d9';
const DEFAULT_FISH_URDU_VOICE_ID = '99b6780ba37c4e75ae7aa1cb16d054b4';
const URDU_CHAR_RE = /[\u0600-\u06FF]/g;
let cachedWorkingFishModel = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeForFishAudio(raw) {
  return String(raw || '')
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/\$\s*([\d,]+(?:\.\d{1,2})?)/g, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/(?:Rs\.?|PKR)\s*([\d,]+)/gi, (_, num) => `${String(num).replace(/,/g, '')} rupees`)
    .replace(/\b(?:US\s+)?dollars?\b/gi, 'rupees')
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

/**
 * GET /api/tts/stream?text=...
 * Zero-buffer Fish Audio streaming proxy for Node/Express:
 * flushes headers immediately and pipes Readable.fromWeb(fishRes.body) directly to res.
 */
router.get('/stream', async (req, res) => {
  res.setHeader('Access-Control-Expose-Headers', 'X-Voice-Engine');

  const apiKey = process.env.FISH_AUDIO_API_KEY || process.env.FISH_API_KEY;
  const voiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
  const urduVoiceId = process.env.FISH_URDU_VOICE_ID || process.env.FISH_AUDIO_URDU_VOICE_ID || DEFAULT_FISH_URDU_VOICE_ID;
  const envModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro';

  if (req.query?.warm === '1' || req.query?.warm === 'true') {
    return res.status(200).json({
      ok: true,
      warm: true,
      streaming: true,
      hasFishKey: Boolean(apiKey),
      voiceId,
      urduVoiceId,
      engine: apiKey ? `fish-audio-${cachedWorkingFishModel || envModel}` : 'browser-fallback',
    });
  }

  const rawText = String(req.query?.text || '').trim().slice(0, 420);
  const langParam = String(req.query?.lang || '').trim().toLowerCase();
  const isUrdu = langParam.startsWith('ur') || (rawText.match(URDU_CHAR_RE) || []).length >= 4;
  const text = sanitizeForFishAudio(rawText);
  if (!text) {
    return res.status(400).json({ error: 'Missing text parameter' });
  }

  if (!apiKey) {
    return res.status(503).json({ error: 'FISH_AUDIO_API_KEY / FISH_API_KEY is not configured' });
  }

  const activeVoiceId = isUrdu ? urduVoiceId : voiceId;

  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, envModel, 's3-pro', 's3-pro-free', 's2-pro', 's2.1-pro-free'].filter(Boolean))
  );
  const abortController = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  for (const model of modelsToTry) {
    const isFreeTier = String(model).endsWith('-free');
    const doCall = () => {
      const attemptController = new AbortController();
      const timeoutId = setTimeout(() => attemptController.abort(), 9000);
      const onClientAbort = () => attemptController.abort();
      abortController.signal.addEventListener('abort', onClientAbort, { once: true });
      return fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          model,
        },
        body: JSON.stringify({
          text,
          reference_id: activeVoiceId,
          format: 'mp3',
          mp3_bitrate: 64,
          chunk_length: 100,
          normalize: true,
          ...(!isFreeTier ? { latency: 'low' } : { latency: 'balanced' }),
        }),
        signal: attemptController.signal,
      }).finally(() => {
        clearTimeout(timeoutId);
        abortController.signal.removeEventListener('abort', onClientAbort);
      });
    };

    try {
      let fishRes = await doCall();
      if (fishRes.status === 429) {
        await sleep(300);
        fishRes = await doCall();
      }

      if (fishRes.ok && fishRes.body) {
        cachedWorkingFishModel = model;
        const cacheHeader = text.length <= 180
          ? 'public, s-maxage=86400, stale-while-revalidate=604800'
          : 'no-store';
        res.status(200);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', cacheHeader);
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('X-Voice-Engine', `fish-audio-${model}`);
        res.flushHeaders?.();

        const nodeStream = Readable.fromWeb(fishRes.body);
        nodeStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        nodeStream.pipe(res);
        return;
      }
      if (fishRes.status === 429) {
        return res.status(429).json({ error: 'Fish Audio rate limited' });
      }
    } catch {
      if (abortController.signal.aborted) return;
    }
  }

  if (!res.headersSent) {
    res.status(503).json({ error: 'Fish Audio streaming temporarily unavailable' });
  }
});

export default router;
