import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '../../auth.service';
import type { AccountRole } from '../../types/auth';
import { Navigation } from './navigation';

describe('Navigation', () => {
  let auth: AuthService;

  beforeEach(async () => {
    sessionStorage.removeItem('accessToken');
    sessionStorage.removeItem('currentAccount');
    await TestBed.configureTestingModule({
      imports: [Navigation],
      providers: [provideRouter([])],
    }).compileComponents();
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    auth.clearSession();
  });

  function signIn(role: AccountRole): void {
    auth.setSession({
      uuid: 'user-1', username: 'sara', first_name: 'Sara', last_name: 'Test',
      email: 'sara@example.com', year_graduation: 2027, type: 'student',
      home_city: 'Nashville', created_at: '2026-01-01', role, status: 'active',
      access_token: 'signed-token', token_type: 'bearer', expires_at: '2026-01-02',
    });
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
    document.cookie = 'mockAuth=user-1; path=/';
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Navigation);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('button.logout').click();
    fixture.detectChanges();

    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(sessionStorage.getItem('currentAccount')).toBeNull();
    expect(document.cookie).not.toContain('mockAuth=');
    expect(auth.account()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login']);
    expect(fixture.nativeElement.querySelector('nav')).toBeNull();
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
