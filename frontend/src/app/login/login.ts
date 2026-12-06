import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AccountApi } from '../api/account.api';
import { AuthService } from '../auth.service';
import { AuthSessionService } from '../auth-session.service';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

@Component({
  selector: 'app-login',
  standalone: true,
  templateUrl: './login.html',
  styleUrl: './login.css',
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule
  ]
})
export class LoginComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly accountApi = inject(AccountApi);
  private readonly changeDetector = inject(ChangeDetectorRef);
  readonly auth = inject(AuthService);
  private readonly authSession = inject(AuthSessionService);

  username = '';
  password = '';
  loginMessage = '';
  accountDeleted = this.route.snapshot.queryParamMap.get('reason') === 'account-deleted';
  accountCreated = this.route.snapshot.queryParamMap.get('reason') === 'account-created';
  sessionExpired = this.route.snapshot.queryParamMap.get('reason') === 'session-expired';
  loggingIn = false;

  onSubmit(): void {
    if (!this.username.trim() || !this.password) {
      return;
    }

    this.loggingIn = true;
    this.loginMessage = '';

    this.accountApi.login({
      username: this.username,
      password: this.password,
    }).subscribe({
      next: () => {
        this.authSession.loginSucceeded().subscribe({
          next: () => {
            this.changeDetector.markForCheck();
            const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
            if (returnUrl?.startsWith('/') && !returnUrl.startsWith('//')) {
              void this.router.navigateByUrl(returnUrl);
            } else {
              void this.router.navigate(['/locations']);
            }
          },
          error: () => {
            this.loginMessage = 'Signed in, but could not restore your session. Please retry.';
            this.loggingIn = false;
            this.changeDetector.markForCheck();
          },
        });
      },
      error: (error: HttpErrorResponse) => {
        this.loginMessage = error.error?.detail ?? 'Could not log in.';
        this.loggingIn = false;
        this.changeDetector.markForCheck();
      },
    });
  }
}
