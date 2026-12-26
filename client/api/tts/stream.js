import { refineUrduForFishAudio } from '../../lib/urduPhonetics.js';

/**
 * True Zero-Buffer Unified Fish Audio Edge Streaming Route: GET /api/tts/stream?text=...&lang=...
 * - Runs on Vercel Edge Runtime (`export const config = { runtime: 'edge' }`)
 * - Streams `new Response(fishRes.body, ...)` directly to the browser with ZERO server-side buffering
 * - Uses ONE consistent Hasan Fish Audio voice & calm monotonic tone (`DEFAULT_FISH_VOICE_ID` /
 *   `FISH_AUDIO_VOICE_ID`) across BOTH English and Urdu (`s3-pro` -> `s3-pro-free` -> `s2-pro` ->
 *   `s2.1-pro-free`) so Hasan's tone and accent never shift between languages.
 * - Uses `refineUrduForFishAudio()` for Urdu (Pakistani Urdu number words, clean Nastaliq, `کیفے`)
 *   while keeping English utterances cleanly in Latin script (no mid-sentence Arabic script switches).
 * - Handles Fish Audio `429` concurrency limits with 1 automatic 300ms backoff retry.
 */

export const config = {
  runtime: 'edge',
};

const DEFAULT_ELEVENLABS_VOICE_ID = 'nPczCjzI2devNBz1zQrb'; // Brian — calm, warm premade male voice (works on all free & paid plans)
const DEFAULT_ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5';
const DEFAULT_FISH_VOICE_ID = '99b6780ba37c4e75ae7aa1cb16d054b4';
const DEFAULT_FISH_URDU_VOICE_ID = '99b6780ba37c4e75ae7aa1cb16d054b4';
const URDU_CHAR_RE = /[\u0600-\u06FF]/g;

let cachedWorkingFishModel = null;
let cachedWorkingElevenModel = null;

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

