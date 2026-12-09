import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import { observeMedia, expectReleased } from './media-observer';

for (const theme of ['light', 'dark'] as const) {
  for (const width of [375, 1440]) {
    test(`whole signed-in keyboard journey ${width} ${theme}`, async ({ page, service }) => {
      await observeMedia(page);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      const failedRequests: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (['error', 'warning'].includes(message.type())) errors.push(message.text());
      });
      page.on('requestfailed', request => {
        // StrictMode/departure intentionally abort owned history requests.
        if (request.failure()?.errorText !== 'net::ERR_ABORTED') failedRequests.push(request.url());
      });
      let completed = false;
      await page.route('**/api/dashboard/history', route => route.fulfill({ json: completed ? [
        { id: 'one', role_name: 'Software Engineer', interview_type: 'Technical', status: 'completed', overall_score: 7.5, started_at: '2026-12-09T12:00:00Z' },
        { id: 'two', role_name: 'Product Manager', interview_type: 'Behavioral', status: 'completed', overall_score: 0, started_at: '2026-12-08T12:00:00Z' },
        { id: 'three', role_name: 'DevOps Engineer', interview_type: 'Technical', status: 'active', overall_score: null, started_at: '2026-12-07T12:00:00Z' },
        { id: 'four', role_name: 'Frontend Developer', interview_type: 'Technical', status: 'completed', overall_score: null, started_at: '2026-12-06T12:00:00Z' },
      ] : [] }));
      await page.route('**/api/dashboard/analytics', route => route.fulfill({
        json: { total_interviews: completed ? 3 : 0, average_score: completed ? 3.8 : 0 },
      }));
      // Traverse from the current focus with real Tab/Enter, never click or
      // programmatically focus controls. Also proves logical reachability.
      const activate = async (name: string | RegExp, role: 'button' | 'link' = 'button') => {
        let target = page.getByRole(role, { name, exact: typeof name === 'string' });
        if (await target.count() > 1) target = page.getByRole('main').getByRole(role, { name, exact: typeof name === 'string' });
        for (let count = 0; count < 60; count++) {
          if (await target.evaluate(element => element === document.activeElement)) {
            await page.keyboard.press('Enter');
            return;
          }
          await page.keyboard.press('Tab');
        }
        throw new Error(`Keyboard could not reach ${name}`);
      };
      const inspect = async (stage: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await page.getByRole('banner').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `test-results/integrated-${width}-${theme}-${stage}.png`, fullPage: true });
      };
      await page.goto('/');
      await expect(page).toHaveTitle(/InterviewPilot/);
      await activate(/Software Engineer/);
      await activate('Hard');
      // Text entry follows keyboard traversal as well.
      await activate('Sign in');
      await activate('No account? Sign up');
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
      await page.keyboard.type('candidate@example.test');
      await page.keyboard.press('Tab');
      await page.keyboard.type('synthetic-password');
      await activate('Create account');
      await expect(page.getByRole('status')).toContainText('Account created');
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.type('synthetic-password');
      // Header also has Sign in; scope submit to main.
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Continue to Practice' })).toBeVisible();
      await activate('Continue to Practice');
      await expect(page.getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByText('No completed interviews yet', { exact: true })).toBeVisible();
      // Find the textarea by keyboard, then enter the job context.
      for (let count = 0; count < 60; count++) {
        if (await page.getByLabel('JOB DESCRIPTION', { exact: true }).evaluate(element => element === document.activeElement)) break;
        await page.keyboard.press('Tab');
      }
      await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toBeFocused();
      await page.keyboard.type('Build accessible applications.');
      await inspect('practice');
      await activate('Check microphone');
      await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
      await inspect('microphone');
      await activate('Start interview');
      await expect.poll(() => service.messages.filter(Buffer.isBuffer).length).toBeGreaterThan(3);
      service.send({ type: 'transcript', speaker: 'interviewer', text: 'Describe a ' });
      service.send({ type: 'transcript', speaker: 'interviewer', text: 'trade-off.' });
      service.audio(Buffer.alloc(24000));
      await expect(page.getByRole('region', { name: 'Latest interviewer speech' })).toContainText('Describe a trade-off.');
      await expect(page.getByText('AI interviewer speaking', { exact: true })).toBeVisible();
      await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
      if (width < 768) {
        await activate('Open transcript');
        await expect(page.getByRole('button', { name: 'Close transcript' })).toBeFocused();
        await inspect('transcript');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('button', { name: 'Open transcript' })).toBeFocused();
      } else {
        await expect(page.getByRole('region', { name: 'Full transcript' })).toBeVisible();
      }
      await inspect('live');
      await activate('Distraction-free view');
      await activate('Exit distraction-free view');
      await activate('Mute microphone');
      await expect(page.getByText('Microphone muted', { exact: true })).toBeVisible();
      await activate('Unmute microphone');
      await activate('Finish answer');
      await activate('Sign out');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeFocused();
      await activate('End interview');
      await inspect('end-dialog');
      await page.keyboard.press('Escape');
      await activate('End interview');
      await activate('End and prepare feedback');
      await expect(page.getByText('Preparing feedback — microphone off', { exact: true })).toBeVisible();
      await expectReleased(page);
      await inspect('preparing');
      completed = true;
      service.send({ type: 'scorecard', history_saved: true, data: {
        overall_score: 7.5, jd_match_score: 75, summary: 'A concrete example.',
        tailored_tips: ['Explain the outcome.'], categories: { communication: { score: 0 }, depth: { score: null } },
      } });
      await expect(page.getByRole('heading', { name: 'Practice feedback' })).toBeFocused();
      await expect(page.getByLabel('Overall score: 7.5 out of 10')).toBeVisible();
      await expect(page.getByText('Job-description match: 75%')).toBeVisible();
      await expect(page.getByLabel('communication score: 0 out of 10')).toBeVisible();
      await expect(page.getByLabel('depth score unavailable')).toBeVisible();
      await inspect('feedback');
      const download = page.waitForEvent('download');
      await activate('Download PDF');
      expect((await download).suggestedFilename()).toBe('interviewpilot-feedback.pdf');
      await activate('Practice again');
      await expect(page.getByRole('region', { name: 'Recent practice' }).getByText('7.5/10', { exact: true })).toBeVisible();
      await activate('Progress');
      await expect(page.getByText('3.8/10', { exact: true })).toBeVisible();
      await expect(page.getByText('0/10', { exact: true })).toBeVisible();
      await expect(page.getByText('Score unavailable', { exact: true })).toBeVisible();
      await expect(page.getByText('Not scored', { exact: true })).toBeVisible();
      await inspect('progress');
      await activate('Sign out');
      await expect(page.getByRole('region', { name: 'Recent practice' })).toHaveCount(0);
      await activate('Check microphone');
      await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
      await activate('Start interview');
      await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
      await activate('Progress');
      await activate('Leave interview');
      await expectReleased(page);
      const starts = service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start');
      expect(starts).toHaveLength(2);
      expect(JSON.parse(starts[0] as string)).toMatchObject({ token: 'synthetic-test-token', difficulty: 'Hard', job_description: 'Build accessible applications.' });
      expect(JSON.parse(starts[1] as string)).toMatchObject({ token: null });
      expect(errors).toEqual([]);
      expect(failedRequests).toEqual([]);
    });
  }
}

