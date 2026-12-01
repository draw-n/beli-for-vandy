import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { concatMap, from, map, Observable } from 'rxjs';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTableModule } from '@angular/material/table';
import { AuthService } from '../auth.service';
import {
  ModerationApi,
  type AdminUserRecord,
  type AuditRecord,
} from '../api/moderation.api';
import type { LocationResponse } from '../types/location';
import type { Review } from '../types/review';
import { ReviewItem } from '../components/review-item/review-item';
import {
  ModerationActionDialog,
  type ModerationActionDialogData,
  type ModerationActionDialogResult,
} from './moderation-action-dialog';

interface ModerationReview extends Review {
  reviewerName: string;
  locationName: string;
}

type ReviewAction = 'hide' | 'restore' | 'mark-reviewed' | 'delete';

@Component({
  selector: 'app-moderation',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTabsModule,
    MatTableModule,
    MatDialogModule,
    ReviewItem,
  ],
  templateUrl: './moderation.html',
  styleUrl: './moderation.css',
})
export class ModerationDashboard {
  private readonly api = inject(ModerationApi);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  readonly reviews = signal<ModerationReview[]>([]);
  readonly locations = signal<LocationResponse[]>([]);
  readonly audit = signal<AuditRecord[]>([]);
  readonly accounts = signal<AdminUserRecord[]>([]);
  readonly errorMessage = signal('');
  readonly loading = signal(false);
  readonly selectingReviewId = signal<string | null>(null);
  readonly selectedPhotoIds = signal<string[]>([]);
  readonly removingPhotos = signal(false);
  readonly page = signal(1);
  readonly total = signal(0);
  readonly pageSize = signal(5);
  readonly auditPage = signal(1);
  readonly auditTotal = signal(0);
  readonly auditPageSize = signal(10);
  readonly accountPage = signal(1);
  readonly accountTotal = signal(0);
  readonly accountPageSize = signal(25);
  accountSearch = '';
  accountRoleFilter: '' | 'user' | 'moderator' | 'admin' = '';
  accountStatusFilter: '' | 'active' | 'suspended' | 'deleted' = '';
  visibilityFilter: '' | 'public' | 'hidden' = '';
  locationFilter = '';
  moderationFilter: '' | 'needs_review' | 'reviewed' = '';
  blockEmail = '';
  blockDomain = '';
  blockUsername = '';
  blockReason = '';

  constructor() {
    this.refreshAll();
    this.loadLocations();
  }

  refreshAll(): void {
    this.loadReviews();
    this.loadAudit();
    if (this.auth.isAdmin) this.loadAccounts();
  }

