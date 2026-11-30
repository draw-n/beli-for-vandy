import { Component, Inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface ModerationActionDialogData {
  title: string;
  message: string;
  confirmLabel: string;
  showReason?: boolean;
  reasonRequired?: boolean;
}

export interface ModerationActionDialogResult {
  confirmed: boolean;
  reason: string;
}

@Component({
  selector: 'app-moderation-action-dialog',
  standalone: true,
  imports: [
    FormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      @if (data.showReason) {
        <mat-form-field appearance="outline">
          <mat-label>Reason</mat-label>
          <textarea
            matInput
            [(ngModel)]="reason"
            rows="3"
            maxlength="1000"
            [required]="!!data.reasonRequired"
          ></textarea>
        </mat-form-field>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="close(false)">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="data.reasonRequired && !reason.trim()"
        (click)="close(true)"
      >
        {{ data.confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    mat-dialog-content p {
      margin-top: 0;
    }

    mat-form-field {
      width: 100%;
      margin-top: .5rem;
    }
  `],
})
export class ModerationActionDialog {
  reason = '';

  constructor(
    readonly dialogRef: MatDialogRef<ModerationActionDialog>,
    @Inject(MAT_DIALOG_DATA) readonly data: ModerationActionDialogData,
  ) {}

  close(confirmed: boolean): void {
    const result: ModerationActionDialogResult = {
      confirmed,
      reason: this.reason.trim(),
    };
    this.dialogRef.close(result);
  }
}
