import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { apiBaseUrl } from './api/api-base-url';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const document = inject(DOCUMENT);
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const apiOrigin = browser ? document.location.origin : '';
  const apiRequest = browser && isApiRequest(request.url, apiOrigin);
  const loginRequest = apiRequest && request.method === 'POST'
    && isApiPath(request.url, '/accounts/login', apiOrigin);
  const unsafeRequest = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  let authorizedRequest = apiRequest
    ? request.clone({ withCredentials: true })
    : request;
  if (loginRequest) {
    authorizedRequest = authorizedRequest.clone({ setHeaders: { 'X-Login-CSRF': 'login' } });
  } else if (apiRequest && unsafeRequest && auth.csrfTokenForRequest) {
    authorizedRequest = authorizedRequest.clone({
      setHeaders: { 'X-CSRF-Token': auth.csrfTokenForRequest },
    });
  }

  return next(authorizedRequest).pipe(
    catchError((error: unknown) => {
      const invalidDeletionCredentials = request.method === 'DELETE'
        && browser
        && isApiPath(request.url, '/accounts', apiOrigin)
        && error instanceof HttpErrorResponse
        && error.error?.detail === 'Invalid email or password';
      const sessionEndpoint = ['/accounts/login', '/accounts/me', '/accounts/logout']
        .some((path) => browser && isApiPath(request.url, path, apiOrigin));
      if (apiRequest && error instanceof HttpErrorResponse && error.status === 401
        && !invalidDeletionCredentials && !sessionEndpoint) {
        auth.markSessionExpired();
        if (!router.url.startsWith('/login') && !router.url.startsWith('/register')) {
          void router.navigate(['/login'], { queryParams: { reason: 'session-expired' } });
        }
      }
      return throwError(() => error);
    }),
  );
};

function isApiRequest(requestUrl: string, origin: string): boolean {
  try {
    const apiUrl = new URL(apiBaseUrl, origin);
    const request = new URL(requestUrl, origin);
    const basePath = apiUrl.pathname.replace(/\/$/, '');
    return request.origin === apiUrl.origin
      && (request.pathname === basePath || request.pathname.startsWith(`${basePath}/`));
  } catch {
    return false;
  }
}

function isApiPath(requestUrl: string, path: string, origin: string): boolean {
  try {
    const apiUrl = new URL(apiBaseUrl, origin);
    const request = new URL(requestUrl, origin);
    return request.origin === apiUrl.origin
      && request.pathname === `${apiUrl.pathname.replace(/\/$/, '')}${path}`;
  } catch {
    return false;
  }
}
