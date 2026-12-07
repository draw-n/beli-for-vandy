import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import type { AuthenticatedAccountResponse } from '../../types/auth';
import { AuthService } from '../../auth.service';
import type { AccountRole } from '../../types/auth';
import { apiBaseUrl } from '../../api/api-base-url';
import { Navigation } from './navigation';

describe('Navigation', () => {
  let auth: AuthService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Navigation],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    auth.clearSession();
  });

  function signIn(role: AccountRole): void {
    const account: AuthenticatedAccountResponse = {
      uuid: 'user-1', username: 'sara', first_name: 'Sara', last_name: 'Test',
      email: 'sara@example.com', year_graduation: 2027, type: 'student',
      home_city: 'Nashville', created_at: '2026-01-01', role, status: 'active',
      csrf_token: 'test-csrf-token',
    };
    auth.setSession(account);
  }

  it.each(['user', 'moderator', 'admin'] as const)(
    'shows logout and only the appropriate moderation link for %s',
    (role) => {
      signIn(role);
      const fixture = TestBed.createComponent(Navigation);
      fixture.detectChanges();

      const logout = fixture.nativeElement.querySelector('button.logout');
      expect(logout?.textContent).toContain('Logout');
      expect(logout?.querySelector('mat-icon')?.textContent).toContain('logout');
      const manageAccount = fixture.nativeElement.querySelector('a[routerLink="/manage-account"]');
      expect(manageAccount?.textContent).toContain('Manage Account');
      expect(logout?.nextElementSibling).toBe(manageAccount);
      expect(fixture.nativeElement.querySelector('a[routerLink="/admin"]')).toBeNull();
      expect(Boolean(fixture.nativeElement.querySelector('a[routerLink="/moderation"]')))
        .toBe(role !== 'user');
    },
  );

  it('clears the session and navigates to login on logout', () => {
    signIn('admin');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Navigation);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('button.logout').click();
    const request = TestBed.inject(HttpTestingController).expectOne(`${apiBaseUrl}/accounts/logout`);
    expect(request.request.method).toBe('POST');
    request.flush(null);
    fixture.detectChanges();

    expect(auth.account()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login']);
    expect(fixture.nativeElement.querySelector('nav')).toBeNull();

    signIn('admin');
    fixture.detectChanges();
    const logout = fixture.nativeElement.querySelector('button.logout') as HTMLButtonElement;
    expect(logout.disabled).toBe(false);
    expect(logout.textContent).toContain('Logout');
  });

  it('shows pending only during an explicit logout request and resets it on failure', () => {
    signIn('user');
    const fixture = TestBed.createComponent(Navigation);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const logout = fixture.nativeElement.querySelector('button.logout') as HTMLButtonElement;

    expect(logout.textContent).toContain('Logout');
    http.expectNone(`${apiBaseUrl}/accounts/logout`);

    logout.click();
    fixture.detectChanges();
    expect(logout.disabled).toBe(true);
    expect(logout.textContent).toContain('Logging out');

    http.expectOne(`${apiBaseUrl}/accounts/logout`).flush(
      { detail: 'Could not log out' },
      { status: 500, statusText: 'Server Error' },
    );
    fixture.componentRef.changeDetectorRef.detectChanges();

    expect(fixture.componentInstance.loggingOut).toBe(false);
    expect(logout.disabled).toBe(false);
    expect(logout.textContent).toContain('Logout');
    expect(fixture.nativeElement.textContent).toContain('Could not log out.');
  });

  it('does not show navigation to guests', () => {
    const fixture = TestBed.createComponent(Navigation);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
  });

  it('does not show Manage Account to guests', () => {
    const fixture = TestBed.createComponent(Navigation);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('a[routerLink="/manage-account"]')).toBeNull();
  });
});
