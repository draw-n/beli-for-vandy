import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { Router } from '@angular/router';
import type { CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

const redirectToLogin = () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  return router.createUrlTree(auth.isAuthenticated ? ['/locations'] : ['/login'], {
    queryParams: auth.isAuthenticated ? { reason: 'forbidden' } : undefined,
  });
};

// The session lives in sessionStorage, which only exists in the browser,
// so the server render defers auth decisions to the client.
const onServer = () => !isPlatformBrowser(inject(PLATFORM_ID));

export const authGuard: CanActivateFn = (_route, state) => {
  if (onServer()) return true;
  const router = inject(Router);
  return inject(AuthService).isAuthenticated
    ? true
    : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

export const guestGuard: CanActivateFn = () => {
  if (onServer()) return true;
  const router = inject(Router);
  return inject(AuthService).isAuthenticated ? router.createUrlTree(['/locations']) : true;
};

export const moderatorGuard: CanActivateFn = () => {
  if (onServer()) return true;
  const auth = inject(AuthService);
  return auth.isModerator ? true : redirectToLogin();
};

export const adminGuard: CanActivateFn = () => {
  if (onServer()) return true;
  const auth = inject(AuthService);
  return auth.isAdmin ? true : redirectToLogin();
};
