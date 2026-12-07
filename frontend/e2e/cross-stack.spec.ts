import { expect, test, type Page } from '@playwright/test';

interface TestAccount {
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  homeCity: string;
}

const account = (prefix: string): TestAccount => ({
  username: `${prefix}_${Date.now()}`,
  firstName: `${prefix}First`,
  lastName: 'Integration',
  email: `${prefix}_${Date.now()}@example.com`,
  password: 'test-password-123',
  homeCity: 'Nashville',
});

async function register(page: Page, user: TestAccount): Promise<void> {
  page.on('pageerror', (error) => console.error('Browser page error:', error.message));
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Delete account' })).toHaveCount(0);
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('First name').fill(user.firstName);
  await page.getByLabel('Last name').fill(user.lastName);
  await page.locator('input[name="email"]').fill(user.email);
  await page.locator('input[name="password"]').fill(user.password);
  await page.getByRole('combobox', { name: 'Account type' }).click();
  await page.getByRole('option', { name: 'Student', exact: true }).click();
  await page.getByLabel('Home city').fill(user.homeCity);
  const response = page.waitForResponse((r) => r.url().endsWith('/accounts') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create account' }).click();
  const registrationResponse = await response;
  const responseBody = await registrationResponse.json();
  expect(registrationResponse.status(), JSON.stringify(responseBody)).toBe(201);
  expect(responseBody.username).toBe(user.username);
  await expect(page).toHaveURL(/\/login\?reason=account-created$/);
  expect(await page.evaluate(() => sessionStorage.getItem('accessToken'))).toBeNull();
}

async function login(page: Page, user: TestAccount): Promise<{ uuid: string; csrfToken: string }> {
  await page.goto('/login');
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password').fill(user.password);
  const response = page.waitForResponse((r) => r.url().endsWith('/accounts/login') && r.request().method() === 'POST');
  const restore = page.waitForResponse((r) =>
    r.url().endsWith('/accounts/me') && r.request().method() === 'GET' && r.status() === 200,
  );
  await page.getByRole('button', { name: 'Log in' }).click();
  const loginResponse = await response;
  expect(loginResponse.ok()).toBeTruthy();
  await expect(page).toHaveURL(/\/locations$/);
  const loginPayload = await loginResponse.json();
  expect(loginPayload).not.toHaveProperty('access_token');
  expect(loginPayload).not.toHaveProperty('csrf_token');
  expect(await page.evaluate(() => sessionStorage.getItem('accessToken'))).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem('currentAccount'))).toBeNull();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  const me = await restore;
  const authenticatedAccount = await me.json();
  expect(authenticatedAccount.uuid).toBe(loginPayload.uuid);
  expect(authenticatedAccount.csrf_token).toBeTruthy();
  const sessionCookie = (await page.context().cookies('http://127.0.0.1:18000'))
    .find((cookie) => cookie.name.endsWith('beli_session'));
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.expires).toBeGreaterThan(Date.now() / 1000 + 24 * 60 * 60);
  expect(sessionCookie?.expires).toBeLessThanOrEqual(Date.now() / 1000 + 7 * 24 * 60 * 60 + 60);
  return { uuid: loginPayload.uuid, csrfToken: authenticatedAccount.csrf_token };
}