  get isAdmin(): boolean { return this.auth.isAdmin; }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.total() / this.pageSize()));
  }

  loadReviews(page = this.page()): void {
    if (this.removingPhotos()) return;
    this.cancelPhotoSelection();
    this.loading.set(true);
    this.errorMessage.set('');
    this.api.getReviews(
      page,
      this.pageSize(),
      this.visibilityFilter || undefined,
      this.locationFilter || undefined,
      this.moderationFilter || undefined,
    ).subscribe({
      next: (response) => {
        this.reviews.set(response.items.map((item) => ({
          uuid: item.uuid,
          userId: item.user_id,
          locationId: item.location_id,
          rating: item.rating,
          reviewText: item.note ?? '',
          mealType: item.meal_type ?? '',
          createdAt: new Date(item.created_at),
          updatedAt: new Date(item.updated_at),
          photoIds: item.photo_ids ?? [],
          favoriteDishes: item.favorite_dishes ?? [],
          visibility: item.visibility ?? 'public',
          moderationStatus: item.moderation_status ?? 'needs_review',
          moderatedAt: item.moderated_at ? new Date(item.moderated_at) : null,
          moderatedBy: item.moderated_by ?? null,
          reviewerName: item.reviewer_name || item.username || item.user_id,
          locationName: item.location_name || item.location_id,
        })));
        this.page.set(response.page);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error) => this.handleError(error),
    });
  }

  applyFilters(): void {
    this.loadReviews(1);
  }

  changePageSize(pageSize: number): void {
    this.pageSize.set(pageSize);
    this.applyFilters();
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages || this.loading()) return;
    this.loadReviews(page);
  }

  get auditTotalPages(): number {
    return Math.max(1, Math.ceil(this.auditTotal() / this.auditPageSize()));
  }

  goToAuditPage(page: number): void {
    if (page < 1 || page > this.auditTotalPages) return;
    this.loadAudit(page);
  }

  moderateReview(review: ModerationReview, action: ReviewAction): void {
    if (action === 'mark-reviewed') {
      this.runAction(this.api.markReviewReviewed(review.uuid));
      return;
    }
    if (action === 'hide') {
      this.runAction(this.api.moderateReview(review.uuid, action));
      return;
    }

    const dialogData = action === 'delete'
      ? {
          title: 'Delete review?',
          message: 'Permanently delete this review? This cannot be undone.',
          confirmLabel: 'Delete review',
        }
      : {
          title: 'Restore review',
          message: 'Provide a reason for restoring this review.',
          confirmLabel: 'Restore review',
          showReason: true,
          reasonRequired: true,
        };
    this.openActionDialog(dialogData).subscribe((result) => {
      if (!result?.confirmed) return;
      const request = action === 'delete'
        ? this.api.deleteReview(review.uuid)
        : this.api.moderateReview(review.uuid, action, result.reason);
      this.runAction(request);
    });
  }

  startPhotoSelection(review: Review): void {
    this.selectingReviewId.set(review.uuid);
    this.selectedPhotoIds.set([]);
  }

  cancelPhotoSelection(): void {
    this.selectingReviewId.set(null);
    this.selectedPhotoIds.set([]);
  }

  togglePhotoSelection(photoId: string): void {
    this.selectedPhotoIds.update((selected) => selected.includes(photoId)
      ? selected.filter((id) => id !== photoId)
      : [...selected, photoId]);
  }

  finishPhotoSelection(review: Review): void {
    const photoIds = this.selectedPhotoIds();
    if (!photoIds.length) {
      this.cancelPhotoSelection();
      return;
    }
    this.openActionDialog({
      title: 'Remove selected images?',
      message: `Remove ${photoIds.length} selected ${photoIds.length === 1 ? 'image' : 'images'} from the review? The review will remain.`,
      confirmLabel: 'Remove images',
      showReason: true,
      reasonRequired: true,
    }).subscribe((result) => {
      if (!result?.confirmed) return;
      this.errorMessage.set('');
      this.removingPhotos.set(true);
      from(photoIds).pipe(
        concatMap((photoId) => this.api.removeReviewPhoto(review.uuid, photoId, result.reason).pipe(
          map(() => photoId),
        )),
      ).subscribe({
        next: (photoId) => {
          this.selectedPhotoIds.update((selected) => selected.filter((id) => id !== photoId));
          this.reviews.update((reviews) => reviews.map((item) => item.uuid === review.uuid
            ? { ...item, photoIds: item.photoIds?.filter((id) => id !== photoId) }
            : item));
        },
        error: (error) => {
          this.removingPhotos.set(false);
          this.loadAudit();
          this.handleError(error);
          this.errorMessage.update((message) =>
            `${message} Images already removed will remain removed; retry the selected images.`);
        },
        complete: () => {
          this.removingPhotos.set(false);
          this.loadReviews();
          this.loadAudit();
        },
      });
    });
  }

  get accountTotalPages(): number {
    return Math.max(1, Math.ceil(this.accountTotal() / this.accountPageSize()));
  }

  applyAccountFilters(): void {
    this.loadAccounts(1);
  }

  changeAccountPageSize(pageSize: number): void {
    this.accountPageSize.set(pageSize);
    this.applyAccountFilters();
  }

  goToAccountPage(page: number): void {
    if (page < 1 || page > this.accountTotalPages || this.loading()) return;
    this.loadAccounts(page);
  }

  changeUserRole(account: AdminUserRecord): void {
    this.openActionDialog({
      title: `Change role for ${account.username}`,
      message: `Select the new role. Your password is required for this change.`,
      confirmLabel: 'Change role',
      showPassword: true,
      passwordRequired: true,
      showRole: true,
      currentRole: account.role,
    }).subscribe((result) => {
      if (!result?.confirmed) return;
      const nextRole = result.role;
      this.api.changeUserRole(account.uuid, nextRole, result.password).subscribe({
        next: () => { this.loadAccounts(); this.loadAudit(); },
        error: (error) => this.handleError(error),
      });
    });
  }

  blockUser(account: AdminUserRecord): void {
    this.openActionDialog({
      title: 'Block account?',
      message: `Block ${account.email}? The existing account and this email address will be restricted.`,
      confirmLabel: 'Block account',
      showReason: true,
      reasonRequired: true,
    }).subscribe((result) => {
      if (!result?.confirmed) return;
      this.api.blockUser(account.uuid, result.reason).subscribe({
        next: () => { this.loadAccounts(); this.loadAudit(); },
        error: (error) => this.handleError(error),
      });
    });
  }

  unblockUser(account: AdminUserRecord): void {
    this.openActionDialog({
      title: 'Unblock account?',
      message: `Restore access for ${account.email}?`,
      confirmLabel: 'Unblock account',
      showReason: true,
      reasonRequired: true,
    }).subscribe((result) => {
      if (!result?.confirmed) return;
      this.api.unblockUser(account.uuid, result.reason).subscribe({
        next: () => { this.loadAccounts(); this.loadAudit(); },
        error: (error) => this.handleError(error),
      });
    });
  }

  suspend(accountId: string, suspended: boolean): void {
    const action = suspended ? 'suspend' : 'unsuspend';
    this.openActionDialog({
      title: suspended ? 'Suspend account' : 'Unsuspend account',
      message: `Provide a reason to ${action} this account.`,
      confirmLabel: suspended ? 'Suspend account' : 'Unsuspend account',
      showReason: true,
      reasonRequired: true,
    }).subscribe((result) => {
      if (!result?.confirmed) return;
      const request = suspended
        ? this.api.suspendAccount(accountId, result.reason)
        : this.api.unsuspendAccount(accountId, result.reason);
      request.subscribe({
        next: () => { this.loadAccounts(); this.loadAudit(); },
        error: (error) => this.handleError(error),
      });
    });
  }

  createBlock(): void {
    if ((!this.blockEmail.trim() && !this.blockDomain.trim() && !this.blockUsername.trim()) || !this.blockReason.trim()) {
      this.errorMessage.set('Provide a block value and a reason.');
      return;
    }
    this.api.createBlock({
      email: this.blockEmail.trim() || null,
      domain: this.blockDomain.trim() || null,
      username: this.blockUsername.trim() || null,
      reason: this.blockReason.trim(),
    }).subscribe({
      next: () => {
        this.blockEmail = '';
        this.blockDomain = '';
        this.blockUsername = '';
        this.blockReason = '';
        this.loadAudit();
      },
      error: (error) => this.handleError(error),
    });
  }

  private loadLocations(): void {
    this.api.getLocations().subscribe({
      next: (locations) => this.locations.set(locations),
      error: (error) => this.handleError(error),
    });
  }

  private runAction(request: Observable<unknown>): void {
    request.subscribe({
      next: () => {
        this.loadReviews();
        this.loadAudit();
      },
      error: (error) => this.handleError(error),
    });
  }

  private openActionDialog(
    data: ModerationActionDialogData,
  ) {
    return this.dialog.open<
      ModerationActionDialog,
      typeof data,
      ModerationActionDialogResult
    >(ModerationActionDialog, {
      data,
      width: 'min(92vw, 480px)',
      maxWidth: '92vw',
    }).afterClosed();
  }

  private loadAudit(page = this.auditPage()): void {
    this.api.getAuditLog(page, this.auditPageSize()).subscribe({
      next: (response) => {
        this.audit.set(response.items);
        this.auditPage.set(response.page);
        this.auditTotal.set(response.total);
      },
      error: (error) => this.handleError(error),
    });
  }

  private loadAccounts(page = this.accountPage()): void {
    this.loading.set(true);
    this.api.getUsers(
      page,
      this.accountPageSize(),
      this.accountSearch.trim() || undefined,
      this.accountRoleFilter || undefined,
      this.accountStatusFilter || undefined,
    ).subscribe({
      next: (response) => {
        this.accounts.set(response.items);
        this.accountPage.set(response.page);
        this.accountTotal.set(response.total);
        this.loading.set(false);
      },
      error: (error) => this.handleError(error),
    });
  }

  private handleError(error: unknown): void {
    this.loading.set(false);
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    const detail = error instanceof HttpErrorResponse ? error.error?.detail : undefined;
    this.errorMessage.set(status === 403
      ? 'You do not have permission for this action.'
      : status === 409
        ? detail ?? 'This action conflicts with the current account or moderation state.'
        : 'The moderation request could not be completed.');
  }
}
