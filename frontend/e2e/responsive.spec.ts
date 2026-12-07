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

test('guest login and registration links navigate without a page reload', async ({ page }) => {
  await page.goto('/login');
  await page.evaluate(() => { document.documentElement.dataset.navigationProof = 'same-document'; });
  await page.getByRole('link', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.locator('html')).toHaveAttribute('data-navigation-proof', 'same-document');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

  await page.getByRole('link', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('html')).toHaveAttribute('data-navigation-proof', 'same-document');
  await expect(page.getByRole('heading', { name: 'Beli for Vandy' })).toBeVisible();
});

async function setup(page: Page, authenticated = false): Promise<void> {
  await page.route('http://127.0.0.1:18000/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown;
    if (path === '/accounts/me') {
      if (authenticated) {
        await route.fulfill({ json: { ...account, csrf_token: 'responsive-test-csrf-token' } });
      } else {
        await route.fulfill({ status: 401, json: { detail: 'Invalid or expired session' } });
      }
      return;
    } else if (path === '/locations/') json = locations;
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
    } else if (path === '/moderation/reviews') {
      json = { items: [{ ...review, reviewer_name: 'Another', username: 'anotheruser', location_name: 'Dining Hall 0' }], page: 1, page_size: 5, total: 1 };
    } else if (path === '/admin/users') {
      json = { items: [{ ...account, review_count: 1, status: 'active', created_at: '2026-01-01T00:00:00Z' }], page: 1, page_size: 25, total: 1 };
    } else if (path === '/admin/audit-log') {
      json = { items: [], page: 1, page_size: 10, total: 0 };
    }
    else {
      await route.fulfill({ status: 404, json: { detail: `Unexpected test request: ${path}` } });
      return;
    }
    await route.fulfill({ json });
  });
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const { documentWidth, overflowingElements } = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const overflowingElements = Array.from(document.querySelectorAll('*'))
      .map((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          element: `${element.tagName.toLowerCase()}${typeof element.className === 'string' && element.className
            ? `.${element.className.trim().replace(/\s+/g, '.')}`
            : ''}`,
          right: Math.round(bounds.right * 100) / 100,
        };
      })
      .filter(({ right }) => right > viewportWidth)
      .sort((left, right) => right.right - left.right)
      .slice(0, 5);
    return {
      documentWidth: document.documentElement.scrollWidth,
      overflowingElements,
    };
  });
  expect(
    documentWidth,
    `Horizontal overflow at ${page.url()}: ${JSON.stringify(overflowingElements)}`,
  ).toBe(page.viewportSize()!.width);
}

async function expectSharedPageTypography(page: Page, path: string, width: number): Promise<void> {
  const layout = page.locator('.page-layout');
  const title = layout.locator('h1.page-title');
  await expect(title, path).toBeVisible();
  if (path === '/locations/hall-0') await expect(title).toHaveText('Dining Hall 0');
  const spacing = await layout.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      width: element.getBoundingClientRect().width,
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
    };
  });
  expect(spacing, path).toEqual({
    width: Math.min(width, 1100),
    padding: width < 576 ? ['24px', '16px', '48px', '16px'] : ['32px', '24px', '64px', '24px'],
  });
  const titleStyle = await title.evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight];
  });
  expect(titleStyle, path).toEqual(['Roboto, sans-serif', '32px', '500', '38.4px']);

  const description = layout.locator('.page-description');
  if (path !== '/rankings') {
    await expect(description, path).toBeVisible();
    const descriptionStyle = await description.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight];
    });
    expect(descriptionStyle, path).toEqual(['Roboto, sans-serif', '17px', '400', '27.2px']);
  }
}

