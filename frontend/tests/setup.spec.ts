import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

test('one final start opens one connection and one handshake under StrictMode', async ({ page, service }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await expect(page.getByText('Microphone detected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start interview', exact: true }).dblclick();
  await expect(page.getByText('Live Session', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start practice', exact: true })).toHaveCount(0);
  await expect.poll(() => service.messages.filter(message => typeof message === 'string' && JSON.parse(message).type === 'start').length).toBe(1);
  await expect.poll(() => service.messages.some(message => Buffer.isBuffer(message))).toBe(true);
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
