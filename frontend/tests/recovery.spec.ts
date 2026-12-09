import { test, expect, type Page } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import { observeMedia, expectReleased } from './media-observer';

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
}

test('resume is explicit, bounded and never sends start or PCM before restored history', async ({ page }) => {
  await observeMedia(page);
  const commands: any[] = [];
  let sockets = 0;
  let pcm = 0;
  let resume: (() => void) | undefined;
  await page.routeWebSocket('**/ws/interview', ws => {
    sockets++;
    ws.onMessage(message => {
      if (typeof message !== 'string') { pcm++; return; }
      const data = JSON.parse(message); commands.push(data);
      if (data.type === 'start') ws.send(JSON.stringify({ type: 'session_id', session_id: 'retained' }));
      if (data.type === 'client_turn_complete') ws.close();
      if (data.type === 'reconnect') resume = () => ws.send(JSON.stringify({ type: 'history', history: [
        { speaker: 'interviewer', text: 'Saved ' }, { speaker: 'interviewer', text: 'speech.' },
      ] }));
    });
  });
  await start(page);
  await expect.poll(() => pcm).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Finish answer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume interview' })).toBeEnabled();
  const count = pcm;
  await page.waitForTimeout(200);
  expect(sockets).toBe(1);
  expect(pcm).toBe(count);
  const acquisitions = await page.evaluate(() => window.observedMedia.streams.length);
  await page.getByRole('button', { name: 'Resume interview' }).dblclick();
  await expect.poll(() => commands.filter(c => c.type === 'reconnect').length).toBe(1);
  await page.waitForTimeout(200);
  expect(pcm).toBe(count);
  resume!();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Full transcript' })).toContainText('Saved speech.');
  await expect.poll(() => pcm).toBeGreaterThan(count);
  expect(commands.filter(c => c.type === 'start')).toHaveLength(1);
  expect(await page.evaluate(() => window.observedMedia.streams.length)).toBe(acquisitions);
});

test('expired resume is terminal, releases microphone and offers no fake evaluation retry', async ({ page, service }) => {
  await observeMedia(page);
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  service.close();
  await page.getByRole('button', { name: 'Resume interview' }).click();
  service.send({ type: 'error', code: 'session_expired', message: 'Expired' });
  await expect(page.getByRole('alert')).toContainText('expired and cannot be resumed');
  await expect(page.getByRole('button', { name: 'Retry start' })).toHaveCount(0);
  await expectReleased(page);
});

