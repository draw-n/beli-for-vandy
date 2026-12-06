import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';

import { authInterceptor } from '../auth.interceptor';
import { AuthService } from '../auth.service';
import { ManageAccount } from './manage-account';

describe('ManageAccount', () => {
  let component: ManageAccount;
  let http: HttpTestingController;
  let auth: AuthService;
  let dialog: MatDialog;
  let router: Router;

  beforeEach(async () => {
    sessionStorage.removeItem('accessToken');
    sessionStorage.removeItem('currentAccount');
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
    auth.setSession({
      uuid: 'user-1', username: 'sara', first_name: 'Sara', last_name: 'Test',
      email: 'sara@example.com', year_graduation: 2027, type: 'student',
      home_city: 'Nashville', created_at: '2026-01-01', role: 'user', status: 'active',
      access_token: 'signed-token', token_type: 'bearer', expires_at: '2026-01-02',
    });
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
    http.expectNone('http://localhost:8000/accounts');
    expect(auth.token).toBe('signed-token');
    expect(auth.account()?.uuid).toBe('user-1');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('sends the current bearer token and clears the session only after deletion succeeds', () => {
    vi.mocked(dialog.open).mockReturnValue({ afterClosed: () => of(true) } as ReturnType<MatDialog['open']>);
    component.deleteRequest.password = 'secret';

    component.deleteAccount();

    const request = http.expectOne('http://localhost:8000/accounts');
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toEqual({ email: 'sara@example.com', password: 'secret' });
    expect(request.request.headers.get('Authorization')).toBe('Bearer signed-token');
    expect(auth.token).toBe('signed-token');

    request.flush(null);

    expect(auth.token).toBeNull();
    expect(auth.account()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('shows a credential error without clearing a valid session', () => {
    vi.mocked(dialog.open).mockReturnValue({ afterClosed: () => of(true) } as ReturnType<MatDialog['open']>);
    component.deleteRequest.password = 'wrong';

    component.deleteAccount();
    http.expectOne('http://localhost:8000/accounts').flush(
      { detail: 'Invalid email or password' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(component.deleteMessage).toBe('Invalid email or password');
    expect(auth.token).toBe('signed-token');
    expect(auth.account()?.uuid).toBe('user-1');
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
