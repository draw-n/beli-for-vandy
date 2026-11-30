import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { apiBaseUrl } from './api/api-base-url';
import { AuthService } from './auth.service';
import { AuthSessionService } from './auth-session.service';

describe('AuthSessionService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  it('restores a session and its CSRF token before initialization completes', async () => {
    const service = TestBed.inject(AuthSessionService);
    const auth = TestBed.inject(AuthService);
    const initialization = service.initialize();
    const request = TestBed.inject(HttpTestingController).expectOne(`${apiBaseUrl}/accounts/me`);
    request.flush({
      uuid: 'user-1',
      username: 'ava',
      csrf_token: 'restored-csrf-token',
    });
    await initialization;
    expect(auth.account()?.uuid).toBe('user-1');
    expect(auth.csrfTokenForRequest).toBe('restored-csrf-token');
    expect(auth.sessionCheckFailed()).toBe(false);
  });

  it('treats a missing session as an anonymous state', async () => {
    const service = TestBed.inject(AuthSessionService);
    const auth = TestBed.inject(AuthService);
    const initialization = service.initialize();
    TestBed.inject(HttpTestingController).expectOne(`${apiBaseUrl}/accounts/me`).flush(
      { detail: 'Invalid or expired session' },
      { status: 401, statusText: 'Unauthorized' },
    );
    await initialization;
    expect(auth.isAuthenticated).toBe(false);
    expect(auth.sessionCheckFailed()).toBe(false);
  });

  it('surfaces a failed session check without trusting cached account state', async () => {
    const service = TestBed.inject(AuthSessionService);
    const auth = TestBed.inject(AuthService);
    const initialization = service.initialize();
    TestBed.inject(HttpTestingController).expectOne(`${apiBaseUrl}/accounts/me`).flush(
      { detail: 'Unavailable' },
      { status: 503, statusText: 'Unavailable' },
    );
    await initialization;
    expect(auth.isAuthenticated).toBe(false);
    expect(auth.sessionCheckFailed()).toBe(true);
  });

  it('does not authenticate an account if the response omits its CSRF token', async () => {
    const service = TestBed.inject(AuthSessionService);
    const auth = TestBed.inject(AuthService);
    const initialization = service.initialize();
    TestBed.inject(HttpTestingController).expectOne(`${apiBaseUrl}/accounts/me`).flush({
      uuid: 'user-1',
      username: 'ava',
    });
    await initialization;
    expect(auth.isAuthenticated).toBe(false);
    expect(auth.sessionCheckFailed()).toBe(true);
  });
});
