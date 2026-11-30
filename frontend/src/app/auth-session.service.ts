import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, OnDestroy, PLATFORM_ID } from '@angular/core';
import { Router } from '@angular/router';
import { isPlatformBrowser } from '@angular/common';
import { catchError, firstValueFrom, map, Observable, of, tap, throwError } from 'rxjs';
import { AccountApi } from './api/account.api';
import { AuthService } from './auth.service';
import type { Account } from './types/auth';

@Injectable({ providedIn: 'root' })
export class AuthSessionService implements OnDestroy {
  private readonly accountApi = inject(AccountApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private channel?: BroadcastChannel;

  async initialize(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) return;
    this.listenForSessionChanges();
    await firstValueFrom(this.refresh().pipe(
      map(() => undefined),
      catchError(() => of(undefined)),
    ));
  }

  ngOnDestroy(): void {
    this.channel?.close();
  }

  refresh(): Observable<Account> {
    return this.accountApi.me().pipe(
      map((response) => this.auth.setSession(response)),
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          this.auth.clearSession();
        } else {
          this.auth.markSessionCheckFailed();
        }
        return throwError(() => error);
      }),
    );
  }

  loginSucceeded(): Observable<Account> {
    this.auth.clearSession();
    return this.refresh().pipe(tap(() => this.announceSessionChange()));
  }

  logout(): Observable<void> {
    return this.accountApi.logout().pipe(
      tap(() => {
        this.auth.clearSession();
        this.announceSessionChange();
      }),
    );
  }

  accountDeleted(): void {
    this.auth.clearSession();
    this.announceSessionChange();
  }

  private listenForSessionChanges(): void {
    if (this.channel || typeof BroadcastChannel === 'undefined') return;
    this.channel = new BroadcastChannel('beli-auth-session');
    this.channel.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.data !== 'session-changed') return;
      const previousAccountId = this.auth.account()?.uuid;
      this.refresh().subscribe({
        next: (account) => {
          if (previousAccountId !== account.uuid
            || this.router.url.startsWith('/login')
            || this.router.url.startsWith('/register')) {
            void this.router.navigate(['/locations']);
          }
        },
        error: (error: unknown) => {
          if (error instanceof HttpErrorResponse && error.status === 401) {
            this.auth.markSessionExpired();
            void this.router.navigate(['/login']);
          }
        },
      });
    });
  }

  private announceSessionChange(): void {
    this.channel?.postMessage('session-changed');
  }
}
