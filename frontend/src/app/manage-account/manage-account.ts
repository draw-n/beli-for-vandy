import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

import { AccountApi } from '../api/account.api';
import { AuthService } from '../auth.service';
import { AccountDeleteRequest } from '../types/auth';

@Component({
  selector: 'app-account-deletion-confirmation',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title id="account-deletion-title">Delete your account?</h2>
    <mat-dialog-content>
      <p id="account-deletion-message">This permanently deletes your account and cannot be undone.</p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close(false)">Cancel</button>
      <button mat-flat-button color="warn" type="button" (click)="dialogRef.close(true)">Delete permanently</button>
    </mat-dialog-actions>
  `,
  styles: [`
    p { margin: 0; }
  `],
})
class AccountDeletionConfirmationDialog {
  constructor(readonly dialogRef: MatDialogRef<AccountDeletionConfirmationDialog, boolean>) {}
}

@Component({
  selector: 'app-manage-account',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  templateUrl: './manage-account.html',
  styleUrl: './manage-account.css',
})
export class ManageAccount {
  private readonly accountApi = inject(AccountApi);
  private readonly auth = inject(AuthService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  deleteRequest: AccountDeleteRequest = {
    email: this.auth.account()?.email ?? '',
    password: '',
  };

  deleteMessage = '';
  confirming = false;
  deleting = false;

  deleteAccount(): void {
    if (this.confirming || this.deleting) return;
    this.confirming = true;
    this.dialog.open(AccountDeletionConfirmationDialog, {
      ariaLabelledBy: 'account-deletion-title',
      ariaDescribedBy: 'account-deletion-message',
      maxWidth: 'calc(100vw - 32px)',
    }).afterClosed().subscribe((confirmed) => {
      this.confirming = false;
      if (confirmed) this.submitDeletion();
    });
  }

  private submitDeletion(): void {
    this.deleting = true;
    this.deleteMessage = '';

    this.accountApi.delete(this.deleteRequest).subscribe({
      next: () => {
        this.auth.clearSession();
        void this.router.navigate(['/login']);
      },
      error: (error: HttpErrorResponse) => {
        this.deleteMessage = this.errorMessage(error, 'Could not delete the account.');
        this.deleting = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  private errorMessage(error: HttpErrorResponse, fallback: string): string {
    const detail = error.error?.detail;
    return typeof detail === 'string' ? detail : fallback;
  }
}
