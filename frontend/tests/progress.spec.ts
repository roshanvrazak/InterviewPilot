import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const history = [
  { id: 'one', role_name: 'Frontend Developer', interview_type: 'Technical', started_at: '2026-12-08T10:00:00Z', status: 'completed', overall_score: 7.5 },
  { id: 'two', role_name: 'Product Manager', interview_type: 'Behavioral', started_at: '2026-12-07T10:00:00Z', status: 'completed', overall_score: 0 },
  { id: 'three', role_name: 'DevOps Engineer', interview_type: 'Technical', started_at: '2026-12-06T10:00:00Z', status: 'in_progress', overall_score: null },
  { id: 'four', role_name: 'Software Engineer', interview_type: 'Mixed', started_at: '2026-12-05T10:00:00Z', status: 'completed', overall_score: null },
];

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('EMAIL', { exact: true }).fill('candidate@example.test');
  await page.getByLabel('PASSWORD', { exact: true }).fill('synthetic-password');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}

test('real history and completed analytics have the same truthful units in Practice and Progress', async ({ page, service }) => {
  void service;
  await page.route('**/api/dashboard/history', route => route.fulfill({ json: history }));
  await page.route('**/api/dashboard/analytics', route => route.fulfill({ json: { total_interviews: 3, average_score: 3.8 } }));
  await signIn(page);
  const recent = page.getByRole('region', { name: 'Recent practice' });
  await expect(recent.getByText('7.5/10', { exact: true })).toBeVisible();
  await expect(recent.getByText('0/10', { exact: true })).toBeVisible();
  await expect(recent.getByText('In progress', { exact: true })).toBeVisible();
  await expect(recent.getByText('3.8/10', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect(page.getByText('Frontend Developer', { exact: true })).toBeVisible();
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
