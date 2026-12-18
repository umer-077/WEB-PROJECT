/**
 * True Zero-Buffer Fish Audio Edge Streaming Route: GET /api/tts/stream?text=...
 * - Runs on Vercel Edge Runtime (`export const config = { runtime: 'edge' }`)
 * - Streams `new Response(fishRes.body, ...)` directly to the browser with ZERO server-side buffering
 * - Uses `chunk_length: 100`, `normalize: true`, and `latency: "low"` (when not on a `-free` tier)
 * - Handles Fish Audio `429` concurrency limits with 1 automatic 300ms backoff retry
 * - Sanitizes any accidental `$620` -> `620 rupees` and `Rs 620` -> `620 rupees` before TTS
 */

export const config = {
  runtime: 'edge',
};

const DEFAULT_FISH_VOICE_ID = '802e3bc2b27e49c2995d23ef70e6ac89';

// Remember the fastest working model tier on warm Edge isolates so we never waste latency retrying a 402 tier
let cachedWorkingFishModel = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function sanitizeForFishAudioEdge(raw) {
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

function buildFishBody(text, referenceId, model) {
  const isFreeTier = String(model || '').endsWith('-free');
  return {
    text,
    reference_id: referenceId,
    format: 'mp3',
    mp3_bitrate: 64,
    chunk_length: 100,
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
  // Graceful 429 concurrency safeguard: retry once after 300ms backoff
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
    'Access-Control-Expose-Headers': 'X-Voice-Engine',
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(req.url);
  const apiKey = process.env.FISH_AUDIO_API_KEY || process.env.FISH_API_KEY;
  const voiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
  const envModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || 's3-pro';

  if (url.searchParams.get('warm') === '1' || url.searchParams.get('warm') === 'true') {
    return new Response(
      JSON.stringify({
        ok: true,
        warm: true,
        runtime: 'edge',
        streaming: true,
        hasFishKey: Boolean(apiKey),
        voiceId,
        engine: apiKey ? `fish-audio-${cachedWorkingFishModel || envModel}` : 'browser-fallback',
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
  if (!rawText) {
    return new Response(JSON.stringify({ error: 'Missing text parameter' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const prepared = sanitizeForFishAudioEdge(rawText);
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

  const modelsToTry = Array.from(
    new Set([cachedWorkingFishModel, envModel, 's3-pro', 's2.1-pro-free', 's3-pro-free'].filter(Boolean))
  );

  for (const model of modelsToTry) {
    try {
      const fishRes = await fetchFishStreamWithRetry(prepared, apiKey, voiceId, model, req.signal);
      if (fishRes.ok && fishRes.body) {
        cachedWorkingFishModel = model;
        // Cache identical short barista phrases at Vercel Edge CDN (<100ms repeat playback, $0 Fish Audio cost!)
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
            'X-Voice-Engine': `fish-audio-${model}`,
          },
        });
      }
      // If rate-limited even after retry, stop hammering Fish Audio so client falls back immediately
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
