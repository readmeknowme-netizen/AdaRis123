import { expect, test } from '@playwright/test';

test('вход сохраняет токены авторизации', async ({ page }) => {
  await page.route('**/auth/register/', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: false }),
      });
      return;
    }

    await route.fulfill({ status: 404 });
  });

  await page.route('**/auth/login/', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access: 'e2e-access-token',
        refresh: 'e2e-refresh-token',
      }),
    });
  });

  await page.goto('/');
  await page.getByLabel('Логин').fill('e2e-student');
  await page.getByLabel('Пароль').fill('test-password');
  await page.getByRole('button', { name: 'Войти' }).click();

  await expect.poll(
    () => page.evaluate(() => localStorage.getItem('access_token')),
  ).toBe('e2e-access-token');

  await expect.poll(
    () => page.evaluate(() => localStorage.getItem('refresh_token')),
  ).toBe('e2e-refresh-token');
});
