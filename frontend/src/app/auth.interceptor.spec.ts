import { provideHttpClient, withInterceptors, HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    sessionStorage.removeItem('accessToken');
    sessionStorage.removeItem('currentAccount');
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
    auth.setSession({
      uuid: 'user-1', username: 'sara', first_name: 'Sara', last_name: 'Test',
      email: 'sara@example.com', year_graduation: 2027, type: 'student',
      home_city: 'Nashville', created_at: '2026-01-01', role: 'user', status: 'active',
      access_token: 'signed-token', token_type: 'bearer', expires_at: '2026-01-02',
    });
  });

  afterEach(() => {
    http.verify();
    auth.clearSession();
  });

  it('preserves a valid session after a 401 password-verification failure', () => {
    client.delete('/accounts', { body: { email: 'sara@example.com', password: 'wrong' } })
      .subscribe({ error: () => undefined });

    http.expectOne('/accounts').flush(
      { detail: 'Invalid email or password' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.token).toBe('signed-token');
    expect(auth.account()?.uuid).toBe('user-1');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('clears and redirects after a rejected bearer token', () => {
    client.delete('/accounts', { body: { email: 'sara@example.com', password: 'secret' } })
      .subscribe({ error: () => undefined });

    http.expectOne('/accounts').flush(
      { detail: 'Invalid or expired bearer token' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.token).toBeNull();
    expect(auth.account()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'session-expired' } });
  });
});
