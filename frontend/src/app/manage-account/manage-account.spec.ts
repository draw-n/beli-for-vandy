import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';

import { apiBaseUrl } from '../api/api-base-url';
import { authInterceptor } from '../auth.interceptor';
import { AuthService } from '../auth.service';
import { authenticate } from '../testing/auth-test-helpers';
import { ManageAccount } from './manage-account';

describe('ManageAccount', () => {
  let component: ManageAccount;
  let http: HttpTestingController;
  let auth: AuthService;
  let dialog: MatDialog;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ManageAccount],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).overrideProvider(MatDialog, { useValue: { open: vi.fn() } }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    authenticate(auth, { email: 'sara@example.com', uuid: 'user-1' });
    dialog = TestBed.inject(MatDialog);
    vi.mocked(dialog.open).mockReturnValue({ afterClosed: () => of(false) } as ReturnType<MatDialog['open']>);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    component = TestBed.createComponent(ManageAccount).componentInstance;
  });

  afterEach(() => {
    http.verify();
    auth.clearSession();
  });

  it('does not send a request or clear the session when confirmation is cancelled', () => {
    component.deleteRequest.password = 'secret';

    component.deleteAccount();

    expect(dialog.open).toHaveBeenCalledOnce();
    expect(dialog.open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      ariaLabelledBy: 'account-deletion-title',
      ariaDescribedBy: 'account-deletion-message',
    }));
    http.expectNone(`${apiBaseUrl}/accounts`);
    expect(auth.isAuthenticated).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('sends the cookie session and CSRF token, then clears the session after deletion succeeds', () => {
    vi.mocked(dialog.open).mockReturnValue({ afterClosed: () => of(true) } as ReturnType<MatDialog['open']>);
    component.deleteRequest.password = 'secret';

    component.deleteAccount();

    const request = http.expectOne(`${apiBaseUrl}/accounts`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toEqual({ email: 'sara@example.com', password: 'secret' });
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(auth.isAuthenticated).toBe(true);

    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(auth.isAuthenticated).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('shows a credential error without clearing a valid session', () => {
    vi.mocked(dialog.open).mockReturnValue({ afterClosed: () => of(true) } as ReturnType<MatDialog['open']>);
    component.deleteRequest.password = 'wrong';

    component.deleteAccount();
    http.expectOne(`${apiBaseUrl}/accounts`).flush(
      { detail: 'Invalid email or password' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(component.deleteMessage).toBe('Invalid email or password');
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.sessionExpired()).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