test('a failed startup recording cannot become the retry interview recording', async ({ page }) => {
  await observeMedia(page);
  // Only the second recorder construction fails; capture/worklet remain native.
  await page.addInitScript(() => {
    const NativeRecorder = MediaRecorder;
    let attempts = 0;
    window.MediaRecorder = class extends NativeRecorder {
      constructor(stream: MediaStream) {
        if (++attempts === 2) throw new Error('Synthetic optional recorder failure');
        super(stream);
      }
    };
  });
  let rejectStart!: () => void;
  let starts = 0;
  await page.route('**/api/**', route => route.fulfill({ json: [] }));
  await page.routeWebSocket('**/ws/interview', ws => ws.onMessage(message => {
    if (typeof message !== 'string') return;
    const command = JSON.parse(message);
    if (command.type === 'start') {
      starts++;
      if (starts === 1) rejectStart = () => ws.send(JSON.stringify({ type: 'error', message: 'Synthetic startup rejection' }));
      else ws.send(JSON.stringify({ type: 'session_id', session_id: 'retry' }));
    }
    if (command.type === 'end') ws.send(JSON.stringify({ type: 'scorecard', data: { overall_score: 7.5 } }));
  }));
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect.poll(() => starts).toBe(1);
  await page.waitForTimeout(300); // Let the native failed-attempt recorder capture input.
  rejectStart();
  await expect(page.getByRole('alert')).toContainText('Synthetic startup rejection');
  await expectReleased(page);
  await page.getByRole('button', { name: 'Retry start' }).click();
  await expect(page.getByText('Listening — microphone on', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  await expect(page.getByRole('heading', { name: 'Practice feedback' })).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);
  await expectReleased(page);
});

for (const theme of ['light', 'dark'] as const) {
  test(`desktop guest upload, supported voice, export and repeat in ${theme}`, async ({ page, service }) => {
    await observeMedia(page);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    const privateRequests: string[] = [];
    page.on('request', request => {
      if (/\/api\/(auth|dashboard)\//.test(request.url())) privateRequests.push(request.url());
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Frontend Developer/ }).click();
    await page.getByLabel('Choose File').setInputFiles({
      name: 'synthetic.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('Synthetic upload boundary fixture'),
    });
    await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Build accessible web applications.');
    await page.getByText('Optional voice settings', { exact: true }).click();
    await page.getByLabel('Interviewer voice', { exact: true }).selectOption('Puck');
    await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
    await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start interview', exact: true }).click();
    await expect.poll(() => service.messages.filter(Buffer.isBuffer).length).toBeGreaterThan(3);
    service.send({ type: 'transcript', speaker: 'interviewer', text: 'Synthetic guest speech.' });
    service.audio(Buffer.alloc(12000));
    await expect(page.getByRole('region', { name: 'Full transcript' })).toContainText('Synthetic guest speech.');
    service.feedbackOnEnd({ overall_score: 7.5, jd_match_score: 75 });
    await page.getByRole('button', { name: 'Finish answer', exact: true }).click();
    await page.getByRole('button', { name: 'End interview', exact: true }).click();
    await page.getByRole('button', { name: 'End and prepare feedback' }).click();
    await expect(page.getByLabel('Overall score: 7.5 out of 10')).toBeVisible();
    await expect(page.getByText('Job-description match: 75%')).toBeVisible();
    await expectReleased(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    expect((await download).suggestedFilename()).toBe('interviewpilot-feedback.pdf');
    await page.getByRole('button', { name: 'Practice again' }).click();
    await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Build accessible web applications.');
    expect(privateRequests).toEqual([]);
    expect(service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start')).toHaveLength(1);
  });
}

test('a late recorder stop never blocks or replaces already available feedback', async ({ page, service }) => {
  await page.addInitScript(() => {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      const stopped = this.onstop;
      this.onstop = event => window.setTimeout(() => stopped?.call(this, event), 1800);
      return start.apply(this, args);
    };
  });
  await observeMedia(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect.poll(() => service.messages.filter(Buffer.isBuffer).length).toBeGreaterThan(3);
  service.feedbackOnEnd({ overall_score: 0, summary: 'Available before recorder flush.' });
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await page.getByRole('button', { name: 'End and prepare feedback' }).click();
  await expect(page.getByLabel('Overall score: 0 out of 10')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);
  await expectReleased(page);
  await page.waitForTimeout(2000); // Observe absence after the deliberately late native callback.
  await expect(page.getByText('Available before recorder flush.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);
});
