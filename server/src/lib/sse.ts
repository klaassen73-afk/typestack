import type { Response } from 'express';

export interface SseClient {
  send: (event: string, data: unknown) => void;
  close: () => void;
}

export function openSse(res: Response): SseClient {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // disable nginx buffering
  res.flushHeaders?.();

  // Initial newline so proxies forward the first frame promptly.
  res.write('\n');

  // Heartbeat every 25s — keeps connection alive through idle proxies.
  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25_000);

  return {
    send(event: string, data: unknown) {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      clearInterval(heartbeat);
      res.end();
    },
  };
}
