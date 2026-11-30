import { expect, test, type Page } from '@playwright/test';

const account = {
  uuid: 'user-1', username: 'testuser', first_name: 'Test', last_name: 'User',
  email: 'test@example.com', home_city: 'Nashville', type: 'student', role: 'admin',
};
const person = { ...account, uuid: 'user-2', username: 'anotheruser', first_name: 'Another' };
const locations = Array.from({ length: 4 }, (_, index) => ({
  uuid: `hall-${index}`, name: `Dining Hall ${index}`, address: 'Vanderbilt Campus',
  tags: ['Dining hall'], hours: [['Monday', '8:00 AM', '8:00 PM']],
}));
const review = {
  uuid: 'review-1', user_id: 'user-2', location_id: 'hall-0', rating: 8,
  note: 'A pleasant meal', meal_type: 'Lunch', created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z', photo_ids: [], favorite_dishes: ['Pasta'],
};

async function setup(page: Page): Promise<void> {
  await page.addInitScript((user) => {
    sessionStorage.setItem('currentAccount', JSON.stringify(user));
    sessionStorage.setItem('accessToken', 'responsive-test-token');
  }, account);
  await page.route('http://127.0.0.1:18000/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown;
    if (path === '/locations/') json = locations;
    else if (path.startsWith('/locations/')) json = locations[0];
    else if (path === '/accounts/public') json = [account, person];
    else if (path === '/accounts') json = [account, person];
    else if (path === '/follows/') json = [];
    else if (path === '/reviews/friend-feed') json = { reviews: [review], has_more: false };
    else if (path === '/reviews/') json = [review];
    else if (path === '/favorite-dishes/') {
      json = [{ uuid: 'dish-1', name: 'Pasta', location_id: 'hall-0', location_name: 'Dining Hall 0' }];
    } else if (path === '/personal-rankings/') {
      json = { rated: [{ location_id: 'hall-0', location_name: 'Dining Hall 0', rank: 1, rating: 8 }], unrated: [] };
    } else if (path.startsWith('/personal-rankings/users/')) {
      json = [{ location_id: 'hall-0', location_name: 'Dining Hall 0', rank: 1, rating: 8 }];
    } else if (path === '/moderation/queue') {
      json = { items: [{ uuid: 'report-1', target_type: 'review', target_id: 'review-1',
        reason: 'Reason', created_at: '2026-01-01T00:00:00Z', target: { note: 'Review' } }] };
    } else if (path === '/admin/audit-log') json = [];
    else {
      await route.fulfill({ status: 404, json: { detail: `Unexpected test request: ${path}` } });
      return;
    }
    await route.fulfill({ json });
  });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }))).toEqual({
    viewport: page.viewportSize()!.width,
    document: page.viewportSize()!.width,
  });
}

for (const width of [320, 575, 576, 767, 768, 991, 992, 1199, 1200]) {
test(`all pages and interactive layouts fit at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await setup(page);
  const pages = [
    ['/login', 'Beli for Vandy'], ['/register', 'Create your account'], ['/locations', 'Dining spots'],
    ['/locations/hall-0', 'Reviews'], ['/profile', 'Dining rankings'],
    ['/users/user-2', 'Dining rankings'], ['/friends', 'Find your people.'],
    ['/friend-feed', 'Friend Feed'], ['/favorite-dishes', 'Favorite dishes'],
    ['/rankings', 'My rankings'], ['/moderation', 'Moderation queue'], ['/admin', 'Account controls'],
  ];
  await page.goto('/login');
  for (const [path, heading] of pages) {
    await page.evaluate((url) => {
      history.pushState({}, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    if (path === '/friends') await expect(page.locator('.person-card')).toBeVisible();
    if (path === '/favorite-dishes') await expect(page.locator('.favorite-dish')).toBeVisible();
    if (path === '/rankings') {
      await page.getByRole('button', { name: 'Change' }).click();
      await expect(page.locator('.inline-editor')).toBeVisible();
    }
    if (path === '/moderation' || path === '/admin') await expect(page.locator('.report')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    if (path === '/locations/hall-0') {
      await page.getByRole('button', { name: 'Rate & review' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const dialog = page.getByRole('dialog');
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
  }
});
}

test('dining grid changes columns at the requested breakpoints', async ({ page }) => {
  await setup(page);
  await page.goto('/login');
  await page.getByRole('link', { name: 'Dining', exact: true }).click();
  await expect(page.locator('.dining-card')).toHaveCount(4);
  for (const [width, columns] of [
    [320, 1], [575, 1], [576, 2], [767, 2], [768, 2],
    [991, 2], [992, 3], [1199, 3], [1200, 4],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    const actualColumns = await page.locator('.dining-grid').evaluate(
      (grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length,
    );
    expect(actualColumns, `viewport ${width}px`).toBe(columns);
    await expectNoHorizontalOverflow(page);
  }
});
