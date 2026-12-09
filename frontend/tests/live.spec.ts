import { test, expect, type Page } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import { observeMedia } from './media-observer';

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
}

test('speech streams alongside desktop transcript and playback drains after turn completion', async ({ page, service }) => {
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Full transcript' })).toBeVisible();
  service.send({ type: 'transcript', speaker: 'interviewer', text: 'Te' });
  service.send({ type: 'transcript', speaker: 'interviewer', text: 'll me' });
  service.send({ type: 'transcript', speaker: 'interviewer', text: ' about your work.' });
  await expect(page.getByRole('region', { name: 'Latest interviewer speech' })).toContainText('Tell me about your work.');
  service.audio(Buffer.alloc(24000 * 2));
  service.audio(Buffer.alloc(24000 * 2));
  service.send({ type: 'turn_complete' });
  await expect(page.getByText('AI interviewer speaking', { exact: true })).toBeVisible();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  service.send({ type: 'transcript', speaker: 'interviewer', text: 'What was the outcome?' });
  const transcript = page.getByRole('region', { name: 'Full transcript' });
  await expect(transcript.getByText('Tell me about your work.', { exact: true })).toHaveCount(1);
  await expect(transcript.getByText('What was the outcome?', { exact: true })).toHaveCount(1);
});

test('mute suppresses actual microphone PCM, resumes once, and Finish answer never ends practice', async ({ page, service }) => {
  await observeMedia(page);
  await start(page);
  const pcmCount = () => service.messages.filter(Buffer.isBuffer).length;
  await expect.poll(pcmCount).toBeGreaterThan(0);
  const acquisitions = await page.evaluate(() => window.observedMedia.streams.length);
  await page.getByRole('button', { name: 'Mute microphone', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Microphone muted', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unmute microphone' })).toHaveAttribute('aria-pressed', 'true');
  // Allow already-sent WS frames to arrive, then observe a sustained silent window.
  await page.waitForTimeout(100);
  const mutedCount = pcmCount();
  await page.waitForTimeout(350);
  expect(pcmCount()).toBe(mutedCount);
  await page.getByRole('button', { name: 'Unmute microphone' }).click();
  await expect.poll(pcmCount).toBeGreaterThan(mutedCount);
  await expect.poll(() => page.evaluate(() => {
    return window.observedMedia.streams.flatMap(stream => stream.getTracks()).filter(track => track.readyState === 'live').length;
  })).toBe(1);
  expect(await page.evaluate(() => window.observedMedia.streams.length)).toBe(acquisitions);
  await page.getByRole('button', { name: 'Finish answer', exact: true }).focus();
  await page.keyboard.press('Enter');
  const commands = () => service.messages.filter((message): message is string => typeof message === 'string').map(message => JSON.parse(message).type);
  await expect.poll(() => commands().filter(type => type === 'client_turn_complete').length).toBe(1);
  expect(commands().filter(type => type === 'start')).toHaveLength(1);
  expect(commands()).not.toContain('end');
  await expect(page.getByRole('heading', { name: 'Practice Interview', exact: true })).toBeVisible();
});

test('restored chunks group like live speech and transcript does not pull readers back to the end', async ({ page, service }) => {
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  service.send({ type: 'history', history: [
    { speaker: 'interviewer', text: 'Tell me ' }, { speaker: 'interviewer', text: 'about a project.' },
    { speaker: 'candidate', text: 'I built ' }, { speaker: 'candidate', text: 'a search tool.' },
  ] });
  const transcript = page.getByRole('region', { name: 'Full transcript' });
  await expect(transcript.getByText('Tell me about a project.', { exact: true })).toBeVisible();
  await expect(transcript.getByText('I built a search tool.', { exact: true })).toBeVisible();
  for (let i = 0; i < 25; i++) {
    service.send({ type: 'transcript', speaker: i % 2 ? 'candidate' : 'interviewer', text: `Conversation turn ${i}. ` });
  }
  const scroll = transcript.getByLabel('Transcript messages');
  await expect(transcript.getByText('Conversation turn 24.', { exact: true })).toBeAttached();
  await scroll.focus();
  await page.keyboard.press('Control+Home');
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(0);
  service.send({ type: 'transcript', speaker: 'interviewer', text: 'A new streamed detail.' });
  await expect(transcript).toContainText('A new streamed detail.');
  expect(await scroll.evaluate(node => node.scrollTop)).toBe(0);
  await page.getByRole('button', { name: 'Distraction-free view', exact: true }).click();
  await expect(transcript).not.toBeVisible();
  await page.getByRole('button', { name: 'Open transcript' }).click();
  await expect(page.getByRole('dialog')).toContainText('I built a search tool.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open transcript' })).toBeFocused();
  await page.getByRole('button', { name: 'Exit distraction-free view' }).click();
  await expect(transcript).toContainText('I built a search tool.');
});

test('connection loss stops speaking and never claims listening', async ({ page, service }) => {
  await start(page);
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  service.audio(Buffer.alloc(24000 * 2 * 10));
  await expect(page.getByText('AI interviewer speaking', { exact: true })).toBeVisible();
  service.close();
  await expect(page.getByText('Disconnected — microphone not transmitting', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish answer', exact: true })).toBeDisabled();
  await expect(page.getByText('Listening — microphone on', { exact: true })).not.toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`live view and accessible transcript at ${width}px in ${colorScheme}`, async ({ page, service }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await start(page);
      await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Latest interviewer speech' })).toContainText('Interviewer speech will appear here');
      service.send({ type: 'transcript', speaker: 'interviewer', text: 'Tell me about a difficult decision and how you worked with your team.' });
      const latest = page.getByRole('region', { name: 'Latest interviewer speech' });
      await expect(latest).toContainText('a difficult decision');
      expect(await latest.getAttribute('aria-live')).toBeNull();
      await expect(page.getByRole('button', { name: 'Finish answer', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({ path: `test-results/live-${width}-${colorScheme}.png`, fullPage: true });
      if (width < 768) {
        await expect(page.getByRole('region', { name: 'Full transcript' })).not.toBeVisible();
        const trigger = page.getByRole('button', { name: 'Open transcript' });
        await trigger.click();
        await expect(page.getByRole('button', { name: 'Close transcript' })).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(page.getByRole('dialog').getByLabel('Transcript messages')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: 'Close transcript' })).toBeFocused();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await page.screenshot({ path: `test-results/transcript-${width}-${colorScheme}.png`, fullPage: true });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).not.toBeVisible();
        await expect(trigger).toBeFocused();
        await trigger.click();
        await page.getByRole('button', { name: 'Close transcript' }).click();
        await expect(trigger).toBeFocused();
        await expect(latest).toContainText('a difficult decision');
      } else {
        await expect(page.getByRole('region', { name: 'Full transcript' })).toBeVisible();
      }
      expect(errors).toEqual([]);
    });
  }
}
