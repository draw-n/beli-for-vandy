import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { AccountApi } from '../api/account.api';
import { AccountCreateRequest } from '../types/auth';

@Component({
  selector: 'app-account',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  templateUrl: './register.html',
  styleUrl: './register.css',
})
export class Register {
  private readonly accountApi = inject(AccountApi);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly router = inject(Router);

  createRequest: AccountCreateRequest = this.emptyCreateRequest();

  createMessage = '';

  creating = false;

  createAccount(): void {
    this.creating = true;
    this.createMessage = '';

    const request = {
      ...this.createRequest,
      year_graduation: this.createRequest.year_graduation || null,
    };

    this.accountApi.create(request).subscribe({
      next: (account) => {
        this.createMessage = `Account created for ${account.username}.`;
        this.createRequest = this.emptyCreateRequest();
        this.creating = false;
        this.changeDetector.markForCheck();
        void this.router.navigate(['/login'], { queryParams: { reason: 'account-created' } });
      },

      error: (error: HttpErrorResponse) => {
        this.createMessage = this.errorMessage(error, 'Could not create the account.');
        this.creating = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  private emptyCreateRequest(): AccountCreateRequest {
    return {
      username: '',
      first_name: '',
      last_name: '',
      email: '',
      password: '',
      year_graduation: null,
      type: 'student',
      home_city: '',
    };
  }

  private errorMessage(error: HttpErrorResponse, fallback: string): string {
    const detail = error.error?.detail;

    if (typeof detail === 'string') {
      return detail;
    }

    return fallback;
  }
}
