import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { By } from '@angular/platform-browser';

import { Register } from './register';

describe('Register', () => {
  let component: Register;
  let fixture: ComponentFixture<Register>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Register);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('uses client-side routing to return to login', () => {
    fixture.detectChanges();
    const loginLink = fixture.debugElement.query(By.css('a[routerLink="/login"]'));

    expect(loginLink).toBeTruthy();
    expect(loginLink.nativeElement.textContent).toContain('Log in');
  });

  it('creates an account and clears the form', () => {
    component.createRequest = {
      username: 'commodore',
      first_name: 'Cornelius',
      last_name: 'Vanderbilt',
      email: 'person@example.com',
      password: 'password',
      year_graduation: 2027,
      type: 'student',
      home_city: 'Nashville',
    };

    component.createAccount();

    const request = http.expectOne('http://localhost:8000/accounts');
    expect(request.request.method).toBe('POST');
    request.flush({ ...component.createRequest, uuid: 'user-1', created_at: '2026-10-10' });
    expect(component.createMessage).toBe('Account created for commodore.');
    expect(component.creating).toBe(false);
    expect(component.createRequest.username).toBe('');
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(
      ['/login'],
      { queryParams: { reason: 'account-created' } },
    );
  });

  it('shows an API error when account creation fails', () => {
    component.createAccount();

    http.expectOne('http://localhost:8000/accounts').flush(
      { detail: 'Username already exists' },
      { status: 409, statusText: 'Conflict' },
    );
    expect(component.createMessage).toBe('Username already exists');
    expect(component.creating).toBe(false);
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
  });

  it('does not show account deletion on the signup page', () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.delete-section')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Delete account');
  });
});
