import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

test('sign-in validates email, sends form encoding once and announces pending and success', async ({ page, service }) => {
  void service;
  let requests = 0;
  let release!: () => void;
  const response = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/login', async route => {
    requests++;
    expect(route.request().headers()['content-type']).toContain('application/x-www-form-urlencoded');
    expect(new URLSearchParams(route.request().postData()!)).toEqual(new URLSearchParams({
      username: 'candidate+practice@example.test', password: 'synthetic&password=only',
    }));
    await response;
    await route.fulfill({ json: { access_token: 'synthetic-account-token', token_type: 'bearer' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeFocused();
  const email = page.getByLabel('Email', { exact: true });
  await expect(email).toHaveAttribute('type', 'email');
  await email.fill('not-an-email');
  await page.getByLabel('Password', { exact: true }).fill('synthetic&password=only');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  expect(requests).toBe(0);
  expect(await email.evaluate(input => (input as HTMLInputElement).validity.typeMismatch)).toBe(true);
  await email.fill('candidate+practice@example.test');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Signing in…');
  await expect(page.getByRole('button', { name: 'Signing in…', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: /No account/ })).toBeDisabled();
  await page.getByLabel('Password', { exact: true }).press('Enter');
  expect(requests).toBe(1);
  release();
  await expect(page.getByRole('status')).toContainText('Signed in.');
  await expect(page.getByRole('button', { name: 'Continue to Practice' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continue to Practice' }).click();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
});

test('registration uses JSON, prevents duplicates and returns to sign-in with separate success feedback', async ({ page, service }) => {
  void service;
  let release!: () => void;
  const response = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  await page.route('**/api/auth/register', async route => {
    requests++;
    expect(route.request().headers()['content-type']).toContain('application/json');
    expect(route.request().postDataJSON()).toEqual({ email: 'candidate@example.test', password: 'synthetic-registration' });
    await response;
    await route.fulfill({ json: { access_token: 'synthetic-registration-token', token_type: 'bearer' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'No account? Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeFocused();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
  await page.getByLabel('Email', { exact: true }).fill('candidate@example.test');
  await page.getByLabel('Password', { exact: true }).fill('synthetic-registration');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('form')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('status')).toHaveText('Creating account…');
  await expect(page.getByRole('button', { name: 'Creating account…', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Have an account? Sign in' })).toBeDisabled();
  await page.getByLabel('Password', { exact: true }).press('Enter');
  expect(requests).toBe(1);
  release();
  await expect(page.getByRole('status')).toHaveText('Account created. Sign in to save future Practice Interviews.');
  await expect(page.getByRole('status')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('candidate@example.test');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'current-password');
  await page.getByRole('button', { name: 'No account? Sign up' }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.getByRole('button', { name: 'Have an account? Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
});

for (const scenario of ['login401', 'register400', 'server500', 'invalid-json', 'missing-token', 'network'] as const) {
  test(`${scenario} gives safe actionable feedback, clears password and allows recovery`, async ({ page, service }) => {
    void service;
    await page.route('**/api/auth/*', async route => {
      if (scenario === 'network') return route.abort('failed');
      if (scenario === 'invalid-json') return route.fulfill({ body: 'not-json synthetic internal detail' });
      if (scenario === 'missing-token') return route.fulfill({ json: { detail: 'synthetic internal detail' } });
      await route.fulfill({ status: scenario === 'login401' ? 401 : scenario === 'register400' ? 400 : 500,
        json: { detail: 'synthetic internal detail: never display this' } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (scenario === 'register400') await page.getByRole('button', { name: 'No account? Sign up' }).click();
    await page.getByLabel('Email', { exact: true }).fill('candidate@example.test');
    await page.getByLabel('Password', { exact: true }).fill('synthetic-secret-only');
    await page.getByRole('form').getByRole('button', { name: scenario === 'register400' ? 'Create account' : 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText(scenario === 'login401' ? 'Email or password not recognized.'
      : scenario === 'register400' ? 'This email is already registered.' : scenario === 'server500' ? 'Account service unavailable.' : 'Unable to complete your request.');
    await expect(page.getByText(/synthetic internal detail|synthetic-secret-only/)).toHaveCount(0);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('candidate@example.test');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: scenario === 'register400' ? 'Have an account? Sign in' : 'No account? Sign up' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Continue as guest' }).click();
    await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  });
}

test('leaving a pending account request never signs in later', async ({ page, service }) => {
  void service;
  let release!: () => void;
  const response = new Promise<void>(resolve => { release = resolve; });
  let received = false;
  await page.route('**/api/auth/login', async route => {
    received = true;
    await response;
    await route.fulfill({ json: { access_token: 'synthetic-late-token' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('candidate@example.test');
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password');
  await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect.poll(() => received).toBe(true);
  const failedRequest = page.waitForEvent('requestfailed', request => request.url().endsWith('/api/auth/login'));
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await failedRequest;
  release();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
});

test('a failed sign-in can be retried without re-entering email', async ({ page, service }) => {
  void service;
  let attempts = 0;
  await page.route('**/api/auth/login', async route => {
    attempts++;
    await route.fulfill(attempts === 1
      ? { status: 401, json: { detail: 'Incorrect email or password' } }
      : { json: { access_token: 'synthetic-retry-token', token_type: 'bearer' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('candidate@example.test');
  await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  expect(attempts).toBe(0);
  expect(await page.getByLabel('Password', { exact: true }).evaluate(input => (input as HTMLInputElement).validity.valueMissing)).toBe(true);
  await page.getByLabel('Password', { exact: true }).fill('synthetic-wrong-password');
  await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('synthetic-correct-password');
  await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Signed in.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('guest practice receives speech and completes without account prompts', async ({ page, service }) => {
  let accountRequests = 0;
  page.on('request', request => { if (request.url().includes('/api/auth/')) accountRequests++; });
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).click();
  await expect.poll(() => service.messages.some(message => Buffer.isBuffer(message) && message.length > 0)).toBe(true);
  service.send({ type: 'transcript', speaker: 'interviewer', text: 'Describe a useful project.' });
  await page.getByRole('button', { name: 'Open transcript' }).click();
  await expect(page.getByText('Describe a useful project.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Sign in|Create account/ })).toHaveCount(0);
  await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
  expect(accountRequests).toBe(0);
  await page.getByRole('button', { name: 'Close transcript' }).click();
  service.feedbackOnEnd({ overall_score: 7.5, summary: 'Use a specific example.',
    categories: {}, gap_analysis: [], tailored_tips: [] });
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'End interview', exact: true }).click();
  await expect(page.getByText('Use a specific example.')).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
  expect(accountRequests).toBe(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`account keyboard, status and layout at ${width}px in ${colorScheme}`, async ({ page, service }) => {
      void service;
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text()); });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
      expect(await page.locator(':focus').evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid');
      await page.keyboard.type('candidate@example.test');
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
      await page.keyboard.type('synthetic-password');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Create account' })).toBeFocused();
      await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.getByRole('button', { name: 'Continue as guest' })).toBeInViewport();
      await page.screenshot({ path: `test-results/account-${colorScheme}-${width}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Have an account? Sign in' }).click();
      await page.getByLabel('Password', { exact: true }).fill('synthetic-password');
      await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('status')).toContainText('Signed in.');
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.getByRole('button', { name: 'Continue to Practice' }).click();
      await page.getByRole('button', { name: 'Progress', exact: true }).click();
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Progress', exact: true }).click();
      await expect(page.getByText('Saved history requires sign-in.')).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}
