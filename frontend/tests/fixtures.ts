import { test as base, expect, type Page, type WebSocketRoute } from '@playwright/test';

export async function mockServices(page: Page) {
  const messages: Array<string | Buffer> = [];
  let socket: WebSocketRoute | undefined;
  let endResult: unknown;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/export-pdf') {
      await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n% Synthetic fixture\n' });
      return;
    }
    const responses: Record<string, unknown> = {
      '/api/auth/login': { access_token: 'synthetic-test-token', token_type: 'bearer' },
      '/api/auth/register': { access_token: 'synthetic-test-token', token_type: 'bearer' },
      '/api/auth/me': { id: 1, email: 'candidate@example.test' },
      '/api/dashboard/history': [],
      '/api/dashboard/analytics': { total_interviews: 0, average_score: 0 },
      '/api/parse-jd': { text: 'Build accessible web applications.' },
    };
    if (!(path in responses)) throw new Error(`Add an explicit HTTP fixture for ${path}`);
    await route.fulfill({ json: responses[path] });
  });
  await page.routeWebSocket('**/ws/interview', ws => {
    socket = ws;
    ws.onMessage(message => {
      messages.push(message);
      if (typeof message === 'string' && JSON.parse(message).type === 'start') {
        ws.send(JSON.stringify({ type: 'session_id', session_id: 'synthetic-session' }));
      }
      if (typeof message === 'string' && JSON.parse(message).type === 'end' && endResult) {
        ws.send(JSON.stringify({ type: 'scorecard', data: endResult }));
      }
    });
  });
  return {
    messages,
    send: (event: unknown) => socket!.send(JSON.stringify(event)),
    audio: (pcm: Buffer) => socket!.send(pcm),
    close: () => socket!.close(),
    feedbackOnEnd: (result: unknown) => { endResult = result; },
  };
}

export const test = base.extend<{ service: Awaited<ReturnType<typeof mockServices>> }>({
  service: async ({ page }, use) => { await use(await mockServices(page)); },
});
export { expect };
