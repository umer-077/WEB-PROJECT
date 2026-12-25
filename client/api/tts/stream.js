/**
 * True Zero-Buffer Fish Audio Edge Streaming Route: GET /api/tts/stream?text=...&lang=...
 * - Runs on Vercel Edge Runtime (`export const config = { runtime: 'edge' }`)
 * - Streams `new Response(fishRes.body, ...)` directly to the browser with ZERO server-side buffering
 * - Uses ONE consistent Hasan character voice (`FISH_AUDIO_VOICE_ID`) across BOTH English & Urdu
 *   (or optional `FISH_URDU_VOICE_ID` override if explicitly configured) so the voice never changes
 *   mid-conversation, with script-aware normalization for accurate Urdu & English pronunciation.
 * - Handles Fish Audio `429` concurrency limits with 1 automatic 300ms backoff retry
 */

export const config = {
  runtime: 'edge',
};

const DEFAULT_FISH_VOICE_ID = '802e3bc2b27e49c2995d23ef70e6ac89';
const URDU_CHAR_RE = /[\u0600-\u06FF]/g;

// Remember the fastest working model tier on warm Edge isolates so we never waste latency retrying a 402 tier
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
  const base = String(raw || '')
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/[`#_~<>[\](){}"']/g, ' ')
    .replace(/[✓★☕🔥🧾📌📱]/g, '');

  if (isUrdu) {
    return base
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
  }

  return base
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

  // Always keep Hasan's exact same character voice across Urdu & English (only override if FISH_URDU_VOICE_ID is set)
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
