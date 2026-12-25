import { refineUrduForTts } from '../../lib/urduPhonetics.js';

/**
 * True Zero-Buffer Fish Audio Edge Streaming Route: GET /api/tts/stream?text=...&lang=...
 * - Runs on Vercel Edge Runtime (`export const config = { runtime: 'edge' }`)
 * - Streams `new Response(fishRes.body, ...)` directly to the browser with ZERO server-side buffering
 * - Uses ONE consistent Hasan character voice (`FISH_AUDIO_VOICE_ID`) and LOW-VARIANCE MONOTONIC
 *   prosody (`temperature: 0.25`, `top_p: 0.5`, `chunk_length: 200`, `prosody: { speed: 1, volume: 0 }`)
 *   across BOTH English and Urdu so the tone/accent never shifts mid-sentence or between turns.
 * - Uses `refineUrduForTts()` (Urdu number words + aerab) for crisp Urdu pronunciation while keeping
 *   English utterances cleanly in Latin script (no mid-sentence Arabic script switches).
 */

export const config = {
  runtime: 'edge',
};

const DEFAULT_FISH_VOICE_ID = '802e3bc2b27e49c2995d23ef70e6ac89';
const URDU_CHAR_RE = /[\u0600-\u06FF]/g;

let cachedWorkingFishModel = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isUrduSpeechEdge(rawText, langParam = '') {
  const lang = String(langParam || '').trim().toLowerCase();
  if (lang.startsWith('ur')) return true;
  const strippedGreeting = String(rawText || '')
    .replace(/(?:السلام\s*عل[یي]کم|وعل[یي]کم\s*السلام|الحمد\s*لل[ہه])/g, '')
    .trim();
  const urduMatches = strippedGreeting.match(URDU_CHAR_RE) || [];
  return urduMatches.length >= 4;
}

export function sanitizeForFishAudioEdge(raw, isUrdu = false) {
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
    // Keep English greetings in Latin script so Fish Audio never switches script/register mid-sentence!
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

function buildFishBody(text, referenceId, model) {
  const isFreeTier = String(model || '').endsWith('-free');
  return {
    text,
    reference_id: referenceId,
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
    ...(!isFreeTier ? { latency: 'low' } : { latency: 'balanced' }),
  };
}

async function fetchFishStreamWithRetry(text, apiKey, voiceId, model, signal) {
  const doCall = () =>
    fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        model,
      },
      body: JSON.stringify(buildFishBody(text, voiceId, model)),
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
        hasFishKey: Boolean(apiKey),
        hasUrduFishVoice: Boolean(apiKey),
        unifiedVoice: true,
        monotonicProsody: true,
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

  // ONE consistent character voice across both English & Urdu (override only if FISH_URDU_VOICE_ID is explicitly set)
  const activeVoiceId = (isUrdu && urduVoiceId) ? urduVoiceId : voiceId;
  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, envModel, 's3-pro', 's2.1-pro-free', 's3-pro-free'].filter(Boolean))
  );

  for (const model of modelsToTry) {
    try {
      const fishRes = await fetchFishStreamWithRetry(prepared, apiKey, activeVoiceId, model, req.signal);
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
