/**
 * Chunk-safe SSE parser for fetch ReadableStream responses (F6 Coach Chat).
 * Handles chunks that split a line or event boundary arbitrarily.
 */
export interface ParsedSseEvent {
  event: string;
  data: string;
}

export function createSseParser(onEvent: (ev: ParsedSseEvent) => void): (chunk: string) => void {
  let buffer = '';
  let currentEvent = 'message';
  let dataLines: string[] = [];

  const flush = (): void => {
    if (dataLines.length > 0) {
      onEvent({ event: currentEvent, data: dataLines.join('\n') });
    }
    currentEvent = 'message';
    dataLines = [];
  };

  return (chunk: string): void => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (line === '') {
        flush();
      } else if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
  };
}
