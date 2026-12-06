import { Injectable, signal } from '@angular/core';
import type { Account, AuthenticatedAccountResponse } from './types/auth';

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly account = signal<Account | null>(null);
  readonly sessionCheckFailed = signal(false);
  readonly sessionExpired = signal(false);
  private csrfToken: string | null = null;

  get csrfTokenForRequest(): string | null {
    return this.csrfToken;
  }

  get isAuthenticated(): boolean {
    return this.account() !== null;
  }

  get isModerator(): boolean {
    const role = this.account()?.role;
    return role === 'moderator' || role === 'admin';
  }

  get isAdmin(): boolean {
    return this.account()?.role === 'admin';
  }

  setSession(response: AuthenticatedAccountResponse): Account {
    const { csrf_token, ...account } = response;
    if (typeof csrf_token !== 'string' || csrf_token.length === 0) {
      throw new Error('Session restore response did not include a CSRF token.');
    }
    this.account.set(account);
    this.csrfToken = csrf_token;
    this.sessionCheckFailed.set(false);
    this.sessionExpired.set(false);
    return account;
  }

  clearSession(): void {
    this.account.set(null);
    this.csrfToken = null;
    this.sessionCheckFailed.set(false);
    this.sessionExpired.set(false);
  }

  markSessionCheckFailed(): void {
    this.clearSession();
    this.sessionCheckFailed.set(true);
  }

  markSessionExpired(): void {
    this.clearSession();
    this.sessionExpired.set(true);
  }
}