test('Angular completes real account, location, review, friends, and photo HTTP flows against FastAPI', async ({ page, request, playwright }) => {
  test.setTimeout(90_000);
  const first = account('first');
  const second = account('second');

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);

  await register(page, first);

  // Login failure is a real request to FastAPI and should keep the user on login.
  await page.getByLabel('Username').fill(first.username);
  await page.getByLabel('Password').fill('incorrect-password');
  const badLoginResponsePromise = page.waitForResponse((r) => r.url().endsWith('/accounts/login') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Log in' }).click();
  expect((await badLoginResponsePromise).status()).toBe(401);
  await expect(page.getByRole('alert')).toContainText('Invalid username or password');

  const firstLogin = await login(page, first);

  await page.goto('/');
  await expect(page).toHaveURL(/\/locations$/);

  const secondRegistration = await request.post('http://127.0.0.1:18000/accounts', {
    data: {
      username: second.username,
      first_name: second.firstName,
      last_name: second.lastName,
      email: second.email,
      password: second.password,
      year_graduation: null,
      type: 'student',
      home_city: second.homeCity,
    },
  });

  expect(secondRegistration.status()).toBe(201);

  // Have the second synthetic account follow the signed-in user first.
  const secondAccountRequest = await playwright.request.newContext();
  const secondLogin = await secondAccountRequest.post('http://127.0.0.1:18000/accounts/login', {
    headers: {
      Origin: 'http://127.0.0.1:14200',
      'X-Login-CSRF': 'login',
    },
    data: { username: second.username, password: second.password },
  });
  expect(secondLogin.ok()).toBeTruthy();
  const secondLoginPayload = await secondLogin.json();
  const secondCookie = secondLogin.headers()['set-cookie'].split(';', 1)[0];
  const secondSession = await secondAccountRequest.get('http://127.0.0.1:18000/accounts/me', {
    headers: { Cookie: secondCookie },
  });
  const secondCsrfToken = (await secondSession.json()).csrf_token;
  const incomingFollow = await secondAccountRequest.post('http://127.0.0.1:18000/follows/', {
    headers: {
      Cookie: secondCookie,
      Origin: 'http://127.0.0.1:14200',
      'X-CSRF-Token': secondCsrfToken,
    },
    data: {
      from_user_id: secondLoginPayload.uuid,
      to_user_id: firstLogin.uuid,
      is_mutual: false,
      created_at: new Date().toISOString(),
    },
  });
  expect(incomingFollow.ok()).toBeTruthy();
  await secondAccountRequest.dispose();

  // Angular Discover search and Follow/Unfollow mutations use the real API.
  await page.getByRole('link', { name: 'Friends', exact: true }).click();
  await page.getByLabel('Search people').fill(second.firstName);
  await expect(page.getByText(`${second.firstName} ${second.lastName}`)).toBeVisible();
  await page.getByRole('button', { name: 'Follow back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No people found' })).toBeVisible();
  const follows = await request.get('http://127.0.0.1:18000/follows/');
  const relationships = await follows.json();
  expect(relationships).toHaveLength(2);
  expect(relationships.every((relationship: { is_mutual: boolean }) => relationship.is_mutual)).toBe(true);
  await page.getByRole('button', { name: /Friends/ }).click();
  await expect(page.getByRole('button', { name: 'Following', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Following', exact: true }).click();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await page.getByLabel('Search people').fill(second.firstName);
  await expect(page.getByRole('button', { name: 'Follow back', exact: true })).toBeVisible();
  const afterUnfollow = await (await request.get('http://127.0.0.1:18000/follows/')).json();
  expect(afterUnfollow).toHaveLength(1);
  expect(afterUnfollow[0].is_mutual).toBe(false);
  await page.getByRole('link', { name: 'Dining', exact: true }).click();

  // The list and detail route both request location data from the test API.
  await expect(page.locator('.dining-card')).toContainText('Integration Commons');
  await page.locator('.dining-card').click();
  await expect(page).toHaveURL(/\/locations\/integration-commons$/);
  await expect(page.getByRole('heading', { name: 'Reviews', exact: true })).toBeVisible();

  await page.getByRole('button', { name: /Rate & review/ }).click();
  await page.getByRole('spinbutton', { name: 'Rating' }).fill('9');
  await page.getByRole('combobox', { name: 'Meal' }).click();
  await page.getByRole('option', { name: 'Lunch' }).click();
  await page.getByRole('textbox', { name: 'Review' }).fill('A real browser-to-API review');
  const pngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#d98b4d';
    context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png');
  });
  const png = Buffer.from(pngDataUrl.split(',')[1], 'base64');
  await page.locator('input[type="file"]').setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByAltText('Selected food photo preview')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit review' })).toBeEnabled();

  const csrfToken = firstLogin.csrfToken;
  const uploadResponse = page.waitForResponse((r) => r.url().endsWith('/photos/') && r.request().method() === 'POST');
  const createResponse = page.waitForResponse((r) => r.url().endsWith('/reviews/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Submit review' }).click();
  const uploaded = await uploadResponse;
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  expect(uploaded.request().headers()['x-csrf-token']).toBe(csrfToken);
  const created = await createResponse;
  expect(created.request().headers()['x-csrf-token']).toBe(csrfToken);
  const successReceivedAt = process.hrtime.bigint();
  expect(created.status()).toBe(200);
  const savedReview = await created.json();
  expect(savedReview.photo_ids).toHaveLength(1);
  await expect(page.getByText('A real browser-to-API review')).toBeVisible();
  const elapsedMs = Number(process.hrtime.bigint() - successReceivedAt) / 1_000_000;
  test.info().annotations.push({ type: 'create-to-visible-ms', description: elapsedMs.toFixed(1) });
  console.info(`Review visible ${elapsedMs.toFixed(1)} ms after successful FastAPI response`);
  expect(elapsedMs).toBeLessThan(5_000);
  await expect(page.locator('.rating-card .score').nth(0)).toContainText('9.0');
  await expect(page.locator('.rating-card .score').nth(2)).toContainText('1');

  // Confirm the API persisted it, and the exact saved image is served publicly.
  const persisted = await request.get('http://127.0.0.1:18000/reviews/?location_id=integration-commons');
  expect((await persisted.json()).map((review) => review.uuid)).toContain(savedReview.uuid);
  const image = await request.get(`http://127.0.0.1:18000/photos/${savedReview.photo_ids[0]}`);
  expect(image.ok()).toBeTruthy();
  expect(image.headers()['content-type']).toMatch(/^image\//);
  const unauthenticatedUpload = await request.post('http://127.0.0.1:18000/photos/', {
    multipart: { file: { name: 'expired.png', mimeType: 'image/png', buffer: png } },
  });
  expect(unauthenticatedUpload.status()).toBe(401);
  await expect(page.locator('.review-photos img')).toHaveAttribute('src', new RegExp(savedReview.photo_ids[0]));
  await expect(page.locator('.photo-row img')).toHaveCount(1);
  expect(csrfToken).toBeTruthy();

  await page.getByRole('link', { name: `View profile for ${first.firstName} ${first.lastName}` }).click();
  await expect(page).toHaveURL(new RegExp(`/profile/${firstLogin.uuid}$`));
  await expect(page.getByRole('heading', { name: `${first.firstName} ${first.lastName}` })).toBeVisible();
  await expect(page.getByText('A real browser-to-API review')).toBeVisible();
  await expect(page.locator('.review-photos img')).toHaveCount(1);
  await page.getByRole('link', { name: 'Dining', exact: true }).click();
  await page.locator('.dining-card').click();

  // Edit and delete are confirmed by FastAPI responses and refreshed UI state.
  await page.getByRole('button', { name: 'Options for your review' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Review' }).fill('Edited through the browser');
  const updateResponse = page.waitForResponse((r) => r.url().endsWith(`/reviews/${savedReview.uuid}`) && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Save changes' }).click();
  const updated = await updateResponse;
  expect(updated.ok()).toBeTruthy();
  expect((await updated.json()).photo_ids).toEqual(savedReview.photo_ids);
  await expect(page.getByText('Edited through the browser')).toBeVisible();

  await page.getByRole('button', { name: 'Options for your review' }).click();
  const deleteResponse = page.waitForResponse((r) => r.url().endsWith(`/reviews/${savedReview.uuid}`) && r.request().method() === 'DELETE');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  // ReviewItem emits the delete action directly; no confirmation dialog is used.
  expect((await deleteResponse).ok()).toBeTruthy();
  await expect(page.getByText('Edited through the browser')).toHaveCount(0);
  await expect(page.locator('.rating-card .score').nth(0)).toContainText('—');
  await expect(page.locator('.rating-card .score').nth(2)).toContainText('0');
  await expect(page.locator('.photo-row img')).toHaveCount(0);

});

test('session restore and logout stay consistent across tabs', async ({ page }) => {
  const user = account('tabs');
  await register(page, user);
  await login(page, user);

  const secondTab = await page.context().newPage();
  await secondTab.goto('/locations');
  await expect(secondTab.getByRole('link', { name: 'Profile', exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main navigation' })
    .getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(secondTab).toHaveURL(/\/login$/);
  await expect(secondTab.getByText('Your session expired. Please log in again.')).toBeVisible();
});

test('a persisted session cookie restores account state in a new browser context', async ({ page, browser }) => {
  const user = account('restart');
  await register(page, user);
  await login(page, user);

  const persistedCookies = await page.context().storageState();
  const restartedBrowser = await browser.newContext({ storageState: persistedCookies });
  try {
    const restoredPage = await restartedBrowser.newPage();
    await restoredPage.goto('/locations');
    await expect(restoredPage.getByRole('link', { name: 'Profile', exact: true })).toBeVisible();
  } finally {
    await restartedBrowser.close();
  }
});

test('account deletion is authenticated, confirmed, and limited to the current user', async ({ page, request, browser }) => {
  const owner = account('delete_owner');
  const other = account('delete_other');
  const accountsUrl = 'http://127.0.0.1:18000/accounts';
  const credentials = { email: owner.email, password: owner.password };

  await page.goto('/manage-account');
  await expect(page).toHaveURL(/\/login\?returnUrl=/);

  const unauthenticatedDelete = await request.delete(accountsUrl, { data: credentials });
  expect(unauthenticatedDelete.status()).toBe(401);
  expect((await unauthenticatedDelete.json()).detail).toBe('Invalid or expired session');

  await register(page, owner);
  const otherCreated = await request.post(accountsUrl, {
    data: {
      username: other.username,
      first_name: other.firstName,
      last_name: other.lastName,
      email: other.email,
      password: other.password,
      year_graduation: null,
      type: 'student',
      home_city: other.homeCity,
    },
  });
  expect(otherCreated.status()).toBe(201);

  const otherContext = await browser.newContext({ baseURL: 'http://127.0.0.1:14200' });
  try {
    const otherPage = await otherContext.newPage();
    const otherLogin = await login(otherPage, other);
    const otherSessionCookie = (await otherContext.cookies(accountsUrl))
      .find((cookie) => cookie.name.endsWith('beli_session'));
    expect(otherSessionCookie).toBeDefined();

    const cannotDeleteOwner = await request.delete(accountsUrl, {
      data: credentials,
      headers: {
        Cookie: `${otherSessionCookie?.name}=${otherSessionCookie?.value}`,
        Origin: 'http://127.0.0.1:14200',
        'X-CSRF-Token': otherLogin.csrfToken,
      },
    });
    expect(cannotDeleteOwner.status()).toBe(401);
    expect((await cannotDeleteOwner.json()).detail).toBe('Invalid email or password');
  } finally {
    await otherContext.close();
  }

  const ownerLogin = await login(page, owner);
  const manageLink = page.getByRole('link', { name: 'Manage Account', exact: true });
  await expect(manageLink).toBeVisible();
  expect(await page.locator('nav').evaluate((nav) => {
    const items = Array.from(nav.children);
    const logoutIndex = items.findIndex((item) => item.matches('button.logout'));
    const manageIndex = items.findIndex((item) => item.matches('a[routerLink="/manage-account"]'));
    return manageIndex === logoutIndex + 1;
  })).toBe(true);
  await manageLink.click();
  await expect(page).toHaveURL(/\/manage-account$/);
  await expect(page.getByLabel('Email')).toHaveValue(owner.email);

  let deletionRequests = 0;
  page.on('request', (browserRequest) => {
    if (browserRequest.method() === 'DELETE' && new URL(browserRequest.url()).pathname === '/accounts') {
      deletionRequests += 1;
    }
  });

  await page.getByLabel('Password').fill(owner.password);
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(deletionRequests).toBe(0);
  expect((await page.context().cookies(accountsUrl))
    .some((cookie) => cookie.name.endsWith('beli_session'))).toBe(true);

  await page.getByLabel('Password').fill('incorrect-password');
  const wrongPasswordResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith('/accounts') && response.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  const wrongPasswordResponse = await wrongPasswordResponsePromise;
  expect(wrongPasswordResponse.status()).toBe(401);
  expect(wrongPasswordResponse.request().headers()['x-csrf-token']).toBe(ownerLogin.csrfToken);
  expect(wrongPasswordResponse.request().headers()['authorization']).toBeUndefined();
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
  await expect(page).toHaveURL(/\/manage-account$/);

  await page.getByLabel('Password').fill(owner.password);
  const deletionResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith('/accounts') && response.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  const deletionResponse = await deletionResponsePromise;
  expect(deletionResponse.status()).toBe(204);
  expect(deletionResponse.request().headers()['x-csrf-token']).toBe(ownerLogin.csrfToken);
  expect(deletionResponse.request().headers()['authorization']).toBeUndefined();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => sessionStorage.getItem('accessToken'))).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem('currentAccount'))).toBeNull();

  const deletedLogin = await request.post(`${accountsUrl}/login`, {
    data: { username: owner.username, password: owner.password },
  });
  expect(deletedLogin.status()).toBe(401);
});
