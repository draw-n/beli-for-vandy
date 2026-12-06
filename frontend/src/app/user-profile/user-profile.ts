import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { AccountApi } from '../api/account.api';
import { AuthService } from '../auth.service';
import { AuthSessionService } from '../auth-session.service';
import { PersonalRankingApi } from '../api/personal-ranking.api';
import { ReviewItem } from '../components/review-item/review-item';
import { apiBaseUrl } from '../api/api-base-url';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import type { Account, PublicAccount } from '../types/auth';
import type { Review, ReviewResponse } from '../types/review';
import type { LocationResponse } from '../types/location';
import type { RankedEntry } from '../types/personal-ranking';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatButtonModule,
    MatCardModule,
    MatDividerModule,
    MatProgressSpinnerModule,
    MatFormFieldModule,
    MatInputModule,
    ReviewItem,
  ],
  templateUrl: './user-profile.html',
  styleUrl: './user-profile.css',
})
export class Profile {
  account: PublicAccount | null = null;
  reviews: Review[] = [];
  locationNames: Record<string, string> = {};
  friendRankings: RankedEntry[] = [];
  rankingsLoading = false;
  rankingsError = false;
  deletePassword = '';
  deleteMessage = '';
  deleting = false;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly authSession = inject(AuthSessionService);
  private readonly accountApi = inject(AccountApi);
  private readonly personalRankingApi = inject(PersonalRankingApi);
  private readonly http = inject(HttpClient);
  private readonly changeDetector = inject(ChangeDetectorRef);

  constructor() {
    const userId = this.route.snapshot.paramMap.get('id');

    if (userId) {
      this.loadUser(userId);
      this.loadReviews(userId);
      this.loadRankings(userId);
    } else {
      this.account = this.loadAccount();
    }

    if (this.account) {
      this.loadReviews(this.account.uuid);
      this.loadRankings(this.account.uuid);
    }
  }

  get isOwnProfile(): boolean {
    return this.auth.isAuthenticated && this.account?.uuid === this.auth.account()?.uuid;
  }

  deleteAccount(): void {
    const account = this.auth.account();
    if (!this.isOwnProfile || !account || !this.deletePassword || this.deleting) {
      return;
    }

    this.deleting = true;
    this.deleteMessage = '';
    this.accountApi.delete({ email: account.email, password: this.deletePassword }).subscribe({
      next: () => {
        this.deletePassword = '';
        this.deleting = false;
        this.authSession.accountDeleted();
        void this.router.navigate(['/login'], { queryParams: { reason: 'account-deleted' } });
        this.changeDetector.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.deleteMessage = typeof error.error?.detail === 'string'
          ? error.error.detail
          : 'Could not delete the account.';
        this.deleting = false;
        this.changeDetector.markForCheck();
      },
    });
  }

  private loadUser(userId: string): void {
    this.accountApi.getPublic().subscribe({
      next: (accounts) => {
        this.account =
          accounts.find((account) => account.uuid === userId) ?? null;

        this.changeDetector.markForCheck();
      },
      error: () => {
        this.account = null;
        this.changeDetector.markForCheck();
      },
    });
  }

  private loadReviews(userId: string): void {
    this.http
      .get<ReviewResponse[]>(
        `${apiBaseUrl}/reviews/?user_id=${encodeURIComponent(userId)}`
      )
      .subscribe({
        next: (reviews) => {
          this.reviews = reviews.map((review) => ({
            uuid: review.uuid,
            userId: review.user_id,
            locationId: review.location_id,
            rating: review.rating,
            reviewText: review.note ?? '',
            mealType: review.meal_type ?? '',
            createdAt: new Date(review.created_at),
            updatedAt: new Date(review.updated_at),
            photoIds: review.photo_ids ?? [],
            favoriteDishes: review.favorite_dishes ?? [],
            likeCount: review.like_count ?? 0,
            likedByMe: review.liked_by_me ?? false,
            comments: (review.comments ?? []).map((comment) => ({
              uuid: comment.uuid,
              userId: comment.user_id,
              username: comment.username,
              text: comment.text,
              createdAt: new Date(comment.created_at),
            })),
          }));

          this.loadLocationNames();
          this.changeDetector.markForCheck();
        },
        error: () => {
          this.reviews = [];
          this.changeDetector.markForCheck();
        },
      });
  }

  private loadAccount(): Account | null {
    return this.auth.account();
  }

  loadRankings(userId: string): void {
    if (!this.auth.isAuthenticated) {
      return;
    }
    this.rankingsLoading = true;
    this.rankingsError = false;
    this.personalRankingApi.getFriendRankings(userId).subscribe({
      next: (rankings) => {
        this.friendRankings = rankings;
        this.rankingsLoading = false;
        this.changeDetector.markForCheck();
      },
      error: () => {
        this.friendRankings = [];
        this.rankingsLoading = false;
        this.rankingsError = true;
        this.changeDetector.markForCheck();
      },
    });
  }

  private loadLocationNames(): void {
    const locationIds = [
      ...new Set(this.reviews.map((review) => review.locationId)),
    ];

    for (const locationId of locationIds) {
      this.http
        .get<LocationResponse>(
          `${apiBaseUrl}/locations/${encodeURIComponent(locationId)}`
        )
        .subscribe({
          next: (location) => {
            this.locationNames = {
              ...this.locationNames,
              [locationId]: location.name,
            };

            this.changeDetector.markForCheck();
          },
        });
    }
  }
}
