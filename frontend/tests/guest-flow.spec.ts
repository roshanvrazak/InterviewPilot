import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import { observeMedia, expectReleased } from './media-observer';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`retained guest microphone and service journey in ${colorScheme}`, async ({ page, service }) => {
    const errors: string[] = [];
    await observeMedia(page);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.getByRole('button', { name: /Software Engineer/ }).click();
    await page.getByRole('button', { name: 'Hard', exact: true }).click();
    if (colorScheme === 'light') {
      await page.getByLabel('Choose File').setInputFiles({
        name: 'synthetic-job.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic fixture'),
      });
      await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Build accessible web applications.');
    }
    await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('Build dependable frontend applications.');
    await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mic check' })).toBeVisible();
    await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start interview', exact: true }).click();
    await expect.poll(() => service.messages.some(message => typeof message === 'string' && JSON.parse(message).type === 'start')).toBe(true);
    const start = service.messages.find(message => typeof message === 'string' && JSON.parse(message).type === 'start') as string;
    expect(JSON.parse(start)).toMatchObject({
      role_id: 'software_engineer', difficulty: 'Hard',
      job_description: 'Build dependable frontend applications.', voice_name: 'Kore', token: null,
    });
    await expect.poll(() => service.messages.some(message => Buffer.isBuffer(message) && message.length > 0)).toBe(true);
    service.send({ type: 'transcript', speaker: 'interviewer', text: 'Tell me about a project.' });
    service.audio(Buffer.alloc(4800));
    await page.screenshot({ path: `test-results/live-${colorScheme}.png`, fullPage: true });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const staticCanvas = await page.locator('canvas').evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
    await page.getByRole('button', { name: 'Open transcript' }).click();
    await expect(page.getByText('Tell me about a project.')).toBeVisible();
    await expect(page.getByText('AI interviewer', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close transcript' }).click();
    await page.getByRole('button', { name: 'Finish current answer' }).click();
    await expect.poll(() => service.messages.some(message => typeof message === 'string' && JSON.parse(message).type === 'client_turn_complete')).toBe(true);
    expect(await page.locator('canvas').evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL())).toBe(staticCanvas);
    const feedback = {
      overall_score: 7.5, summary: 'Explain your own contribution more clearly.',
      categories: { Communication: { score: 7.5, feedback: 'Use a concrete example.' } },
      gap_analysis: [], tailored_tips: ['Describe the outcome of your work.'],
    };
    if (colorScheme === 'light') service.feedbackOnEnd(feedback);
    page.on('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'End interview', exact: true }).click();
    if (colorScheme === 'dark') {
      await expect.poll(() => service.messages.some(message => typeof message === 'string' && JSON.parse(message).type === 'end')).toBe(true);
      await page.screenshot({ path: 'test-results/awaiting-feedback.png' });
      await expectReleased(page);
      service.send({ type: 'scorecard', data: feedback });
    }
    await expect(page.getByText('Explain your own contribution more clearly.')).toBeVisible();
    await expectReleased(page);
    await expect(page.getByRole('img', { name: 'Overall score: 7.5 out of 10' })).toBeVisible();
    await expect.poll(() => page.locator('audio').evaluate(audio => (audio as HTMLAudioElement).readyState)).toBeGreaterThan(0);
    await page.screenshot({ path: `test-results/feedback-${colorScheme}.png`, fullPage: true });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    expect((await download).suggestedFilename()).toBe('mock_interview_scorecard.pdf');
    expect(errors).toEqual([]);
  });
}
