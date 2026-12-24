import type { HistoryTurn, ResponseMode, SpeechLanguage } from '../types';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:3000'
).replace(/\/+$/, '');

export interface StreamChatParams {
  message: string;
  mode: ResponseMode;
  language: SpeechLanguage;
  history: HistoryTurn[];
  onDelta: (chunk: string, firstTokenMs?: number) => void;
  onDone: (payload: {
    text: string;
    latencyMs?: number;
    firstTokenMs?: number;
    detectedLang?: 'hi' | 'en' | 'hinglish';
  }) => void;
  onError: (message: string) => void;
}

/**
 * Progressive SSE streaming over XMLHttpRequest so Android & iOS React Native
 * receive tokens incrementally and start speaking complete sentences immediately.
 */
export function streamSynoChat(params: StreamChatParams): () => void {
  const xhr = new XMLHttpRequest();
  let processedIndex = 0;
  let sseBuffer = '';
  let finished = false;
  let cancelled = false;

  const parseBlock = (block: string) => {
    const lines = block.replace(/\r/g, '').split('\n');
    let eventName = 'message';
    let dataRaw = '';
    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
    }
    if (!dataRaw || eventName === 'start') return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(dataRaw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'delta' && typeof payload.text === 'string') {
      params.onDelta(
        payload.text,
        typeof payload.firstTokenMs === 'number' ? payload.firstTokenMs : undefined,
      );
    } else if (eventName === 'done') {
      finished = true;
      params.onDone({
        text: typeof payload.text === 'string' ? payload.text : '',
        latencyMs: typeof payload.latencyMs === 'number' ? payload.latencyMs : undefined,
        firstTokenMs: typeof payload.firstTokenMs === 'number' ? payload.firstTokenMs : undefined,
        detectedLang:
          payload.detectedLang === 'hi' ||
          payload.detectedLang === 'en' ||
          payload.detectedLang === 'hinglish'
            ? payload.detectedLang
            : undefined,
      });
    } else if (eventName === 'error') {
      finished = true;
      params.onError(
        typeof payload.message === 'string' ? payload.message : 'Unable to get a response.',
      );
    }
  };

  const drainNewChunks = () => {
    if (cancelled) return;
    const text = xhr.responseText || '';
    if (text.length <= processedIndex) return;
    const delta = text.slice(processedIndex).replace(/\r\n/g, '\n');
    processedIndex = text.length;
    sseBuffer += delta;

    const blocks = sseBuffer.split('\n\n');
    sseBuffer = blocks.pop() ?? '';
    for (const block of blocks) {
      if (block.trim()) parseBlock(block);
    }
  };

  xhr.open('POST', `${API_BASE_URL}/api/chat/stream`, true);
  xhr.setRequestHeader('Content-Type', 'application/json');
  xhr.setRequestHeader('Accept', 'text/event-stream');
  xhr.timeout = 45_000;

  xhr.onprogress = () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      drainNewChunks();
    }
  };

  xhr.onload = () => {
    if (cancelled) return;
    if (xhr.status < 200 || xhr.status >= 300) {
      let msg = `Request failed (${xhr.status}). Please retry.`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { error?: string };
        if (parsed?.error) msg = parsed.error;
      } catch {
        // keep default message
      }
      finished = true;
      params.onError(msg);
      return;
    }

    drainNewChunks();
    if (sseBuffer.trim()) parseBlock(sseBuffer);
    if (!finished) {
      params.onError('Stream ended unexpectedly. Please try again.');
    }
  };

  xhr.onerror = () => {
    if (cancelled || finished) return;
    finished = true;
    params.onError('Network error. Check your internet connection and backend URL.');
  };

  xhr.ontimeout = () => {
    if (cancelled || finished) return;
    finished = true;
    params.onError('Connection timed out. Please try again.');
  };

  xhr.send(
    JSON.stringify({
      message: params.message,
      mode: params.mode,
      language: params.language,
      history: params.history,
    }),
  );

  return () => {
    cancelled = true;
    try {
      xhr.abort();
    } catch {
      // ignore
    }
  };
}
