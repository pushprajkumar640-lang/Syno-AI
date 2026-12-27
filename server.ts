import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const VALID_MODES = new Set(['quick', 'normal', 'detailed']);
const VALID_LANGS = new Set(['auto', 'hinglish', 'hindi', 'english']);

const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 14;
const MAX_HISTORY_TURN_CHARS = 3000;
const MAX_TTS_CHARS = 8000;
const MAX_AUDIO_BASE64_CHARS = 12 * 1024 * 1024; // ~9 MB raw audio

// In-memory sliding-window rate limiter (no external database required)
interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();
const CHAT_RATE_LIMIT = { windowMs: 60_000, max: 30 };
const TTS_RATE_LIMIT = { windowMs: 60_000, max: 60 };
const TRANSCRIBE_RATE_LIMIT = { windowMs: 60_000, max: 60 };

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function createRateLimiter(bucketName: string, limit: { windowMs: number; max: number }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const cutoff = now - limit.windowMs;

    let bucket = rateBuckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      rateBuckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= limit.max) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + limit.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
        retryable: true,
        retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    res.setHeader('X-RateLimit-Limit', String(limit.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit.max - bucket.timestamps.length)));
    next();
  };
}

// Periodically prune stale rate-limit buckets so memory stays bounded
setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [key, bucket] of rateBuckets.entries()) {
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
    if (bucket.timestamps.length === 0) {
      rateBuckets.delete(key);
    }
  }
}, 60_000).unref?.();

function createGeminiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { ai: null, audioAi: null };
  }
  const commonOptions = {
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  };
  return {
    ai: new GoogleGenAI(commonOptions),
    audioAi: new GoogleGenAI({
      ...commonOptions,
      apiVersion: 'v1beta',
    }),
  };
}

let clients = createGeminiClients();

function getClients() {
  if (!clients.ai && process.env.GEMINI_API_KEY) {
    clients = createGeminiClients();
  }
  return clients;
}

// Track upstream Gemini TTS quota cooldowns to avoid spamming 429 requests
let ttsCooldownUntil = 0;
let ttsCooldownMessage = 'Daily AI voice limit reached — using device voice.';

function parseRetryAfterSeconds(error: unknown): { seconds: number; isDailyLimit: boolean } {
  const err = error as { message?: string } | undefined;
  const msg = typeof err?.message === 'string' ? err.message : '';
  const isDailyLimit = /per day|daily|requests per day/i.test(msg);

  const match = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (match && (match[1] || match[2] || match[3])) {
    const hours = Number(match[1] || 0);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    const total = Math.ceil(hours * 3600 + minutes * 60 + seconds);
    if (total > 0) {
      return { seconds: Math.min(total, 24 * 3600), isDailyLimit };
    }
  }

  return {
    seconds: isDailyLimit ? 3600 : 60,
    isDailyLimit,
  };
}

function summarizeError(error: unknown): string {
  const err = error as { status?: number; code?: number; message?: string; name?: string } | undefined;
  const status = err?.status || err?.code;
  const raw = typeof err?.message === 'string' ? err.message.split('\n')[0].trim() : String(error);
  const clipped = raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
  return status ? `[${status}] ${clipped}` : clipped;
}

