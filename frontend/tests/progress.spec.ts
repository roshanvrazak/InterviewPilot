import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const history = [
  { id: 'one', role_name: 'Frontend Developer', interview_type: 'Technical', started_at: '2026-12-08T10:00:00Z', status: 'completed', overall_score: 7.5 },
  { id: 'two', role_name: 'Product Manager', interview_type: 'Behavioral', started_at: '2026-12-07T10:00:00Z', status: 'completed', overall_score: 0 },
  { id: 'three', role_name: 'DevOps Engineer', interview_type: 'Technical', started_at: '2026-12-06T10:00:00Z', status: 'active', overall_score: null },
  { id: 'four', role_name: 'Software Engineer', interview_type: 'Mixed', started_at: '2026-12-05T10:00:00Z', status: 'completed', overall_score: null },
];

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel(/^email$/i).fill('candidate@example.test');
  await page.getByLabel(/^password$/i).fill('synthetic-password');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Continue to Practice', exact: true }).click();
}

test('real history and completed analytics have the same truthful units in Practice and Progress', async ({ page, service }) => {
  void service;
  await page.route('**/api/dashboard/history', route => route.fulfill({ json: history }));
  await page.route('**/api/dashboard/analytics', route => route.fulfill({ json: { total_interviews: 3, average_score: 3.8 } }));
  await signIn(page);
  const recent = page.getByRole('region', { name: 'Recent practice' });
  await expect(recent.getByText('7.5/10', { exact: true })).toBeVisible();
  await expect(recent.getByText('0/10', { exact: true })).toBeVisible();
  await expect(recent.getByText('Incomplete', { exact: true })).toBeVisible();
  await expect(recent.getByText('3.8/10', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toBeVisible();
  await expect(page.getByText('Technical', { exact: true })).toHaveCount(2);
  await expect(page.getByText('7.5/10', { exact: true })).toBeVisible();
  await expect(page.getByText('0/10', { exact: true })).toBeVisible();
  await expect(page.getByText('Not scored', { exact: true })).toBeVisible();
  await expect(page.getByText('Score unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText('Completed interviews', { exact: true }).locator('..')).toContainText('3');
  await expect(page.getByText('3.8/10', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /report|trend/i })).toHaveCount(0);
  await expect(page.getByText(/\/100|%|real-time|letter grade/i)).toHaveCount(0);
});

test('empty account shows no fabricated average and a working start action', async ({ page, service }) => {
  void service;
  await signIn(page);
  await expect(page.getByText('No saved practice yet.', { exact: false })).toBeVisible();
  await expect(page.getByText('No completed interviews yet', { exact: true })).toBeVisible();
  await expect(page.getByText('0/10', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('No completed interviews yet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start practice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
});

test('guests keep practice available and never request account data', async ({ page, service }) => {
  void service;
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/dashboard/')) requests.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByText('Saved history requires sign-in.', { exact: false })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recent practice' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('Guest Practice Interviews are not added to an account later.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Continue as guest', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  expect(requests).toEqual([]);
});

test('loading endpoints resolve independently and failures offer working retries without fake empty data', async ({ page, service }) => {
  void service;
  let releaseHistory!: () => void;
  let releaseAnalytics!: () => void;
  const historyGate = new Promise<void>(resolve => { releaseHistory = resolve; });
  const analyticsGate = new Promise<void>(resolve => { releaseAnalytics = resolve; });
  let healthy = false;
  await page.route('**/api/dashboard/history', async route => {
    await historyGate;
    await route.fulfill(healthy ? { json: history } : { status: 503, json: { detail: 'Fixture unavailable' } });
  });
  await page.route('**/api/dashboard/analytics', async route => {
    await analyticsGate;
    await route.fulfill(healthy ? { json: { total_interviews: 3, average_score: 0 } } : { status: 503 });
  });
  await signIn(page);
  await expect(page.getByRole('status').filter({ hasText: 'Loading summary' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading practice history' })).toBeVisible();
  await expect(page.getByText('No saved practice yet.', { exact: false })).toHaveCount(0);
  releaseHistory();
  await expect(page.getByRole('alert').filter({ hasText: 'History unavailable' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading summary' })).toBeVisible();
  releaseAnalytics();
  await expect(page.getByRole('alert').filter({ hasText: 'Summary unavailable' })).toBeVisible();
  await expect(page.getByText('Completed interviews', { exact: true })).toHaveCount(0);
  healthy = true;
  await page.getByRole('button', { name: 'Retry history', exact: true }).click();
  await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toBeVisible();
  await expect(page.getByText('0/10', { exact: true })).toHaveCount(2); // Valid history and average zero.
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const failed of ['history', 'analytics'] as const) {
  test(`a failed ${failed} endpoint preserves the other data and can retry`, async ({ page, service }) => {
    void service;
    let healthy = false;
    await page.route('**/api/dashboard/history', route => route.fulfill(
      failed === 'history' && !healthy ? { status: 500 } : { json: history },
    ));
    await page.route('**/api/dashboard/analytics', route => route.fulfill(
      failed === 'analytics' && !healthy ? { status: 500 } : { json: { total_interviews: 3, average_score: 7.5 } },
    ));
    await signIn(page);
    if (failed === 'history') {
      await expect(page.getByText('Average score', { exact: true }).locator('..')).toContainText('7.5/10');
      await expect(page.getByText('No saved practice yet.', { exact: false })).toHaveCount(0);
    } else {
      await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toBeVisible();
      await expect(page.getByText('Average score', { exact: true })).toHaveCount(0);
    }
    healthy = true;
    await page.getByRole('button', { name: failed === 'history' ? 'Retry history' : 'Retry summary', exact: true }).click();
    await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toBeVisible();
    await expect(page.getByText('Average score', { exact: true }).locator('..')).toContainText('7.5/10');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('missing or malformed fields remain unavailable and incomplete practice is never scored', async ({ page, service }) => {
  void service;
  await page.route('**/api/dashboard/history', route => route.fulfill({ json: [
    { id: 'missing', status: 'completed' },
    { id: 'invalid', role_name: 'Invalid-date role', started_at: 'not-a-date', status: 'in_progress', overall_score: 9 },
  ] }));
  await page.route('**/api/dashboard/analytics', route => route.fulfill({ json: { total_interviews: 1, average_score: null } }));
  await signIn(page);
  await expect(page.getByText('Role unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText('Date unavailable', { exact: true })).toHaveCount(2);
  await expect(page.getByText('Score unavailable', { exact: true })).toHaveCount(2);
  await expect(page.getByText('Not scored', { exact: true })).toBeVisible();
  await expect(page.getByText('9/10', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Invalid Date|undefined|NaN/)).toHaveCount(0);
});

test('malformed endpoint responses are failures rather than invented empty data', async ({ page, service }) => {
  void service;
  await page.route('**/api/dashboard/history', route => route.fulfill({ json: { not: 'history' } }));
  await page.route('**/api/dashboard/analytics', route => route.fulfill({ json: { total_interviews: -1, average_score: 99 } }));
  await signIn(page);
  await expect(page.getByRole('button', { name: 'Retry history', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry summary', exact: true })).toBeVisible();
  await expect(page.getByText('No completed interviews yet', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No saved practice yet.', { exact: false })).toHaveCount(0);
});

test('Progress requests fresh data with honest loading, partial failure and keyboard retry', async ({ page, service }) => {
  void service;
  await signIn(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let healthy = false;
  await page.route('**/api/dashboard/history', async route => {
    await pending;
    await route.fulfill({ json: history });
  });
  await page.route('**/api/dashboard/analytics', async route => {
    await pending;
    await route.fulfill(healthy ? { json: { total_interviews: 3, average_score: 7.5 } } : { status: 503 });
  });
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading summary' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading practice history' })).toBeVisible();
  release();
  await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Summary unavailable');
  healthy = true;
  await page.keyboard.press('Tab'); // Sign out
  await page.keyboard.press('Tab'); // Theme
  await page.keyboard.press('Tab'); // Retry summary
  await expect(page.getByRole('button', { name: 'Retry summary', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Average score', { exact: true }).locator('..')).toContainText('7.5/10');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('401 exposes a recoverable sign-in explanation without redirecting or leaking partial history', async ({ page, service }) => {
  void service;
  let authorized = false;
  await page.route('**/api/dashboard/history', route => route.fulfill({ json: history }));
  await page.route('**/api/dashboard/analytics', route => route.fulfill(
    authorized ? { json: { total_interviews: 3, average_score: 7.5 } } : { status: 401 },
  ));
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('sign-in has expired');
  await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('sign-in has expired');
  await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();
  authorized = true;
  await page.getByRole('button', { name: 'Retry saved activity', exact: true }).click();
  await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('logout and a different account discard pending responses and never display the previous history', async ({ page, service }) => {
  void service;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let account = 'first';
  await page.route('**/api/auth/login', route => route.fulfill({ json: { access_token: `synthetic-${account}`, token_type: 'bearer' } }));
  await page.route('**/api/dashboard/history', async route => {
    const first = route.request().headers().authorization === 'Bearer synthetic-first';
    if (first) await pending;
    await route.fulfill({ json: first ? history : [] });
  });
  await signIn(page);
  await expect(page.getByRole('status').filter({ hasText: 'Loading practice history' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Recent practice' })).toHaveCount(0);
  await expect(page.getByText('Saved history requires sign-in.', { exact: false })).toBeVisible();
  account = 'second';
  await signIn(page);
  await expect(page.getByText('No saved practice yet.', { exact: false })).toBeVisible();
  release(); // The previous account's response arrives after the new account's empty state.
  await expect(page.getByRole('list').getByText('Frontend Developer', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('No saved practice yet.', { exact: false })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`${colorScheme} real Progress is accessible at ${width}px with reduced motion`, async ({ page, service }) => {
      void service;
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text()); });
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.route('**/api/dashboard/history', route => route.fulfill({ json: history }));
      await page.route('**/api/dashboard/analytics', route => route.fulfill({ json: { total_interviews: 3, average_score: 7.5 } }));
      await signIn(page);
      await expect(page.getByRole('region', { name: 'Recent practice' })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/recent-${colorScheme}-${width}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Progress', exact: true }).click();
      await expect(page.getByText('7.5/10', { exact: true })).toHaveCount(2);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Tab'); // Sign out
      await page.keyboard.press('Tab'); // Theme
      await page.keyboard.press('Tab'); // Start practice
      await expect(page.getByRole('button', { name: 'Start practice', exact: true })).toBeFocused();
      expect(await page.locator(':focus').evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid');
      await page.screenshot({ path: `test-results/progress-${colorScheme}-${width}.png`, fullPage: true });
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}
