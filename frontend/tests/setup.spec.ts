import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import { observeMedia, expectReleased } from './media-observer';

test('one final start opens one connection and one handshake under StrictMode', async ({ page, service }) => {
  await observeMedia(page);
  const connections: string[] = [];
  page.on('websocket', socket => connections.push(socket.url()));
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).dblclick();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start practice', exact: true })).toHaveCount(0);
  await expect.poll(() => service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start').length).toBe(1);
  await expect.poll(() => service.messages.some(message => Buffer.isBuffer(message))).toBe(true);
  expect(connections).toHaveLength(1);
  expect(await page.evaluate(() => window.observedMedia.streams.filter(stream => stream.active).length)).toBe(1);
  expect(await page.evaluate(() => window.observedMedia.contexts.filter(context => context.state !== 'closed').length)).toBe(2);
});

for (const role of [
  ['Software Engineer', 'software_engineer'], ['Frontend Developer', 'frontend_developer'],
  ['Product Manager', 'product_manager'], ['DevOps Engineer', 'devops_engineer'],
]) {
  for (const difficulty of ['Easy', 'Medium', 'Hard']) {
    test(`${role[0]} / ${difficulty} is selected, summarized and sent unchanged`, async ({ page, service }) => {
      await page.goto('/');
      await page.getByRole('button', { name: new RegExp(role[0]) }).click();
      await expect(page.getByRole('button', { name: new RegExp(role[0]) })).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: difficulty, exact: true }).click();
      await expect(page.getByRole('button', { name: difficulty, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
      await expect(page.getByText(role[0], { exact: true })).toBeVisible();
      await expect(page.getByText(difficulty, { exact: true })).toBeVisible();
      await expect(page.getByText('Not included', { exact: true })).toBeVisible();
      await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Start interview', exact: true }).click();
      await expect.poll(() => service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start').length).toBe(1);
      const start = service.messages.find(message => typeof message === 'string' && JSON.parse(message).type === 'start') as string;
      expect(JSON.parse(start)).toMatchObject({ role_id: role[1], difficulty, job_description: '', voice_name: 'Kore', token: null });
    });
  }
}

test('signed-in setup retains guest draft and sends the selected supported voice', async ({ page, service }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Frontend Developer/ }).click();
  await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('Keep my setup');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('candidate@example.test');
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continue to Practice', exact: true }).click();
  await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Keep my setup');
  await page.getByText('Optional voice settings', { exact: true }).click();
  await page.getByLabel('Interviewer voice', { exact: true }).selectOption('Puck');
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Puck', { exact: true })).toBeVisible();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect.poll(() => service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start').length).toBe(1);
  const start = service.messages.find(message => typeof message === 'string' && JSON.parse(message).type === 'start') as string;
  expect(JSON.parse(start)).toMatchObject({ role_id: 'frontend_developer', job_description: 'Keep my setup', voice_name: 'Puck', token: 'synthetic-test-token' });
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`setup and mic check keyboard accessibility: ${colorScheme} / ${width}`, async ({ page, service }) => {
      void service;
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.getByRole('button', { name: /Software Engineer/ }).focus();
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: /Software Engineer/ })).toHaveAttribute('aria-pressed', 'true');
      await page.getByText('Optional voice settings', { exact: true }).click();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole('button', { name: 'Check microphone', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Mic check' })).toBeFocused();
      await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Start interview', exact: true })).toBeFocused();
      await expect(page.getByRole('button', { name: 'Start interview', exact: true })).toBeInViewport();
      await page.screenshot({ path: `test-results/mic-check-${colorScheme}-${width}.png`, fullPage: true });
      expect(errors).toEqual([]);
    });
  }
}

test('microphone denial can retry after permission changes and Back releases real media', async ({ page, context, service, baseURL }) => {
  void service;
  await observeMedia(page);
  const cdp = await context.newCDPSession(page);
  const { targetInfo: { browserContextId } } = await cdp.send('Target.getTargetInfo');
  await cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'denied', origin: baseURL, browserContextId });
  await page.goto('/');
  expect(await page.evaluate(() => window.observedMedia.streams.length)).toBe(0);
  await page.getByRole('button', { name: /DevOps Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Allow microphone access');
  await expect(page.getByRole('button', { name: 'Start interview', exact: true })).toBeDisabled();
  await expectReleased(page);
  await cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: baseURL, browserContextId });
  await page.getByRole('button', { name: 'Retry microphone' }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await expect.poll(() => page.getByLabel('Microphone input level').evaluate(element => (element as HTMLMeterElement).value)).toBeGreaterThan(3);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expectReleased(page);
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expectReleased(page);
});