test('buttons and tags use the sign-up palette throughout the app', async ({ page }) => {
  await setup(page);
  await page.goto('/register');
  await page.getByLabel('Username').fill('newuser');
  await page.getByLabel('Email', { exact: true }).first().fill('new@example.com');
  await page.getByLabel('First name').fill('New');
  await page.getByLabel('Last name').fill('User');
  await page.getByLabel('Password', { exact: true }).first().fill('password');
  await page.getByLabel('Home city').fill('Nashville');

  const primary = page.getByRole('button', { name: 'Create account' });
  await expect(primary).toBeEnabled();
  const primaryStyle = await primary.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color, radius: style.borderRadius };
  });
  expect(primaryStyle).toEqual({ background: 'rgb(134, 109, 75)', color: 'rgb(255, 255, 255)', radius: '999px' });

  const authenticatedPage = await page.context().newPage();
  await setup(authenticatedPage, true);
  await authenticatedPage.goto('/manage-account');
  const outlined = authenticatedPage.getByRole('button', { name: 'Delete account' });
  await authenticatedPage.getByLabel('Password', { exact: true }).fill('password');
  await expect(outlined).toBeEnabled();
  expect(await outlined.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color, radius: style.borderRadius };
  })).toEqual(primaryStyle);

  await page.goto('/locations/hall-0');
  const reviewButton = page.getByRole('button', { name: 'Rate & review' });
  await expect(reviewButton).toBeVisible();
  expect(await reviewButton.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color, radius: style.borderRadius };
  })).toEqual(primaryStyle);
  const selectedFilter = page.getByRole('button', { name: 'All', exact: true });
  await expect(selectedFilter).toHaveAttribute('aria-pressed', 'true');
  expect(await selectedFilter.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    color: getComputedStyle(element).color,
  }))).toEqual({ background: primaryStyle.background, color: primaryStyle.color });
  const chip = page.locator('mat-chip').first();
  await expect(chip).toBeVisible();
  expect(await chip.evaluate((element) => getComputedStyle(element).getPropertyValue('--mat-chip-container-shape-radius').trim())).toBe('999px');

  await reviewButton.click();
  const upload = page.locator('.photo-upload-button');
  await expect(upload).toBeVisible();
  expect(await upload.evaluate((element) => getComputedStyle(element).borderRadius)).toBe(primaryStyle.radius);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await authenticatedPage.goto('/friends');
  const toggle = authenticatedPage.getByRole('button', { name: 'Discover', exact: true });
  await expect(toggle).toBeVisible();
  await expect.poll(() => toggle.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(primaryStyle.background);
  const follow = authenticatedPage.getByRole('button', { name: 'Follow', exact: true });
  await expect(follow).toBeVisible();
  expect(await follow.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(primaryStyle.background);

  await authenticatedPage.goto('/profile');
  const badge = authenticatedPage.locator('.rating-badge');
  await expect(badge).toBeVisible();
  expect(await badge.evaluate((element) => ({
    radius: getComputedStyle(element).borderRadius,
    color: getComputedStyle(element).color,
  }))).toEqual({ radius: primaryStyle.radius, color: 'rgb(93, 73, 47)' });
  await authenticatedPage.close();
});

test('pages share responsive content spacing and heading typography', async ({ page }) => {
  await setup(page);
  const authenticatedPage = await page.context().newPage();
  await setup(authenticatedPage, true);
  const anonymousPages = ['/login', '/register'];
  const authenticatedPages = [
    '/locations', '/locations/hall-0', '/profile', '/manage-account', '/users/user-2',
    '/friends', '/friend-feed', '/favorite-dishes', '/rankings', '/moderation', '/admin',
  ];

  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await authenticatedPage.setViewportSize({ width, height: 800 });
    for (const path of anonymousPages) {
      await page.goto(path);
      await expectSharedPageTypography(page, path, width);
    }
    for (const path of authenticatedPages) {
      await authenticatedPage.goto(path);
      await expectSharedPageTypography(authenticatedPage, path, width);
    }
  }
  await authenticatedPage.close();
});

for (const width of [320, 575, 576, 767, 768, 991, 992, 1199, 1200]) {
test(`all pages and interactive layouts fit at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await setup(page);
  const authenticatedPage = await page.context().newPage();
  await authenticatedPage.setViewportSize({ width, height: 800 });
  await setup(authenticatedPage, true);
  const anonymousPages = [
    ['/login', 'Beli for Vandy'], ['/register', 'Create your account'],
  ];
  const authenticatedPages = [
    ['/locations', 'Dining spots'], ['/locations/hall-0', 'Reviews'],
    ['/profile', 'Dining rankings'], ['/manage-account', 'Manage Account'],
    ['/users/user-2', 'Dining rankings'],
    ['/friends', 'Find your people.'], ['/friend-feed', 'Friend Feed'],
    ['/favorite-dishes', 'Favorite dishes'], ['/rankings', 'My rankings'],
    ['/moderation', 'Moderation dashboard'], ['/admin', 'Moderation dashboard'],
  ];
  for (const [path, heading] of anonymousPages) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  for (const [path, heading] of authenticatedPages) {
    await authenticatedPage.goto(path);
    await expect(authenticatedPage.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    if (path === '/friends') await expect(authenticatedPage.locator('.person-card')).toBeVisible();
    if (path === '/favorite-dishes') await expect(authenticatedPage.locator('.favorite-dish')).toBeVisible();
    if (path === '/rankings') {
      await authenticatedPage.getByRole('button', { name: 'Change' }).click();
      await expect(authenticatedPage.locator('.inline-editor')).toBeVisible();
    }
    if (path === '/moderation' || path === '/admin') {
      await expect(authenticatedPage.getByRole('heading', { name: 'Review management' })).toBeVisible();
      await expect(authenticatedPage.locator('.review-entry')).toBeVisible();
    }
    await expectNoHorizontalOverflow(authenticatedPage);
    if (path === '/locations/hall-0') {
      await authenticatedPage.getByRole('button', { name: 'Rate & review' }).click();
      await expect(authenticatedPage.getByRole('dialog')).toBeVisible();
      await expectNoHorizontalOverflow(authenticatedPage);
      const dialog = authenticatedPage.getByRole('dialog');
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await authenticatedPage.getByRole('button', { name: 'Cancel' }).click();
    }
  }
  await authenticatedPage.close();
});
}

test('dining grid changes columns at the requested breakpoints', async ({ page }) => {
  await setup(page, true);
  await page.goto('/locations');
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
