import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { authInterceptor } from '../auth.interceptor';
import { AuthService } from '../auth.service';
import { authenticate } from '../testing/auth-test-helpers';
import type { Account } from '../types/auth';
import { Profile } from './user-profile';

const baseUrl = 'http://localhost:8000';

function makeAccount(uuid: string): Partial<Account> {
  return {
    uuid,
    username: uuid,
    first_name: 'Test',
    last_name: 'User',
    email: `${uuid}@test.com`,
    type: 'student',
    home_city: 'Nashville',
  };
}

describe('Profile - account deletion', () => {
  const account = makeAccount('user-1');

  function setup(userId?: string, authenticated = true) {
    TestBed.configureTestingModule({
      imports: [Profile],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap(userId ? { id: userId } : {}) } },
        },
      ],
    });
    if (authenticated) authenticate(TestBed.inject(AuthService), account);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Profile);
    const http = TestBed.inject(HttpTestingController);
    if (userId) {
      http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount(userId)]);
    }
    const viewedId = userId ?? account.uuid;
    http.expectOne(`${baseUrl}/reviews/?user_id=${viewedId}`).flush([]);
    http.expectOne(`${baseUrl}/personal-rankings/users/${viewedId}`).flush([]);
    fixture.detectChanges();
    return { fixture, http, router };
  }

  it("only shows deletion on the signed-in user's profile", () => {
    const { fixture, http } = setup('friend-id');
    expect(fixture.nativeElement.textContent).not.toContain('Delete account');
    fixture.componentInstance.deletePassword = 'password';
    fixture.componentInstance.deleteAccount();
    http.expectNone(`${baseUrl}/accounts`);
    http.verify();
  });

  it('deletes the current account and clears the session', async () => {
    const { fixture, http, router } = setup();
    await fixture.whenStable();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.delete-section button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    const input = fixture.nativeElement.querySelector('input[name="deletePassword"]') as HTMLInputElement;
    input.value = 'password';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    fixture.nativeElement.querySelector('.delete-section form').dispatchEvent(new Event('submit'));

    const request = http.expectOne(`${baseUrl}/accounts`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toEqual({ email: account.email, password: 'password' });
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(fixture.componentInstance.deleting).toBe(true);
    request.flush(null);

    expect(fixture.componentInstance.deletePassword).toBe('');
    expect(TestBed.inject(AuthService).isAuthenticated).toBe(false);
    expect(TestBed.inject(AuthService).csrfTokenForRequest).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'account-deleted' } });
    http.verify();
  });

  it('shows invalid credentials without ending the session', () => {
    const { fixture, http, router } = setup('user-1');
    expect(fixture.nativeElement.textContent).toContain('Delete account');
    fixture.componentInstance.deletePassword = 'wrong';
    fixture.componentInstance.deleteAccount();

    http.expectOne(`${baseUrl}/accounts`).flush(
      { detail: 'Invalid email or password' },
      { status: 401, statusText: 'Unauthorized' },
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Invalid email or password');
    expect(fixture.componentInstance.deleting).toBe(false);
    expect(TestBed.inject(AuthService).isAuthenticated).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    http.verify();
  });

  it('still clears an expired session during deletion', () => {
    const { fixture, http, router } = setup();
    fixture.componentInstance.deletePassword = 'password';
    fixture.componentInstance.deleteAccount();
    http.expectOne(`${baseUrl}/accounts`).flush(
      { detail: 'Session expired' },
      { status: 401, statusText: 'Unauthorized' },
    );
    expect(TestBed.inject(AuthService).isAuthenticated).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'session-expired' } });
    http.verify();
  });
});

describe('Profile - friend rankings section', () => {
  function setup(userId: string, authenticated = false) {
    TestBed.configureTestingModule({
      imports: [Profile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: userId }) } },
        },
      ],
    });
    if (authenticated) authenticate(TestBed.inject(AuthService), makeAccount('user-1'));

    const fixture = TestBed.createComponent(Profile);
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http };
  }

  it('requests friend rankings when viewing another user while authenticated', () => {
    const { http } = setup('friend-id', true);

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    const rankingsReq = http.expectOne(`${baseUrl}/personal-rankings/users/friend-id`);
    expect(rankingsReq.request.method).toBe('GET');
    expect(rankingsReq.request.headers.has('Authorization')).toBe(false);
    rankingsReq.flush([]);
    http.verify();
  });

  it('does not request rankings when anonymous', () => {
    const { http } = setup('friend-id');

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    http.expectNone(`${baseUrl}/personal-rankings/users/friend-id`);
    http.verify();
  });

  it('renders the ranked dining halls in order', async () => {
    const { fixture, http } = setup('friend-id', true);

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    http.expectOne(`${baseUrl}/personal-rankings/users/friend-id`).flush([
      { rank: 1, location_id: 'loc-1', location_name: 'Commons', rating: 9.5, uuid: 'r-1' },
      { rank: 2, location_id: 'loc-2', location_name: 'Rand', rating: 7, uuid: 'r-2' },
    ]);

    fixture.detectChanges();
    await fixture.whenStable();

    const rows = fixture.nativeElement.querySelectorAll('.ranking-row') as NodeListOf<HTMLElement>;
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('#1');
    expect(rows[0].textContent).toContain('Commons');
    expect(rows[0].textContent).toContain('9.5');
    expect(rows[1].textContent).toContain('#2');
    expect(rows[1].textContent).toContain('Rand');
    http.verify();
  });

  it('shows the empty state when a user has no rankings', async () => {
    const { fixture, http } = setup('friend-id', true);

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    http.expectOne(`${baseUrl}/personal-rankings/users/friend-id`).flush([]);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('No rankings yet');
    http.verify();
  });

  it('shows the error state when the rankings request fails', async () => {
    const { fixture, http } = setup('friend-id', true);

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    http
      .expectOne(`${baseUrl}/personal-rankings/users/friend-id`)
      .flush({ detail: 'error' }, { status: 500, statusText: 'Server Error' });

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Could not load rankings');
    http.verify();
  });

  it('sets rankingsLoading to false after a successful response', async () => {
    const { fixture, http } = setup('friend-id', true);

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    http.expectOne(`${baseUrl}/personal-rankings/users/friend-id`).flush([]);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.rankingsLoading).toBe(false);
    http.verify();
  });

  it('sets rankingsLoading to false after an error response', async () => {
    const { fixture, http } = setup('friend-id', true);

    http.expectOne(`${baseUrl}/accounts/public`).flush([makeAccount('friend-id')]);
    http.expectOne(`${baseUrl}/reviews/?user_id=friend-id`).flush([]);
    http
      .expectOne(`${baseUrl}/personal-rankings/users/friend-id`)
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.rankingsLoading).toBe(false);
    expect(fixture.componentInstance.rankingsError).toBe(true);
    http.verify();
  });
});
