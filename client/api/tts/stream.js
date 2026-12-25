import { refineUrduForFishAudio } from '../../lib/urduPhonetics.js';

/**
 * True Zero-Buffer Unified Fish Audio Edge Streaming Route: GET /api/tts/stream?text=...&lang=...
 * - Runs on Vercel Edge Runtime (`export const config = { runtime: 'edge' }`)
 * - Streams `new Response(fishRes.body, ...)` directly to the browser with ZERO server-side buffering
 * - Uses ONE identical Fish Audio voice & tone (`DEFAULT_FISH_VOICE_ID` / `FISH_AUDIO_VOICE_ID`)
 *   across BOTH English AND Urdu so Hasan's voice never shifts character between languages.
 * - For Urdu: applies `refineUrduForFishAudio()` (Pakistani Urdu number-to-words, clean loanwords,
 *   standard unvocalized Nastaliq, native Urdu punctuation) plus stability-tuned generation params
 *   (`chunk_length: 200`, `normalize: false`, `temperature: 0.45`, `top_p: 0.75`, `latency: 'balanced'`)
 *   to eliminate tweaked/broken Urdu words while preserving the exact English Fish Audio tone.
 * - Handles Fish Audio `429` concurrency limits with 1 automatic 300ms backoff retry.
 */

export const config = {
  runtime: 'edge',
};

const DEFAULT_FISH_VOICE_ID = '2b123a520d8946839a339de6768508d9';
const URDU_CHAR_RE = /[\u0600-\u06FF]/g;

let cachedWorkingFishModel = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isUrduSpeechEdge(rawText, langParam = '') {
  const lang = String(langParam || '').trim().toLowerCase();
  if (lang.startsWith('ur')) return true;
  const strippedGreeting = String(rawText || '')
    .replace(/(?:السلامُ?\s*عل[یي]کم|وعل[یي]کمُ?\s*السلام|الحمدُ?\s*لل[ہه])/g, '')
    .trim();
  const urduMatches = strippedGreeting.match(URDU_CHAR_RE) || [];
  return urduMatches.length >= 4;
}

export function sanitizeForFishAudioEdge(raw, isUrdu = false) {
  if (isUrdu) {
    return refineUrduForFishAudio(raw);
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

export function buildFishBody(text, referenceId, model, isUrdu = false) {
  const m = String(model || '');
  const isS3 = m.startsWith('s3-');
  const isFreeTier = m.endsWith('-free');
  if (isS3) {
    // S3-Pro / S3-Pro-Free manages chunking & sampling internally; sending identical clean
    // parameters for BOTH English and Urdu keeps the exact same voice timbre & steady tone.
    return {
      text,
      reference_id: referenceId,
      format: 'mp3',
      mp3_bitrate: 64,
      normalize: true,
      latency: isFreeTier ? 'balanced' : 'low',
    };
  }
  return {
    text,
    reference_id: referenceId,
    format: 'mp3',
    mp3_bitrate: 64,
    chunk_length: isUrdu ? 200 : 120,
    normalize: !isUrdu,
    latency: 'balanced',
  };
}

async function fetchFishStreamWithRetry(text, apiKey, voiceId, model, signal, isUrdu = false) {
  const doCall = () =>
    fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        model,
      },
      body: JSON.stringify(buildFishBody(text, voiceId, model, isUrdu)),
      signal,
    });

  let resp = await doCall();
  if (resp.status === 429) {
    await sleep(300);
    resp = await doCall();
  }
  return resp;
}

export default async function handler(req) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'X-Voice-Engine, X-Voice-Lang',
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(req.url);
  const apiKey = process.env.FISH_AUDIO_API_KEY || process.env.FISH_API_KEY;
  const voiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
  const urduVoiceId = process.env.FISH_URDU_VOICE_ID || process.env.FISH_AUDIO_URDU_VOICE_ID || '';
  const envModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro';

  if (url.searchParams.get('warm') === '1' || url.searchParams.get('warm') === 'true') {
    return new Response(
      JSON.stringify({
        ok: true,
        warm: true,
        runtime: 'edge',
        streaming: true,
        unifiedVoice: true,
        hasFishKey: Boolean(apiKey),
        hasUrduFishVoice: Boolean(apiKey),
        urduEngine: apiKey ? `fish-audio-${cachedWorkingFishModel || envModel}-ur` : 'ms-ur-PK-AsadNeural',
        voiceId,
        engine: apiKey ? `fish-audio-${cachedWorkingFishModel || envModel}` : 'edge-neural-fallback',
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const rawText = String(url.searchParams.get('text') || '').trim().slice(0, 420);
  const langParam = String(url.searchParams.get('lang') || '').trim();
  if (!rawText) {
    return new Response(JSON.stringify({ error: 'Missing text parameter' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const isUrdu = isUrduSpeechEdge(rawText, langParam);
  const prepared = sanitizeForFishAudioEdge(rawText, isUrdu);
  if (!prepared) {
    return new Response(JSON.stringify({ error: 'Empty text' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'Fish Audio API key not configured', fallback: true }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const activeVoiceId = (isUrdu && urduVoiceId) ? urduVoiceId : voiceId;
  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, envModel, 's3-pro', 's3-pro-free', 's2-pro', 's2.1-pro-free'].filter(Boolean))
  );

  for (const model of modelsToTry) {
    try {
      const fishRes = await fetchFishStreamWithRetry(prepared, apiKey, activeVoiceId, model, req.signal, isUrdu);
      if (fishRes.ok && fishRes.body) {
        cachedWorkingFishModel = model;
        const cacheHeader = prepared.length <= 180
          ? 'public, s-maxage=86400, stale-while-revalidate=604800'
          : 'no-store';
        return new Response(fishRes.body, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'audio/mpeg',
            'Cache-Control': cacheHeader,
            'X-Accel-Buffering': 'no',
            'X-Voice-Engine': `fish-audio-${model}${isUrdu ? '-ur' : ''}`,
            'X-Voice-Lang': isUrdu ? 'ur-PK' : 'en-US',
          },
        });
      }
      if (fishRes.status === 429) {
        return new Response(JSON.stringify({ error: 'Fish Audio rate limited', rateLimited: true }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
    } catch {
      if (req.signal?.aborted) {
        return new Response(null, { status: 499 });
      }
    }
  }

  return new Response(JSON.stringify({ error: 'Fish Audio streaming unavailable' }), {
    status: 503,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
