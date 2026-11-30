import { provideHttpClient, withInterceptors, HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Router } from '@angular/router';
import { apiBaseUrl } from './api/api-base-url';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { authenticate } from './testing/auth-test-helpers';

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let auth: AuthService;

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
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    client.get('https://unrelated.example/private').subscribe({ error: () => undefined });
    http.expectOne('https://unrelated.example/private').flush(
      { detail: 'Unauthorized' },
      { status: 401, statusText: 'Unauthorized' },
    );
    expect(auth.isAuthenticated).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
});
