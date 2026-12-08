import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

test('guest can navigate Practice and Progress without an account gate', async ({ page, service }) => {
  void service;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Practice', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('Saved history requires sign-in.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
});

test('signed-in workspace still reaches account history through Progress', async ({ page, service }) => {
  void service;
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('EMAIL', { exact: true }).fill('candidate@example.test');
  await page.getByLabel('PASSWORD', { exact: true }).fill('synthetic-password');
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Progress', exact: true })).toHaveAttribute('aria-current', 'page');
});

for (const colorScheme of ['light', 'dark'] as const) {
 for (const preference of [null, 'invalid', 'light', 'dark']) {
  test(`theme respects ${colorScheme} system unless stored preference is valid: ${preference}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    if (preference) await page.addInitScript(value => localStorage.setItem('theme', value), preference);
    const expected = preference === 'light' || preference === 'dark' ? preference : colorScheme;
    await page.goto('/');
    await expect(page.getByRole('button', { name: expected === 'light' ? 'Switch to dark mode' : 'Switch to light mode' })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(expected);
  });
 }
}

test('system changes remain live until an explicit choice, which survives reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`${colorScheme} shell is accessible at ${width}px with reduced motion`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Progress', exact: true })).toBeInViewport();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
      const violations = (await new AxeBuilder({ page }).analyze()).violations;
      expect(violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
      await page.keyboard.press('Tab');
      expect(await page.locator(':focus').evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `test-results/shell-${colorScheme}-${width}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Progress', exact: true }).click();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
