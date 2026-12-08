import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import type { mockServices } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

async function finish(page: Page, service: Awaited<ReturnType<typeof mockServices>>, jobDescription = '') {
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  if (jobDescription) await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill(jobDescription);
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await expect.poll(() => service.messages.filter(message => Buffer.isBuffer(message)).length).toBeGreaterThan(3);
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  const confirmation = page.getByRole('dialog');
  if (await confirmation.isVisible()) await confirmation.getByRole('button', { name: 'End interview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Practice feedback', exact: true })).toBeVisible();
}

for (const [match, expected] of [[75, '75%'], [0, '0%'], [null, null], [101, null], ['75', null]] as const) {
  test(`JD match ${JSON.stringify(match)} stays separate and valid only with context`, async ({ page, service }) => {
    service.feedbackOnEnd({ overall_score: 7.5, jd_match_score: match, hadJobDescription: true });
    await finish(page, service, 'Build accessible software.');
    await expect(page.getByLabel('Overall score: 7.5 out of 10')).toBeVisible();
    if (expected) await expect(page.getByText(`Job-description match: ${expected}`)).toBeVisible();
    else await expect(page.getByText(/Job-description match/)).toHaveCount(0);
  });
}

test('improvements lead grounded summary, raw scores, and whole microphone recording', async ({ page, service }) => {
  service.feedbackOnEnd({
    overall_score: 7.5, summary: 'You explained a concrete trade-off.',
    categories: { communication: { score: 0, feedback: 'State the outcome.' } },
    tailored_tips: ['Name your own contribution.'], gap_analysis: ['Missing a measurable outcome.'],
    jd_match_score: 75, segments: [{ start: 0, end: 100 }],
  });
  await finish(page, service);
  const headings = await page.getByRole('main').getByRole('heading').allTextContents();
  expect(headings.indexOf('Improvement priorities')).toBeLessThan(headings.indexOf('Summary'));
  expect(headings.indexOf('Summary')).toBeLessThan(headings.indexOf('Scores and category feedback'));
  await expect(page.getByText('Name your own contribution.')).toBeVisible();
  await expect(page.getByLabel('Overall score: 7.5 out of 10')).toBeVisible();
  await expect(page.getByLabel('communication score: 0 out of 10')).toBeVisible();
  await expect(page.getByText(/High Relevance|Strengths|JD Match|Job-description match/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Replay/ })).toHaveCount(0);
  await expect(page.getByLabel('Play Candidate microphone recording', { exact: true })).toBeVisible();
  await expect.poll(() => page.locator('audio').evaluate(audio => (audio as HTMLAudioElement).readyState)).toBeGreaterThan(0);
  await page.locator('audio').focus();
  await page.keyboard.press('Space');
  await expect.poll(() => page.locator('audio').evaluate(audio => (audio as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
});

test('missing and malformed optional evaluation data never invent findings or zero', async ({ page, service }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  service.feedbackOnEnd({
    overall_score: null, summary: { not: 'text' }, tailored_tips: 'not a list',
    gap_analysis: [null, {}, 'Only this real gap.'],
    categories: { missing: null, broken: { score: '7.5', feedback: {} }, outside: { score: 11 }, negative: { score: -1 } },
  });
  await finish(page, service);
  await expect(page.getByLabel('Overall score unavailable')).toHaveText('Overall score: Unavailable');
  await expect(page.getByLabel('broken score unavailable')).toBeVisible();
  await expect(page.getByLabel('outside score unavailable')).toBeVisible();
  await expect(page.getByLabel('negative score unavailable')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Summary', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Try next time' })).toHaveCount(0);
  await expect(page.getByText('Only this real gap.')).toBeVisible();
  await expect(page.getByText(/undefined|NaN|Strengths|\[object Object\]/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('PDF exposes pending, recoverable failure, valid repeated downloads and a media-free payload', async ({ page, service }) => {
  await page.addInitScript(() => {
    const active = new Set<string>();
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    URL.createObjectURL = value => { const url = create(value); active.add(url); return url; };
    URL.revokeObjectURL = url => { active.delete(url); revoke(url); };
    Object.defineProperty(window, 'activeMediaURLs', { value: active });
  });
  service.feedbackOnEnd({
    overall_score: 0, summary: 'A real summary.', categories: null,
    jd_match_score: 75, arbitrary: 'Do not export this', segments: [{ start: 1, end: 2 }],
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const payloads: unknown[] = [];
  await page.route('**/api/export-pdf', async route => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      await pending;
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Unavailable' });
    } else {
      await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n% Synthetic feedback\n%%EOF' });
    }
  });
  await finish(page, service);
  await expect(page.getByLabel('Overall score: 0 out of 10')).toHaveText('Overall score: 0/10');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByRole('button', { name: 'Exporting PDF…' })).toBeDisabled();
  await expect(page.getByRole('status').filter({ hasText: 'Preparing your PDF' })).toBeVisible();
  expect(payloads).toHaveLength(1);
  release();
  await expect(page.getByRole('alert')).toContainText('choose Download PDF to try again');
  for (let index = 0; index < 2; index++) {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    const artifact = await download;
    expect(artifact.suggestedFilename()).toBe('interviewpilot-feedback.pdf');
    expect((await readFile((await artifact.path())!)).toString()).toContain('%PDF-1.4');
    await expect(page.getByRole('status').filter({ hasText: 'PDF downloaded.' })).toBeVisible();
  }
  expect(payloads).toEqual(Array(3).fill({
    scorecard: { overall_score: 0, summary: 'A real summary.', categories: {}, gap_analysis: [], tailored_tips: [] },
  }));
  expect(await page.evaluate(() => (window as unknown as { activeMediaURLs: Set<string> }).activeMediaURLs.size)).toBe(1);
  await page.getByRole('button', { name: 'Practice again' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { activeMediaURLs: Set<string> }).activeMediaURLs.size)).toBe(0);
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect.poll(() => service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start').length).toBe(2);
});

for (const variant of ['empty', 'corrupt'] as const) {
  test(`${variant} recording does not create misleading replay`, async ({ page, service }) => {
    // Fault injection only at native recorder output; capture/worklet/WS stay real.
    await page.addInitScript(mode => {
      const start = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (...args) {
        const receive = this.ondataavailable;
        this.ondataavailable = () => receive?.call(this, new BlobEvent('dataavailable', {
          data: new Blob(mode === 'empty' ? [] : ['not playable audio'], { type: 'audio/webm' }),
        }));
        return start.apply(this, args);
      };
    }, variant);
    service.feedbackOnEnd({ overall_score: 7.5 });
    await finish(page, service);
    await expect(page.locator('audio')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: variant === 'empty' ? 'No usable microphone recording' : 'could not be played' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PDF' })).toBeEnabled();
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`feedback keyboard, accessibility and layout at ${width} in ${colorScheme}`, async ({ page, service }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      service.feedbackOnEnd({
        overall_score: 7.5, summary: 'Grounded summary with a concrete example.',
        tailored_tips: ['Use a measurable result.'], gap_analysis: ['Explain the trade-off.'],
        categories: { technical_depth: { score: 7.5, feedback: 'Describe why you chose this approach.' } },
      });
      await finish(page, service);
      await expect(page.getByRole('heading', { name: 'Practice feedback', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('audio')).toBeFocused();
      await expect(page.getByRole('button', { name: 'Practice again' })).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.getByRole('banner').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/feedback-${width}-${colorScheme}.png`, fullPage: true });
      expect(errors).toEqual([]);
    });
  }
}
