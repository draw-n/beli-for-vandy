import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AccountApi } from '../api/account.api';
import { ModerationApi } from '../api/moderation.api';
import { AuthService } from '../auth.service';
import { ModerationDashboard } from './moderation';

function createDashboard(total = 1) {
  const api = {
    getReviews: vi.fn((page = 1, pageSize = 5) => of({
      items: Array.from({ length: Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize)) }, (_, index) => ({
        uuid: `review-${(page - 1) * pageSize + index + 1}`,
        user_id: 'user-1',
        location_id: 'location-1',
        rating: 5,
        note: '',
        meal_type: '',
        created_at: '2025-01-01T00:00:00Z',
        updated_at: '2025-01-01T00:00:00Z',
        photo_ids: [],
        favorite_dishes: [],
        visibility: 'public',
        moderation_status: 'needs_review',
        moderated_at: null,
        moderated_by: null,
        reviewer_name: 'Reviewer',
        username: 'reviewer',
        location_name: 'Location',
      })),
      page,
      total,
    })),
    getAuditLog: vi.fn((page = 1, pageSize = 10) => of({
      page,
      page_size: pageSize,
      total: 0,
      items: [],
    })),
    getLocations: vi.fn(() => of([])),
    markReviewReviewed: vi.fn(() => of({})),
    moderateReview: vi.fn(() => of({})),
  };
  TestBed.configureTestingModule({
    imports: [ModerationDashboard],
    providers: [
      provideHttpClient(),
      provideRouter([]),
      { provide: ModerationApi, useValue: api },
      { provide: AuthService, useValue: { isAdmin: false } },
      { provide: AccountApi, useValue: {} },
    ],
  });
  const fixture = TestBed.createComponent(ModerationDashboard);
  const dialog = TestBed.inject(MatDialog);
  const openDialog = vi.spyOn(dialog, 'open');
  return { dashboard: fixture.componentInstance, api, openDialog, fixture };
}

describe('ModerationDashboard refresh', () => {
  it('loads dashboard data initially and retains only the review refresh button', () => {
    const { api, fixture } = createDashboard();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(api.getReviews).toHaveBeenCalledTimes(1);
    expect(api.getAuditLog).toHaveBeenCalledTimes(1);
    expect(element.querySelector('.page-heading button')).toBeNull();
    const refresh = Array.from(element.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.trim() === 'Refresh reviews');
    expect(refresh).toBeDefined();
    refresh!.click();
    expect(api.getReviews).toHaveBeenCalledTimes(2);
    expect(api.getAuditLog).toHaveBeenCalledTimes(1);
  });
});

describe('ModerationDashboard review pagination', () => {
  it('enables the next page only when there are more than five reviews', () => {
    const { api, fixture } = createDashboard(6);
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const pagination = element.querySelector<HTMLElement>('nav[aria-label="Review pages"]')!;
    const buttons = pagination.querySelectorAll('button');
    expect(api.getReviews).toHaveBeenCalledWith(1, 5, undefined, undefined, undefined);
    expect(element.querySelectorAll('.review-entry')).toHaveLength(5);
    expect(pagination.textContent).toContain('Page 1 of 2');
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);

    buttons[1].click();
    fixture.detectChanges();

    expect(api.getReviews).toHaveBeenLastCalledWith(2, 5, undefined, undefined, undefined);
    expect(element.querySelectorAll('.review-entry')).toHaveLength(1);
    expect(pagination.textContent).toContain('Page 2 of 2');
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(true);
  });

  it('keeps the next page disabled for exactly five reviews', () => {
    const { fixture } = createDashboard(5);
    fixture.detectChanges();

    const pagination = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('nav[aria-label="Review pages"]')!;
    expect(pagination.textContent).toContain('Page 1 of 1');
    expect(pagination.querySelectorAll('button')[1].disabled).toBe(true);
  });
});

describe('ModerationDashboard review actions', () => {
  it('shows the review feed and its actions without a management table or view switch', () => {
    const { api, fixture } = createDashboard();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('.review-entry')).toHaveLength(1);
    expect(element.querySelector('.review-table')).toBeNull();
    expect(element.querySelector('[aria-label="Review view"]')).toBeNull();
    const hide = Array.from(element.querySelectorAll<HTMLButtonElement>('.review-actions button'))
      .find((button) => button.textContent?.includes('Hide review'));
    expect(hide).toBeDefined();
    hide!.click();
    expect(api.moderateReview).toHaveBeenCalledWith('review-1', 'hide');
  });

  it('marks a review as reviewed without opening the reason dialog', () => {
    const { dashboard, api, openDialog } = createDashboard();

    dashboard.moderateReview(dashboard.reviews()[0]!, 'mark-reviewed');

    expect(api.markReviewReviewed).toHaveBeenCalledWith('review-1');
    expect(openDialog).not.toHaveBeenCalled();
  });

  it('hides a review without opening the reason dialog', () => {
    const { dashboard, api, openDialog } = createDashboard();

    dashboard.moderateReview(dashboard.reviews()[0]!, 'hide');

    expect(api.moderateReview).toHaveBeenCalledWith('review-1', 'hide');
    expect(openDialog).not.toHaveBeenCalled();
  });
});
