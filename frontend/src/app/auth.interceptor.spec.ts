import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { apiBaseUrl } from './api/api-base-url';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { authenticate } from './testing/auth-test-helpers';

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    authenticate(auth);
  });

  afterEach(() => http.verify());

  it('sends cookies and the in-memory CSRF token only to unsafe API requests', () => {
    client.post(`${apiBaseUrl}/reviews/`, {}).subscribe();
    const request = http.expectOne(`${apiBaseUrl}/reviews/`);
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({});

    client.post('https://unrelated.example/submit', {}).subscribe();
    const unrelated = http.expectOne('https://unrelated.example/submit');
    expect(unrelated.request.withCredentials).toBe(false);
    expect(unrelated.request.headers.has('X-CSRF-Token')).toBe(false);
    expect(unrelated.request.headers.has('X-Login-CSRF')).toBe(false);
    unrelated.flush({});
  });

  it('adds the login-CSRF header without attaching the authenticated session CSRF token', () => {
    client.post(`${apiBaseUrl}/accounts/login`, {}).subscribe();
    const request = http.expectOne(`${apiBaseUrl}/accounts/login`);
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-Login-CSRF')).toBe('login');
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    request.flush({});
  });

  it('does not send CSRF headers on safe API requests', () => {
    client.get(`${apiBaseUrl}/accounts/me`).subscribe();
    const request = http.expectOne(`${apiBaseUrl}/accounts/me`);
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    expect(request.request.headers.has('X-Login-CSRF')).toBe(false);
    request.flush({});
  });

  it('does not clear local state when server logout fails', () => {
    client.post(`${apiBaseUrl}/accounts/logout`, {}).subscribe({ error: () => undefined });
    http.expectOne(`${apiBaseUrl}/accounts/logout`).flush(
      { detail: 'Unable to revoke session' },
      { status: 503, statusText: 'Unavailable' },
    );
    expect(auth.isAuthenticated).toBe(true);
  });

  it('does not clear local state or redirect after an unrelated API 401', () => {
    client.get('https://unrelated.example/private').subscribe({ error: () => undefined });
    http.expectOne('https://unrelated.example/private').flush(
      { detail: 'Unauthorized' },
      { status: 401, statusText: 'Unauthorized' },
    );
    expect(auth.isAuthenticated).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('does not expire the session after account deletion credential verification fails', () => {
    client.delete(`${apiBaseUrl}/accounts`, {
      body: { email: 'test@example.com', password: 'wrong' },
    }).subscribe({ error: () => undefined });
    http.expectOne(`${apiBaseUrl}/accounts`).flush(
      { detail: 'Invalid email or password' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.isAuthenticated).toBe(true);
    expect(auth.sessionExpired()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('expires the session and redirects after a protected API rejects it', () => {
    client.get(`${apiBaseUrl}/reviews/`).subscribe({ error: () => undefined });
    http.expectOne(`${apiBaseUrl}/reviews/`).flush(
      { detail: 'Invalid or expired session' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.isAuthenticated).toBe(false);
    expect(auth.sessionExpired()).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(
      ['/login'],
      { queryParams: { reason: 'session-expired' } },
    );
  });
});
