import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { apiBaseUrl } from './api-base-url';
import type { Account } from '../types/auth';
import type { ReviewResponse } from '../types/review';
import type { LocationResponse } from '../types/location';

export type ReportTargetType = 'review' | 'photo' | 'account';
export type ReportStatus = 'open' | 'skipped' | 'dismissed' | 'resolved' | 'escalated';

export interface Report {
  uuid: string;
  target_type: ReportTargetType;
  target_id: string;
  reporter_user_id: string;
  reason: string;
  status: ReportStatus;
  created_at: string;
  target?: Record<string, unknown> | null;
  history?: AuditRecord[];
}

export interface AuditRecord {
  uuid: string;
  action: string;
  actor_user_id: string;
  target_type: string;
  target_id: string;
  reason?: string | null;
  created_at: string;
  metadata: Record<string, unknown>;
  actor_name?: string | null;
  actor_username?: string | null;
  target_name?: string | null;
  target_username?: string | null;
  affected_user_id?: string | null;
}

export interface AuditPage {
  page: number;
  page_size: number;
  total: number;
  items: AuditRecord[];
}

export interface ModerationReviewResponse extends ReviewResponse {
  reviewer_name: string;
  username: string;
  location_name: string;
}

export interface ModerationReviewPage {
  page: number;
  page_size: number;
  total: number;
  items: ModerationReviewResponse[];
}

export interface AdminUserRecord extends Account {
  review_count: number;
}

export interface AdminUserPage {
  page: number;
  page_size: number;
  total: number;
  items: AdminUserRecord[];
}

export interface AccountBlock {
  uuid: string;
  email?: string | null;
  domain?: string | null;
  username?: string | null;
  reason: string;
  expires_at?: string | null;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class ModerationApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = apiBaseUrl;

  createReport(target_type: ReportTargetType, target_id: string, reason: string) {
    return this.http.post<Report>(`${this.baseUrl}/reports`, { target_type, target_id, reason });
  }

  getReviews(
    page = 1,
    pageSize = 25,
    visibility?: 'public' | 'hidden',
    locationId?: string,
    moderationStatus?: 'needs_review' | 'reviewed',
  ) {
    let params = new HttpParams().set('page', page).set('page_size', pageSize);
    if (visibility) params = params.set('visibility', visibility);
    if (locationId) params = params.set('location_id', locationId);
    if (moderationStatus) params = params.set('moderation_status', moderationStatus);
    return this.http.get<ModerationReviewPage>(`${this.baseUrl}/moderation/reviews`, { params });
  }

  getLocations() {
    return this.http.get<LocationResponse[]>(`${this.baseUrl}/locations/`);
  }

  moderateReview(reviewId: string, action: 'hide' | 'restore', reason = '') {
    return this.http.post<Record<string, unknown>>(
      `${this.baseUrl}/moderation/reviews/${encodeURIComponent(reviewId)}/${action}`,
      { reason },
    );
  }

  markReviewReviewed(reviewId: string, reason = '') {
    return this.http.post<Record<string, unknown>>(
      `${this.baseUrl}/moderation/reviews/${encodeURIComponent(reviewId)}/mark-reviewed`,
      { reason },
    );
  }

  deleteReview(reviewId: string, reason = '') {
    return this.http.delete<void>(`${this.baseUrl}/moderation/reviews/${encodeURIComponent(reviewId)}`, {
      body: { reason },
    });
  }

  removeReviewPhoto(reviewId: string, photoId: string, reason: string) {
    return this.http.delete<Record<string, unknown>>(
      `${this.baseUrl}/moderation/reviews/${encodeURIComponent(reviewId)}/photos/${encodeURIComponent(photoId)}`,
      { body: { reason } },
    );
  }

  suspendAccount(userId: string, reason: string, suspendedUntil?: string) {
    return this.http.post<Account>(`${this.baseUrl}/moderation/accounts/${encodeURIComponent(userId)}/suspend`, {
      reason,
      suspended_until: suspendedUntil || null,
    });
  }

  unsuspendAccount(userId: string, reason: string) {
    return this.http.post<Account>(`${this.baseUrl}/moderation/accounts/${encodeURIComponent(userId)}/unsuspend`, { reason });
  }

  getUsers(
    page = 1,
    pageSize = 25,
    search?: string,
    role?: 'user' | 'moderator' | 'admin',
    accountStatus?: 'active' | 'suspended' | 'deleted',
  ) {
    let params = new HttpParams().set('page', page).set('page_size', pageSize);
    if (search) params = params.set('search', search);
    if (role) params = params.set('role', role);
    if (accountStatus) params = params.set('account_status', accountStatus);
    return this.http.get<AdminUserPage>(`${this.baseUrl}/admin/users`, { params });
  }

  getUser(userId: string) {
    return this.http.get<AdminUserRecord>(`${this.baseUrl}/admin/users/${encodeURIComponent(userId)}`);
  }

  changeUserRole(userId: string, role: 'user' | 'moderator' | 'admin', password: string) {
    return this.http.patch<Account>(
      `${this.baseUrl}/admin/users/${encodeURIComponent(userId)}/role`,
      { role, password },
    );
  }

  blockUser(userId: string, reason: string) {
    return this.http.patch<Account>(
      `${this.baseUrl}/admin/users/${encodeURIComponent(userId)}/block`,
      { reason },
    );
  }

  unblockUser(userId: string, reason: string) {
    return this.http.patch<Account>(
      `${this.baseUrl}/admin/users/${encodeURIComponent(userId)}/unblock`,
      { reason },
    );
  }

  createBlock(block: Omit<AccountBlock, 'uuid' | 'created_at'>) {
    return this.http.post<AccountBlock>(`${this.baseUrl}/moderation/account-blocks`, block);
  }

  deleteBlock(blockId: string, reason: string) {
    return this.http.delete<void>(`${this.baseUrl}/moderation/account-blocks/${encodeURIComponent(blockId)}`, {
      body: { reason },
    });
  }

  getAuditLog(page = 1, pageSize = 10, targetType?: string, targetId?: string) {
    let params = new HttpParams().set('page', page).set('page_size', pageSize);
    if (targetType) params = params.set('target_type', targetType);
    if (targetId) params = params.set('target_id', targetId);
    return this.http.get<AuditPage>(`${this.baseUrl}/admin/audit-log`, { params });
  }
}