test('End confirmation cancels with focus return, ends once and reports evaluation failure truthfully', async ({ page, service }) => {
  await observeMedia(page);
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  const end = page.getByRole('button', { name: 'End interview', exact: true });
  await end.click();
  await expect(page.getByRole('button', { name: 'Keep practicing' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(end).toBeFocused();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await end.click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  await expect(page.getByText('Preparing feedback — microphone off', { exact: true })).toBeVisible();
  await expectReleased(page);
  service.send({ type: 'history', history: [] }); // delayed resume acknowledgement cannot resurrect End
  await expect(page.getByText('Preparing feedback — microphone off', { exact: true })).toBeVisible();
  service.send({ type: 'error', code: 'evaluation_failed', message: 'Synthetic failure' });
  await expect(page.getByRole('alert')).toContainText('cannot be retried');
  await expect(page.getByRole('alert')).toContainText('No completed feedback is available');
  await expect(page.getByRole('button', { name: 'Start new practice', exact: true })).toBeVisible();
  expect(service.messages.filter(m => typeof m === 'string' && JSON.parse(m).type === 'end')).toHaveLength(1);
  await expect(page.getByRole('button', { name: /Retry/ })).toHaveCount(0);
});

test('failed resumes stop after three attempts and never create another practice', async ({ page }) => {
  let reconnects = 0;
  let starts = 0;
  await page.routeWebSocket('**/ws/interview', ws => ws.onMessage(message => {
    if (typeof message !== 'string') return;
    const data = JSON.parse(message);
    if (data.type === 'start') { starts++; ws.send(JSON.stringify({ type: 'session_id', session_id: 'one' })); }
    if (data.type === 'client_turn_complete') ws.close();
    if (data.type === 'reconnect') { reconnects++; ws.close(); }
  }));
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Finish answer', exact: true }).click();
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Resume interview' }).click();
    await expect.poll(() => reconnects).toBe(i + 1);
    await expect(page.getByText('Disconnected — microphone not transmitting', { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Resume interview' })).toBeDisabled();
  await expect(page.getByText(/Resume attempts exhausted/)).toBeVisible();
  expect(starts).toBe(1);
});

test('a delayed resume times out and leaving cancels recovery without another connection', async ({ page, service }) => {
  await observeMedia(page);
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await page.clock.install();
  service.close();
  await page.getByRole('button', { name: 'Resume interview' }).click();
  await expect(page.getByText('Reconnecting — microphone not transmitting', { exact: true })).toBeVisible();
  await page.clock.fastForward(15001);
  await expect(page.getByRole('alert')).toContainText('Resume timed out');
  await page.getByRole('button', { name: 'Resume interview' }).click();
  await page.getByRole('button', { name: 'Leave interview', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave interview', exact: true }).click();
  await expectReleased(page);
  const count = service.messages.length;
  await page.clock.fastForward(60000);
  expect(service.messages.length).toBe(count);
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
});

test('feedback works without MediaRecorder and a closed preparation socket offers only honest next steps', async ({ page, service }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'MediaRecorder', { value: undefined }); });
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  service.feedbackOnEnd({ overall_score: 7.5, summary: 'Feedback without recording.', categories: {} });
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  await expect(page.getByText('Feedback without recording.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);
});

test('connection close during preparation is terminal and intentional End does not reconnect', async ({ page, service }) => {
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  await expect(page.getByText('Preparing feedback — microphone off', { exact: true })).toBeVisible();
  service.close();
  await expect(page.getByRole('alert')).toContainText('No completed feedback is available');
  await expect(page.getByRole('button', { name: 'Resume interview' })).toHaveCount(0);
});

test('feedback arrival clears a pending exit confirmation rather than covering the result', async ({ page, service }) => {
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  service.send({ type: 'scorecard', data: { overall_score: 7.5, summary: 'Available feedback.', categories: {} } });
  await expect(page.getByText('Available feedback.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a signed-in persistence failure keeps feedback and explains unsaved history without offering evaluation retry', async ({ page, service }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('candidate@example.test');
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Continue to Practice' }).click();
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  service.send({ type: 'scorecard', data: { overall_score: 7.5, summary: 'Available despite save failure.', categories: {} }, history_saved: false });
  await expect(page.getByText('Available despite save failure.')).toBeVisible();
  await expect(page.getByText(/could not be saved to history/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Retry/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
});

test('browser exit uses native beforeunload protection while practice is active', async ({ page, service }) => {
  void service;
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  const dialogPromise = page.waitForEvent('dialog');
  const navigation = page.goto('/?exit-check').catch(() => null);
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await navigation;
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [320, 1440]) {
    test(`navigation dialog keyboard, cleanup and accessibility ${width} ${theme}`, async ({ page, service }) => {
      await observeMedia(page);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await start(page);
      await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
      const progress = page.getByRole('button', { name: 'Progress', exact: true });
      await progress.click();
      const dialog = page.getByRole('dialog', { name: 'Leave this Practice Interview?' });
      await expect(dialog).toBeVisible();
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(15);
      expect(bounds!.y).toBeGreaterThanOrEqual(15);
      await expect(page.getByRole('button', { name: 'Keep practicing' })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByRole('button', { name: 'Leave interview', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Keep practicing' })).toBeFocused();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/recovery-${width}-${theme}.png` });
      await page.keyboard.press('Escape');
      await expect(progress).toBeFocused();
      await progress.click();
      await page.getByRole('button', { name: 'Leave interview', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();
      await expectReleased(page);
      const count = service.messages.length;
      await page.waitForTimeout(200);
      expect(service.messages.length).toBe(count);
    });
  }
}
