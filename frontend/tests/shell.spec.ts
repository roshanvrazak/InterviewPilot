import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

test('guest can navigate Practice and Progress without an account gate', async ({ page, service }) => {
  void service;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Practice', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.getByText('Saved history requires sign-in.')).toBeVisible();
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Practice', exact: true })).toBeVisible();
});

for (const preference of [null, 'invalid', 'light', 'dark']) {
  test(`theme respects system unless stored preference is valid: ${preference}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    if (preference) await page.addInitScript(value => localStorage.setItem('theme', value), preference);
    await page.goto('/');
    await expect(page.getByRole('button', { name: preference === 'light' ? 'Switch to dark mode' : 'Switch to light mode' })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(preference === 'light' ? 'light' : 'dark');
  });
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
      await page.screenshot({ path: `test-results/shell-${colorScheme}-${width}.png`, fullPage: true });
    });
  }
}