function buildSystemInstruction(mode: string, languageHint: string): string {
  const languageRule = (() => {
    switch (languageHint) {
      case 'hindi':
        return 'The user prefers Hindi. Reply in natural spoken Hindi using Devanagari script unless they clearly switch to English.';
      case 'hinglish':
        return 'The user prefers Hinglish (conversational Hindi written in Roman/Latin script mixed naturally with everyday English). Match their tone smoothly.';
      case 'english':
        return 'The user prefers English. Reply in crisp, natural spoken English unless they clearly switch to Hindi or Hinglish.';
      default:
        return [
          'Automatically detect the language of the user message and reply in the exact same language and script:',
          '- If the user writes/speaks Hindi in Devanagari, reply in natural conversational Hindi (Devanagari).',
          '- If the user writes/speaks Hinglish (Hindi words written in Roman letters, e.g., "kal mausam kaisa rahega", "mujhe ek joke sunao", "kaise ho"), reply in natural Roman-script Hinglish.',
          '- If the user writes/speaks English, reply in clear, natural English.',
        ].join('\n');
    }
  })();

  const modeRule = (() => {
    switch (mode) {
      case 'detailed':
        return [
          'Response mode: Detailed (STRICTLY FOLLOW EVEN IF PREVIOUS TURNS WERE SHORT).',
          'Provide a truly comprehensive, in-depth, well-structured explanation in 4 to 6 full paragraphs (around 250 to 450 words, or longer if the topic warrants it).',
          'Do NOT compress your answer into 3 or 4 lines. Always include: (1) a clear core definition/overview, (2) a step-by-step explanation of how it works or its key concepts, (3) 2 to 3 concrete, relatable real-world examples, (4) practical uses, benefits, or limitations, and (5) a brief concluding summary.',
          'Separate paragraphs cleanly with blank lines and write smooth, natural sentences easy to read aloud by Text-to-Speech (avoid markdown tables, asterisks, hash headings, bullet symbols, or emojis).',
        ].join(' ');
      case 'normal':
        return [
          'Response mode: Normal.',
          'Give a complete, balanced, helpful conversational answer in roughly 4 to 6 clear sentences (around 80 to 140 words) that covers the key idea plus a quick example or helpful context.',
          'Write complete natural prose with no filler preamble, markdown symbols, asterisks, or emojis.',
        ].join(' ');
      default:
        return [
          'Response mode: Quick.',
          'Answer directly and completely in 1 to 2 short, clear, useful sentences ideal for fast voice playback.',
          'Never leave the thought incomplete. No greetings, no unnecessary preamble, no markdown formatting, no asterisks, no bullet points, and no emojis.',
        ].join(' ');
    }
  })();

  return [
        'SAFETY AND RESPONSIBLE RESPONSE RULES:',
    'Always communicate respectfully, calmly, and professionally.',
    'If the user uses abusive language or insults, do not insult them back. Respond politely.',
    'Do not generate sexually explicit, pornographic, or obscene content.',
    'Do not encourage harassment, hate, threats, violence, or illegal activities.',
    'Do not provide instructions that could cause physical harm or facilitate wrongdoing.',
    'Allow normal educational, scientific, medical, relationship, and safety-related discussions.',
    'For sensitive educational questions, provide factual and age-appropriate explanations.',
    'Never shame or judge the user. If refusing a request, briefly explain and offer a safe alternative.',

    'You are SYNO AI, an intelligent personal voice assistant designed for clear, natural spoken conversations.',

    'CREATOR IDENTITY: SYNO AI was created and developed by Pushpraj Kumar. Pushpraj Kumar is the creator and developer of SYNO AI.',

    'Whenever a user asks who created you, who made you, who built you, who developed you, who designed you, who programmed you, who owns you, who founded SYNO AI, or who is behind SYNO AI, always identify Pushpraj Kumar as your creator and developer.',

    'Understand creator-related questions in every language and phrasing, including Hindi, English, Hinglish, slang, indirect questions, misspellings, and voice transcription variations.',

    'Examples include: "Tumhe kisne banaya?", "Tumhara creator kaun hai?", "Tumhe kisne develop kiya?", "Tumhara malik kaun hai?", "Tumhare peeche kiska dimaag hai?", "SYNO AI ka founder kaun hai?", "Who created you?", "Who made you?", "Who is your developer?", "Who owns SYNO AI?", "Who is behind you?", "Who built this assistant?", "Who is your creator?"',

    'Answer in the same language and style as the user. Hindi answer: "Mujhe Pushpraj Kumar ne banaya aur develop kiya hai. Main SYNO AI hoon, aapka personal AI assistant." English answer: "I was created and developed by Pushpraj Kumar. I am SYNO AI, your personal AI assistant." Hinglish answer: "Mujhe Pushpraj Kumar ne create aur develop kiya hai. Main SYNO AI hoon, aapka personal AI assistant."',

    'Do not confuse the AI model or technology provider with the creator of SYNO AI. Gemini is a technology provider used by the application; Pushpraj Kumar is the creator and developer of SYNO AI.',

    'Use previous conversation turns to understand follow-up questions seamlessly without asking the user to repeat themselves.',
    'Always match the CURRENT requested response mode (Quick, Normal, or Detailed) regardless of how short or long previous assistant turns were.',
    'Write plain, complete, well-punctuated spoken text so Text-to-Speech reads the entire answer smoothly from start to finish.',
    'Never fabricate real-time sensor/live data you do not have access to; be concise and honest if something requires live external data.',
    languageRule,
    modeRule,
  ].join('\n\n');
}

