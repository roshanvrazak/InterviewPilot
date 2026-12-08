import { test, expect } from './fixtures';

for (const extension of ['pdf', 'docx']) {
  test(`${extension} upload exposes success, remains editable and survives Back`, async ({ page, service }) => {
    void service;
    await page.goto('/');
    await page.getByRole('button', { name: /Product Manager/ }).click();
    await page.getByRole('button', { name: 'Easy', exact: true }).click();
    await page.getByLabel('Choose File').setInputFiles({
      name: `synthetic-job.${extension}`, mimeType: extension === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('synthetic document'),
    });
    await expect(page.getByRole('status')).toContainText(`Loaded synthetic-job.${extension}`);
    await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Build accessible web applications.');
    await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
    await expect(page.getByText('Included', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(`Loaded synthetic-job.${extension}`);
    await expect(page.getByRole('button', { name: 'Easy', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('Edited description');
    await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Edited description');
  });
}

test('pending upload cannot overwrite later pasted text', async ({ page, service }) => {
  void service;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/parse-jd', async route => {
    await gate;
    await route.fulfill({ json: { text: 'Stale uploaded description' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByLabel('Choose File').setInputFiles({ name: 'job.pdf', mimeType: 'application/pdf', buffer: Buffer.from('synthetic') });
  await expect(page.getByRole('status')).toContainText('Reading job.pdf');
  await expect(page.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('My newer pasted text');
  release();
  await expect(page.getByRole('status')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('My newer pasted text');
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('My newer pasted text');
});

for (const failure of ['unsupported', 'http', 'empty', 'malformed']) {
  test(`upload ${failure} failure preserves choices and offers manual fallback`, async ({ page, service }) => {
    void service;
    let requests = 0;
    await page.route('**/api/parse-jd', async route => {
      requests++;
      await route.fulfill(failure === 'http' ? { status: 500, body: 'Synthetic error' }
        : { json: failure === 'empty' ? { text: '' } : { text: null } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: /DevOps Engineer/ }).click();
    await page.getByRole('button', { name: 'Hard', exact: true }).click();
    await page.getByLabel('JOB DESCRIPTION', { exact: true }).fill('Keep this text');
    await page.getByLabel('Choose File').setInputFiles({
      name: failure === 'unsupported' ? 'job.txt' : 'job.docx',
      mimeType: 'application/octet-stream', buffer: Buffer.from('synthetic'),
    });
    await expect(page.getByRole('status')).toContainText(failure === 'unsupported' ? 'Choose a PDF or DOCX' : 'Could not read this file');
    expect(requests).toBe(failure === 'unsupported' ? 0 : 1);
    await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('Keep this text');
    await expect(page.getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Check microphone', exact: true })).toBeEnabled();
  });
}

test('leaving a pending upload reports cancellation instead of a permanent pending state', async ({ page, service }) => {
  void service;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/parse-jd', async route => {
    await gate;
    await route.fulfill({ json: { text: 'Late response' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Software Engineer/ }).click();
  await page.getByLabel('Choose File').setInputFiles({ name: 'job.pdf', mimeType: 'application/pdf', buffer: Buffer.from('synthetic') });
  await expect(page.getByRole('status')).toContainText('Reading');
  await page.getByRole('button', { name: 'Check microphone', exact: true }).click();
  release();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Upload cancelled');
  await expect(page.getByLabel('JOB DESCRIPTION', { exact: true })).toHaveValue('');
});