export function buildFishBody(text, referenceId, model, isUrdu = false) {
  const m = String(model || '');
  const isS3 = m.startsWith('s3-');
  if (isS3) {
    // Request Fish Audio's lowest TTFA (`latency: 'low'`) with identical clean settings across EN & UR
    return {
      text,
      reference_id: referenceId,
      format: 'mp3',
      mp3_bitrate: 64,
      normalize: true,
      latency: 'low',
    };
  }
  return {
    text,
    reference_id: referenceId,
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
}

export function buildElevenLabsBody(text, modelId) {
  return {
    text,
    model_id: modelId,
    voice_settings: {
      stability: 0.65,
      similarity_boost: 0.78,
      style: 0.0,
      use_speaker_boost: true,
    },
  };
}

async function fetchElevenLabsStreamWithRetry(text, apiKey, voiceId, modelId, signal) {
  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`;
  const doCall = () =>
    fetch(endpoint, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        Accept: 'audio/mpeg',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildElevenLabsBody(text, modelId)),
      signal,
    });

  let resp = await doCall();
  if (resp.status === 429) {
    await sleep(250);
    resp = await doCall();
  }
  return resp;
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
    'Access-Control-Expose-Headers': 'X-Voice-Engine, X-Voice-Lang, X-ElevenLabs-Fallback',
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(req.url);
  const elevenKey = process.env.ELEVENLABS_API_KEY || process.env.XI_API_KEY || '';
  const elevenVoiceId = process.env.ELEVENLABS_VOICE_ID || DEFAULT_ELEVENLABS_VOICE_ID;
  const elevenUrduVoiceId = process.env.ELEVENLABS_URDU_VOICE_ID || elevenVoiceId;
  const explicitElevenModel = process.env.ELEVENLABS_MODEL_ID || '';
  const defaultElevenModel = explicitElevenModel || DEFAULT_ELEVENLABS_MODEL_ID;

  const apiKey = process.env.FISH_AUDIO_API_KEY || process.env.FISH_API_KEY || '';
  const voiceId = process.env.FISH_AUDIO_VOICE_ID || process.env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
  const urduVoiceId = process.env.FISH_URDU_VOICE_ID || process.env.FISH_AUDIO_URDU_VOICE_ID || DEFAULT_FISH_URDU_VOICE_ID;
  const explicitEnvModel = process.env.FISH_MODEL || process.env.FISH_AUDIO_MODEL || '';
  const defaultModel = explicitEnvModel || 's3-pro-free';
  const hasAnyStreamProvider = Boolean(elevenKey || apiKey);

  if (url.searchParams.get('warm') === '1' || url.searchParams.get('warm') === 'true') {
    const activeProvider = elevenKey ? 'elevenlabs' : (apiKey ? 'fish-audio' : 'edge-neural-fallback');
    const activeEngine = elevenKey
      ? `elevenlabs-${cachedWorkingElevenModel || defaultElevenModel}`
      : (apiKey ? `fish-audio-${cachedWorkingFishModel || defaultModel}` : 'edge-neural-fallback');
    return new Response(
      JSON.stringify({
        ok: true,
        warm: true,
        runtime: 'edge',
        streaming: true,
        unifiedVoice: true,
        provider: activeProvider,
        hasElevenLabsKey: Boolean(elevenKey),
        hasFishKey: hasAnyStreamProvider,
        hasUrduFishVoice: hasAnyStreamProvider,
        monotonicProsody: true,
        elevenLabsVoiceId: elevenVoiceId,
        elevenLabsUrduVoiceId: elevenUrduVoiceId,
        urduEngine: elevenKey
          ? `elevenlabs-${cachedWorkingElevenModel || defaultElevenModel}-ur`
          : (apiKey ? `fish-audio-${cachedWorkingFishModel || defaultModel}-ur` : 'ms-ur-PK-AsadNeural'),
        voiceId: elevenKey ? elevenVoiceId : voiceId,
        urduVoiceId: elevenKey ? elevenUrduVoiceId : urduVoiceId,
        engine: activeEngine,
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

  if (!hasAnyStreamProvider) {
    return new Response(JSON.stringify({ error: 'No streaming TTS API key configured', fallback: true }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const cacheHeader = prepared.length <= 260
    ? 'public, s-maxage=86400, stale-while-revalidate=604800'
    : 'no-store';

  let elevenFallbackReason = '';

  // 1. Primary: ElevenLabs zero-buffer streaming (~300–500ms TTFB, native-grade Urdu + identical English voice)
  if (elevenKey) {
    const activeElevenVoice = isUrdu ? elevenUrduVoiceId : elevenVoiceId;
    const elevenModels = Array.from(
      new Set([cachedWorkingElevenModel, explicitElevenModel, 'eleven_flash_v2_5', 'eleven_multilingual_v2'].filter(Boolean))
    );
    for (const modelId of elevenModels) {
      try {
        const elRes = await fetchElevenLabsStreamWithRetry(prepared, elevenKey, activeElevenVoice, modelId, req.signal);
        if (elRes.ok && elRes.body) {
          cachedWorkingElevenModel = modelId;
          return new Response(elRes.body, {
            status: 200,
            headers: {
              ...corsHeaders,
              'Content-Type': 'audio/mpeg',
              'Cache-Control': cacheHeader,
              'X-Accel-Buffering': 'no',
              'X-Voice-Engine': `elevenlabs-${modelId}${isUrdu ? '-ur' : ''}`,
              'X-Voice-Lang': isUrdu ? 'ur-PK' : 'en-US',
            },
          });
        }
        let errCode = '';
        try {
          const errJson = await elRes.json();
          errCode = String(errJson?.detail?.status || errJson?.detail?.code || errJson?.error || '').slice(0, 64);
        } catch { /* ignore */ }
        elevenFallbackReason = `${elRes.status}${errCode ? `:${errCode}` : ''}`;
        // Stop retrying ElevenLabs models if quota/auth/tier blocked (401/402/403/429) and fall through to Fish Audio
        if (elRes.status === 401 || elRes.status === 402 || elRes.status === 403 || elRes.status === 429) {
          break;
        }
      } catch {
        if (req.signal?.aborted) {
          return new Response(null, { status: 499 });
        }
        elevenFallbackReason = 'network_error';
      }
    }
  }

  // 2. Fallback: Fish Audio streaming (if ElevenLabs is not configured or quota exhausted)
  if (apiKey) {
    const activeVoiceId = (isUrdu && urduVoiceId) ? urduVoiceId : voiceId;
    const modelsToTry = Array.from(
      new Set([cachedWorkingFishModel, explicitEnvModel, 's3-pro-free', 's3-pro', 's2-pro', 's2.1-pro-free'].filter(Boolean))
    );

    for (const model of modelsToTry) {
      try {
        const fishRes = await fetchFishStreamWithRetry(prepared, apiKey, activeVoiceId, model, req.signal, isUrdu);
        if (fishRes.ok && fishRes.body) {
          cachedWorkingFishModel = model;
          return new Response(fishRes.body, {
            status: 200,
            headers: {
              ...corsHeaders,
              'Content-Type': 'audio/mpeg',
              'Cache-Control': cacheHeader,
              'X-Accel-Buffering': 'no',
              'X-Voice-Engine': `fish-audio-${model}${isUrdu ? '-ur' : ''}`,
              'X-Voice-Lang': isUrdu ? 'ur-PK' : 'en-US',
              ...(elevenFallbackReason ? { 'X-ElevenLabs-Fallback': elevenFallbackReason } : {}),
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
  }

  return new Response(JSON.stringify({ error: 'Streaming TTS unavailable' }), {
    status: 503,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