test('failed capture rolls back audio and Retry starts once with the same draft', async ({ page, context, service, baseURL }) => {
  await observeMedia(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Product Manager/ }).click();
  await page.getByRole('button', { name: 'Easy', exact: true }).click();
  await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('Lead a product launch');
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const { targetInfo: { browserContextId } } = await cdp.send('Target.getTargetInfo');
  await cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'denied', origin: baseURL, browserContextId });
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Could not start audio');
  await expectReleased(page);
  expect(service.messages).toHaveLength(0);
  await cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: baseURL, browserContextId });
  await page.getByRole('button', { name: 'Retry start', exact: true }).dblclick();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  const starts = service.messages.filter((message): message is string => typeof message === 'string' && JSON.parse(message).type === 'start');
  expect(starts).toHaveLength(1);
  expect(JSON.parse(starts[0])).toMatchObject({ role_id: 'product_manager', difficulty: 'Easy', job_description: 'Lead a product launch' });
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.getByRole('button', { name: 'Leave interview', exact: true }).click();
  await expectReleased(page);
  await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Lead a product launch');
});

test('server start error releases capture and playback, then Back preserves settings', async ({ page, service }) => {
  void service;
  await observeMedia(page);
  await page.routeWebSocket('**/ws/interview', ws => ws.onMessage(message => {
    if (typeof message === 'string' && JSON.parse(message).type === 'start') ws.send(JSON.stringify({ type: 'error', message: 'Synthetic unavailable service' }));
  }));
  await page.goto('/');
  await page.getByRole('button', { name: /Frontend Developer/ }).click();
  await page.getByRole('button', { name: 'Hard', exact: true }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Server error: Synthetic unavailable service');
  await expectReleased(page);
  await page.getByRole('button', { name: 'Back to setup', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Frontend Developer/ })).toHaveAttribute('aria-pressed', 'true');
});

test('connection closing before start acknowledgement releases media and allows explicit retry', async ({ page, service }) => {
  void service;
  await observeMedia(page);
  let attempts = 0;
  await page.routeWebSocket('**/ws/interview', ws => {
    attempts++;
    ws.onMessage(message => {
      if (typeof message !== 'string' || JSON.parse(message).type !== 'start') return;
      if (attempts === 1) ws.close({ code: 1011, reason: 'Synthetic start failure' });
      else ws.send(JSON.stringify({ type: 'session_id', session_id: 'retried-start' }));
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('connection');
  await expectReleased(page);
  expect(attempts).toBe(1);
  await page.getByRole('button', { name: 'Retry start', exact: true }).click();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  expect(attempts).toBe(2);
});

test('navigation cancels pending real acquisition in both check and interview', async ({ page, service }) => {
  await observeMedia(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.evaluate(() => { window.holdMedia = true; });
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start interview', exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => window.releaseMedia.length)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.evaluate(() => { window.holdMedia = false; window.releaseMedia.splice(0).forEach(release => release()); });
  await expectReleased(page);
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.evaluate(() => { window.holdMedia = true; });
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.releaseMedia.length)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.getByRole('button', { name: 'Leave interview', exact: true }).click();
  await page.evaluate(() => { window.holdMedia = false; window.releaseMedia.splice(0).forEach(release => release()); });
  await expectReleased(page);
  expect(service.messages).toHaveLength(0);
});

test('role-first setup preserves the draft through check, Back and navigation', async ({ page, service }) => {
  void service;
  await page.goto('/');
  await page.getByRole('button', { name: /Frontend Developer/ }).click();
  await expect(page.getByRole('button', { name: /Frontend Developer/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Hard', exact: true }).click();
  await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('Accessible interfaces');
  await page.getByText('Optional voice settings', { exact: true }).click();
  await page.getByLabel('Interviewer voice', { exact: true }).selectOption('Puck');
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Frontend Developer', { exact: true })).toBeVisible();
  await expect(page.getByText('Hard', { exact: true })).toBeVisible();
  await expect(page.getByText('Puck', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Accessible interfaces');
  await expect(page.getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Frontend Developer/ })).toHaveAttribute('aria-pressed', 'true');
});