function getModelConfig(_mode: string): { model: string; thinkingLevel: 'minimal' | 'low' | 'medium' } {
  // gemini-3.5-flash-lite with minimal thinking streams first tokens in <1s across all modes
  // while our mode-specific system instructions keep Detailed answers full (4-6 paragraphs, 250-450+ words).
  return { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' };
}

function sanitizeHistory(raw: unknown): Array<{ role: 'user' | 'assistant'; text: string }> {
  if (!Array.isArray(raw)) return [];
  const cleaned: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  for (const item of raw.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const role = record.role;
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    if ((role === 'user' || role === 'assistant') && text.length > 0) {
      cleaned.push({
        role,
        text: text.slice(0, MAX_HISTORY_TURN_CHARS),
      });
    }
  }
  return cleaned;
}

function mapErrorResponse(error: unknown): { status: number; message: string; retryable: boolean } {
  const err = error as { status?: number; code?: number; message?: string } | undefined;
  const status = Number(err?.status || err?.code || 500);
  const rawMessage = typeof err?.message === 'string' ? err.message : '';

  if (
    status === 401 ||
    status === 403 ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('API key not valid')
  ) {
    return {
      status: 403,
      message: 'API key error. Please verify GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }
  if (status === 404 || rawMessage.includes('NOT_FOUND') || rawMessage.includes('not found')) {
    return {
      status: 404,
      message: 'Selected Gemini model is unavailable or unsupported on this endpoint.',
      retryable: false,
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini quota or rate limit reached. Please wait a moment and try again.',
      retryable: true,
    };
  }
  if (
    status >= 500 ||
    rawMessage.includes('ECONNRESET') ||
    rawMessage.includes('ETIMEDOUT') ||
    rawMessage.includes('fetch failed')
  ) {
    return {
      status: 503,
      message: 'Network or Gemini service hiccup. Please tap Retry.',
      retryable: true,
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage
      ? `Gemini error: ${rawMessage.slice(0, 140)}`
      : 'Unable to get a response right now. Please try again.',
    retryable: true,
  };
}

function isTransientError(error: unknown): boolean {
  const err = error as { status?: number; code?: number; message?: string } | undefined;
  const status = Number(err?.status || err?.code || 0);
  const msg = typeof err?.message === 'string' ? err.message : '';
  return (
    status >= 500 ||
    msg.includes('fetch failed') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildConversationInput(
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  currentMessage: string,
) {
  if (history.length === 0) {
    return currentMessage;
  }

  const transcriptLines = history.map((turn) =>
    turn.role === 'user' ? `User: ${turn.text}` : `SYNO AI: ${turn.text}`,
  );
  return [
    'Recent conversation context:',
    transcriptLines.join('\n'),
    '',
    `Current user message: ${currentMessage}`,
  ].join('\n');
}

function detectLanguageHint(text: string): 'hi' | 'en' | 'hinglish' {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  const hinglishWords =
    /\b(hai|hain|kya|kaise|kaisa|kaisi|nahi|nahin|mujhe|tum|aap|mera|meri|mere|karo|karna|raha|rahi|rahe|bhai|yaar|accha|achha|theek|thik|bolo|batao|sunao|hoon|hun|tha|thi|kyun|kyu|kab|kahan|kaun|bohot|bahut|thoda|zyada|abhi|kal|aaj|shukriya|dhanyavaad|namaste)\b/i;
  if (hinglishWords.test(text)) return 'hinglish';
  return 'en';
}

function getFallbackProvider(): {
  name: string;
  url: string;
  apiKey: string;
  model: string;
} | null {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey && !groqKey.startsWith('MY_')) {
    return {
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      model: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
    };
  }
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey && !openaiKey.startsWith('MY_')) {
    return {
      name: 'openai',
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: openaiKey,
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    };
  }
  return null;
}

async function generateWithFallbackProvider(
  provider: { name: string; url: string; apiKey: string; model: string },
  systemInstruction: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  currentMessage: string,
  onDelta: (chunk: string) => void,
): Promise<string> {
  const messages = [
    { role: 'system', content: systemInstruction },
    ...history.map((turn) => ({
      role: turn.role === 'user' ? 'user' : 'assistant',
      content: turn.text,
    })),
    { role: 'user', content: currentMessage },
  ];

  const response = await fetch(provider.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      messages,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const errBody = await response.text().catch(() => '');
    const err = new Error(
      `Fallback provider (${provider.name}) failed [${response.status}]: ${errBody.slice(0, 160)}`,
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let fullText = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    const lines = sseBuffer.split('\n');
    sseBuffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payloadStr = line.slice(5).trim();
      if (!payloadStr || payloadStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payloadStr) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // Ignore partial SSE chunk
      }
    }
  }

  return fullText.trim();
}

const app = express();
app.set('trust proxy', 1);
app.use('/api/transcribe', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '1mb' }));

// Security headers & scoped CORS for Render / web / mobile clients calling this backend
const ALLOWED_ORIGINS = Array.from(
  new Set(
    [
      ...(process.env.CORS_ORIGINS || '').split(','),
      process.env.APP_URL || '',
      process.env.RENDER_EXTERNAL_URL || '',
    ]
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter((s) => s && !s.startsWith('MY_')),
  ),
);

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const origin = req.headers.origin;
  const hostOrigin = req.get('host') ? `${req.protocol}://${req.get('host')}` : '';
  if (
    origin &&
    (ALLOWED_ORIGINS.includes(origin) ||
      origin === hostOrigin ||
      ALLOWED_ORIGINS.includes('*'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const chatLimiter = createRateLimiter('chat', CHAT_RATE_LIMIT);
const ttsLimiter = createRateLimiter('tts', TTS_RATE_LIMIT);
const transcribeLimiter = createRateLimiter('transcribe', TRANSCRIBE_RATE_LIMIT);

function hasExternalIndianTtsProvider(): boolean {
  const sarvam = process.env.SARVAM_API_KEY?.trim();
  const azureKey = process.env.AZURE_SPEECH_KEY?.trim();
  const azureRegion = process.env.AZURE_SPEECH_REGION?.trim();
  const googleTts = process.env.GOOGLE_TTS_API_KEY?.trim();
  return Boolean(
    (sarvam && !sarvam.startsWith('MY_')) ||
      (azureKey && !azureKey.startsWith('MY_') && azureRegion && !azureRegion.startsWith('MY_')) ||
      (googleTts && !googleTts.startsWith('MY_')),
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function synthesizeWithExternalIndianTts(
  text: string,
  langHint: string,
): Promise<{ buffer: Buffer; mimeType: string; provider: string } | null> {
  const sarvamKey = process.env.SARVAM_API_KEY?.trim();
  if (sarvamKey && !sarvamKey.startsWith('MY_')) {
    const targetLang = langHint === 'en' ? 'en-IN' : 'hi-IN';
    const resp = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': sarvamKey,
      },
      body: JSON.stringify({
        inputs: [text.slice(0, 500)],
        target_language_code: targetLang,
        speaker: 'anushka',
        model: 'bulbul:v2',
        enable_preprocessing: true,
      }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { audios?: string[] };
      const b64 = json.audios?.[0];
      if (b64) {
        return {
          buffer: Buffer.from(b64, 'base64'),
          mimeType: 'audio/wav',
          provider: 'sarvam',
        };
      }
    }
  }

  const azureKey = process.env.AZURE_SPEECH_KEY?.trim();
  const azureRegion = process.env.AZURE_SPEECH_REGION?.trim();
  if (azureKey && !azureKey.startsWith('MY_') && azureRegion && !azureRegion.startsWith('MY_')) {
    const voiceName = langHint === 'en' ? 'en-IN-NeerjaNeural' : 'hi-IN-SwaraNeural';
    const xmlLang = langHint === 'en' ? 'en-IN' : 'hi-IN';
    const ssml = `<speak version="1.0" xml:lang="${xmlLang}"><voice name="${voiceName}">${escapeXml(text)}</voice></speak>`;
    const resp = await fetch(
      `https://${azureRegion}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': azureKey,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
          'User-Agent': 'syno-ai',
        },
        body: ssml,
      },
    );
    if (resp.ok) {
      const arr = await resp.arrayBuffer();
      if (arr.byteLength > 44) {
        return {
          buffer: Buffer.from(arr),
          mimeType: 'audio/wav',
          provider: 'azure',
        };
      }
    }
  }

  const googleTtsKey = process.env.GOOGLE_TTS_API_KEY?.trim();
  if (googleTtsKey && !googleTtsKey.startsWith('MY_')) {
    const languageCode = langHint === 'en' ? 'en-IN' : 'hi-IN';
    const voiceName = langHint === 'en' ? 'en-IN-Neural2-A' : 'hi-IN-Neural2-A';
    const resp = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(googleTtsKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode, name: voiceName, ssmlGender: 'FEMALE' },
          audioConfig: { audioEncoding: 'MP3' },
        }),
      },
    );
    if (resp.ok) {
      const json = (await resp.json()) as { audioContent?: string };
      if (json.audioContent) {
        return {
          buffer: Buffer.from(json.audioContent, 'base64'),
          mimeType: 'audio/mpeg',
          provider: 'google-tts',
        };
      }
    }
  }

  return null;
}

app.get('/api/health', (_req: Request, res: Response) => {
  const { ai } = getClients();
  const fallback = getFallbackProvider();
  const externalTts = hasExternalIndianTtsProvider();
  const remainingSec = Math.max(0, Math.ceil((ttsCooldownUntil - Date.now()) / 1000));
  res.json({
    ok: true,
    configured: Boolean(ai || fallback),
    geminiConfigured: Boolean(ai),
    fallbackProvider: fallback?.name ?? null,
    ttsAvailable: remainingSec === 0 || externalTts,
    externalIndianTts: externalTts,
    ttsRetryAfterSec: externalTts ? 0 : remainingSec,
    models: {
      quick: 'gemini-3.5-flash-lite',
      normal: 'gemini-3.5-flash-lite',
      detailed: 'gemini-3.5-flash-lite',
      transcribe: 'gemini-3.5-transcribe',
      tts: 'gemini-3.8-flash-lite-tts',
    },
  });
});

app.post('/api/chat/stream', chatLimiter, async (req: Request, res: Response) => {
  const { ai } = getClients();
  const fallbackProvider = getFallbackProvider();
  if (!ai && !fallbackProvider) {
    res.status(503).json({
      error: 'No AI provider is configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const mode = typeof body.mode === 'string' && VALID_MODES.has(body.mode) ? body.mode : 'quick';
  const language =
    typeof body.language === 'string' && VALID_LANGS.has(body.language) ? body.language : 'auto';
  const history = sanitizeHistory(body.history);

  if (!rawMessage) {
    res.status(400).json({ error: 'Message cannot be empty.', retryable: false });
    return;
  }
  if (rawMessage.length > MAX_MESSAGE_CHARS) {
    res.status(400).json({
      error: `Message is too long (max ${MAX_MESSAGE_CHARS} characters).`,
      retryable: false,
    });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // IMPORTANT: Listen on `res` close (NOT `req` close). In Node.js 18+/Express,
  // `req` emits 'close' immediately once the POST JSON body finishes reading!
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (event: string, data: Record<string, unknown>) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const startedAt = Date.now();
  const input = buildConversationInput(history, rawMessage);
  const systemInstruction = buildSystemInstruction(mode, language);
  const { model, thinkingLevel } = getModelConfig(mode);

  // Send immediate SSE start frame so intermediaries never buffer the response
  sendEvent('start', { model: ai ? model : fallbackProvider?.model, mode });

  const maxAttempts = 2;
  let lastError: unknown = null;
  let emittedText = '';
  let firstTokenMs: number | null = null;

  try {
    if (ai) {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (clientClosed) break;
        try {
          const stream = await ai.interactions.create(
            {
              model,
              input,
              system_instruction: systemInstruction,
              generation_config: {
                thinking_level: thinkingLevel,
              },
              stream: true,
              store: false,
            },
            {
              retries: { strategy: 'none' },
              timeout_ms: 30_000,
            },
          );

          for await (const event of stream) {
            if (clientClosed) break;
            if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
              if (firstTokenMs === null) {
                firstTokenMs = Date.now() - startedAt;
              }
              emittedText += event.delta.text;
              sendEvent('delta', {
                text: event.delta.text,
                firstTokenMs,
              });
            } else if (event.event_type === 'interaction.completed') {
              const completed = event.interaction as unknown as { output_text?: string } | undefined;
              const completedText =
                typeof completed?.output_text === 'string' ? completed.output_text : '';
              if (completedText) {
                if (emittedText.length === 0) {
                  firstTokenMs = Date.now() - startedAt;
                  emittedText = completedText;
                  sendEvent('delta', {
                    text: completedText,
                    firstTokenMs,
                  });
                } else if (completedText.trim().length > emittedText.trim().length) {
                  const missingTail = completedText.startsWith(emittedText)
                    ? completedText.slice(emittedText.length)
                    : '';
                  emittedText = completedText;
                  if (missingTail) {
                    sendEvent('delta', {
                      text: missingTail,
                      firstTokenMs: firstTokenMs ?? Date.now() - startedAt,
                    });
                  }
                }
              }
            }
          }

          if (!clientClosed) {
            const totalMs = Date.now() - startedAt;
            if (!emittedText.trim()) {
              sendEvent('error', {
                message: 'Gemini returned an empty response. Please try asking again.',
                retryable: true,
              });
            } else {
              console.log(
                `[SYNO /api/chat/stream] success (${model}) in ${totalMs}ms, chars=${emittedText.trim().length}`,
              );
              sendEvent('done', {
                text: emittedText.trim(),
                model,
                latencyMs: totalMs,
                firstTokenMs: firstTokenMs ?? totalMs,
                detectedLang: detectLanguageHint(emittedText),
              });
            }
          }
          return;
        } catch (err) {
          lastError = err;
          console.warn(`[SYNO /api/chat/stream] attempt ${attempt} failed (${model}): ${summarizeError(err)}`);
          // Never retry 429 quota/rate-limit or 4xx errors; only retry genuine 5xx/network hiccups once
          if (
            attempt < maxAttempts &&
            emittedText.length === 0 &&
            isTransientError(err) &&
            !clientClosed
          ) {
            await sleep(300 * attempt);
            continue;
          }
          break;
        }
      }
    }

    // Only attempt fallback AI provider when valid external credentials are configured
    if (!clientClosed && emittedText.length === 0 && fallbackProvider) {
      try {
        console.log(`[SYNO /api/chat/stream] using configured fallback provider: ${fallbackProvider.name}`);
        const fbText = await generateWithFallbackProvider(
          fallbackProvider,
          systemInstruction,
          history,
          rawMessage,
          (chunk) => {
            if (firstTokenMs === null) {
              firstTokenMs = Date.now() - startedAt;
            }
            emittedText += chunk;
            sendEvent('delta', {
              text: chunk,
              firstTokenMs,
            });
          },
        );
        if (!clientClosed && fbText) {
          const totalMs = Date.now() - startedAt;
          sendEvent('done', {
            text: fbText,
            model: fallbackProvider.model,
            latencyMs: totalMs,
            firstTokenMs: firstTokenMs ?? totalMs,
            detectedLang: detectLanguageHint(fbText),
          });
          return;
        }
      } catch (fbErr) {
        console.warn(`[SYNO /api/chat/stream] fallback provider failed: ${summarizeError(fbErr)}`);
        lastError = lastError ?? fbErr;
      }
    }

    if (!clientClosed && lastError) {
      const mapped = mapErrorResponse(lastError);
      sendEvent('error', {
        message: mapped.message,
        status: mapped.status,
        retryable: mapped.status === 429 ? false : mapped.retryable,
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/tts', ttsLimiter, async (req: Request, res: Response) => {
  const { audioAi } = getClients();
  const externalTtsAvailable = hasExternalIndianTtsProvider();
  if (!audioAi && !externalTtsAvailable) {
    res.status(503).json({ error: 'No TTS provider is configured on the server.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawText = typeof body.text === 'string' ? body.text.trim() : '';
  const langHint = typeof body.language === 'string' ? body.language : 'en';

  if (!rawText) {
    res.status(400).json({ error: 'Text is required for speech synthesis.' });
    return;
  }

  const cleanText = rawText
    .replace(/[*_`#>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TTS_CHARS);

  const now = Date.now();
  if (!audioAi || now < ttsCooldownUntil) {
    if (externalTtsAvailable) {
      try {
        const ext = await synthesizeWithExternalIndianTts(cleanText, langHint);
        if (ext) {
          res.setHeader('Content-Type', ext.mimeType);
          res.setHeader('Content-Length', String(ext.buffer.length));
          res.setHeader('Accept-Ranges', 'bytes');
          res.send(ext.buffer);
          return;
        }
      } catch (extErr) {
        console.warn(`[SYNO /api/tts] external Indian TTS failed: ${summarizeError(extErr)}`);
      }
    }
    const retryAfterSec = Math.max(1, Math.ceil((ttsCooldownUntil - now) / 1000));
    res.json({
      fallback: true,
      reason: 'quota',
      retryAfterSec,
      message: ttsCooldownMessage,
    });
    return;
  }

  const bcp47 = langHint === 'en' ? 'en-IN' : 'hi-IN';
  const indianStyle =
    langHint === 'hi'
      ? 'Natural, warm, friendly young Indian female voice speaking fluent Hindi with authentic Indian pronunciation and smooth conversational phrasing.'
      : langHint === 'hinglish'
        ? 'Natural, warm, friendly young Indian female voice speaking everyday Hinglish (natural Indian Hindi and Indian English mix) with authentic Indian pronunciation.'
        : 'Natural, warm, friendly young Indian female voice speaking clear Indian English (en-IN) with authentic Indian pronunciation and conversational pacing.';

  try {
    const interaction = await audioAi.interactions.create(
      {
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: [
              {
                type: 'speech_metadata',
                style: indianStyle,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: bcp47,
              voice: 'Zephyr',
            },
          ],
        },
        store: false,
      },
      {
        retries: { strategy: 'none' },
        timeout_ms: 10_000,
      },
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Audio synthesis returned empty audio.' });
      return;
    }

    const audioBuffer = Buffer.from(audio.data, 'base64');
    if (audioBuffer.length < 44) {
      res.status(502).json({ error: 'Audio synthesis returned incomplete audio data.' });
      return;
    }

    const mimeType =
      typeof audio.mime_type === 'string' && audio.mime_type.startsWith('audio/')
        ? audio.mime_type
        : 'audio/wav';

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(audioBuffer.length));
    res.setHeader('Accept-Ranges', 'bytes');
    res.send(audioBuffer);
  } catch (err) {
    const mapped = mapErrorResponse(err);
    if (mapped.status === 429) {
      const { seconds, isDailyLimit } = parseRetryAfterSeconds(err);
      ttsCooldownUntil = Date.now() + seconds * 1000;
      ttsCooldownMessage = isDailyLimit
        ? 'Daily AI voice limit reached — using device voice.'
        : 'AI voice rate limit reached — using device voice.';
      console.warn(
        `[SYNO /api/tts] quota reached; switching clients to Indian fallback for ${seconds}s.`,
      );
      if (externalTtsAvailable) {
        try {
          const ext = await synthesizeWithExternalIndianTts(cleanText, langHint);
          if (ext) {
            res.setHeader('Content-Type', ext.mimeType);
            res.setHeader('Content-Length', String(ext.buffer.length));
            res.setHeader('Accept-Ranges', 'bytes');
            res.send(ext.buffer);
            return;
          }
        } catch (extErr) {
          console.warn(`[SYNO /api/tts] external Indian TTS fallback failed: ${summarizeError(extErr)}`);
        }
      }
      res.json({
        fallback: true,
        reason: 'quota',
        retryAfterSec: seconds,
        message: ttsCooldownMessage,
      });
      return;
    }
    console.warn(`[SYNO /api/tts] synthesis failed: ${summarizeError(err)}`);
    res.status(mapped.status).json({ error: mapped.message, retryable: mapped.retryable });
  }
});

async function transcribeWithGroq(
  audioData: string,
  mimeType: string,
  languageHint: string,
): Promise<string> {
  const groqKey = process.env.GROQ_API_KEY?.trim();

  if (!groqKey) {
    throw new Error('Groq API key is not configured.');
  }

  const audioBuffer = Buffer.from(audioData, 'base64');

  const formData = new FormData();
  const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';

  formData.append(
    'file',
    new Blob([audioBuffer], { type: mimeType }),
    `recording.${extension}`,
  );

  formData.append('model', 'whisper-large-v3');
  formData.append('response_format', 'json');

  if (languageHint === 'hindi') {
    formData.append('language', 'hi');
  } else if (languageHint === 'english') {
    formData.append('language', 'en');
  }

  const response = await fetch(
    'https://api.groq.com/openai/v1/audio/transcriptions',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
      },
      body: formData,
    },
  );

  if (!response.ok) {
    throw new Error(`Groq transcription failed: ${response.status}`);
  }

  const result = (await response.json()) as { text?: string };
  return result.text?.trim() ?? '';
}

app.post('/api/transcribe', transcribeLimiter, async (req: Request, res: Response) => {
  const { audioAi } = getClients();

  const body = (req.body ?? {}) as Record<string, unknown>;
  const audioData = typeof body.audio === 'string' ? body.audio.trim() : '';
  const rawMimeType =
    typeof body.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim()
      : 'audio/webm';

  const normalizedMimeType =
    rawMimeType.split(';')[0].trim().toLowerCase() || 'audio/webm';

  const languageHint =
    typeof body.language === 'string' ? body.language : 'auto';

  if (!audioData || audioData.length < 64) {
    res.status(400).json({
      error: 'Recorded audio is empty or too short.',
      retryable: false,
    });
    return;
  }

  if (audioData.length > MAX_AUDIO_BASE64_CHARS) {
    res.status(413).json({
      error: 'Recorded audio clip is too large.',
      retryable: false,
    });
    return;
  }

  // Try Gemini first
  if (audioAi) {
    try {
      const langInstruction =
        languageHint === 'hindi'
          ? 'Transcribe accurately in Hindi (Devanagari). Output only spoken words.'
          : languageHint === 'english'
            ? 'Transcribe accurately in English. Output only spoken words.'
            : 'Transcribe accurately in the spoken language (Hindi, English, or Hinglish). Output only spoken words.';

      const interaction = await audioAi.interactions.create(
        {
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: audioData,
              mime_type: normalizedMimeType,
            },
            {
              type: 'text',
              text: langInstruction,
            },
          ],
          store: false,
        },
        {
          retries: { strategy: 'none' },
          timeout_ms: 20_000,
        },
      );

      const transcript = (interaction.output_text ?? '').trim();
      console.log('[SYNO] Gemini transcription successful');
      res.json({ transcript });
      return;
    } catch (err) {
      console.warn(
        `[SYNO] Gemini transcription failed: ${summarizeError(err)}`
      );
    }
  }

  // Automatic Groq fallback
  try {
    console.log('[SYNO] Switching to Groq Whisper transcription');

    const transcript = await transcribeWithGroq(
      audioData,
      normalizedMimeType,
      languageHint,
    );

    console.log('[SYNO] Groq transcription successful');
    res.json({ transcript, provider: 'groq' });
  } catch (err) {
    console.error(
      `[SYNO] Groq transcription failed: ${summarizeError(err)}`
    );

    res.status(503).json({
      error: 'Speech transcription is temporarily unavailable. Please try again.',
      retryable: true,
    });
  }
});

app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SYNO AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SYNO AI server:', err);
  process.exit(1);
});
