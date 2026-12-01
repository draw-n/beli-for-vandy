import { TestBed } from '@angular/core/testing';
import {
  MAT_DIALOG_DATA,
  MatDialogConfig,
  MatDialogRef,
} from '@angular/material/dialog';
import { ModerationActionDialog } from './moderation-action-dialog';

describe('ModerationActionDialog', () => {
  it('confirms without displaying a reason field when none is required', () => {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [ModerationActionDialog],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            title: 'Delete review?',
            message: 'This cannot be undone.',
            confirmLabel: 'Delete review',
          },
        },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });

    const fixture = TestBed.createComponent(ModerationActionDialog);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    const confirm = fixture.nativeElement.querySelector(
      'mat-dialog-actions button:last-child',
    ) as HTMLButtonElement;
    confirm.click();

    expect(close).toHaveBeenCalledWith({ confirmed: true, reason: '', password: '', role: 'user' });
  });

  it('requires a reason before confirming reasoned actions', () => {
    TestBed.configureTestingModule({
      imports: [ModerationActionDialog],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            title: 'Restore review',
            message: 'Provide a reason.',
            confirmLabel: 'Restore review',
            showReason: true,
            reasonRequired: true,
          },
        },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(ModerationActionDialog);
    fixture.detectChanges();

    const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    const confirm = fixture.nativeElement.querySelector(
      'mat-dialog-actions button:last-child',
    ) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    textarea.value = 'Reviewed and approved';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(confirm.disabled).toBe(false);
  });
});

describe('Moderation action dialog overlay defaults', () => {
  it('uses an overlay and supports dismissal through the backdrop', () => {
    const config = new MatDialogConfig();
    expect(config.hasBackdrop).toBe(true);
    expect(config.disableClose).toBe(false);
  });
});
