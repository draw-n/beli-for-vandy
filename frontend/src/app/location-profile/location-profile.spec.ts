import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { LocationProfile } from './location-profile';
import type { ReviewResponse } from '../types/review';
import { MatDialog } from '@angular/material/dialog';
import { PhotoViewerDialog } from '../components/photo-viewer-dialog/photo-viewer-dialog';
import { AuthService } from '../auth.service';
import { authenticate } from '../testing/auth-test-helpers';

describe('Location review ownership menu', () => {
  it('allows reporting all reviews while editing only the signed-in user’s review', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ id: 'hall' }),
            },
          },
        },
      ],
    });
    authenticate(TestBed.inject(AuthService), { uuid: 'me' });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall',
      name: 'Commons',
      address: 'Campus',
    });

    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush(
      ['me', 'someone-else'].map((user, index) => ({
        uuid: user,
        user_id: user,
        location_id: 'hall',
        rating: index === 0 ? 8 : 10,
        note: user === 'me' ? 'Breakfast review' : 'Dinner review',
        meal_type: user === 'me' ? 'Breakfast' : 'Dinner',
        created_at: user === 'me' ? '2026-01-01' : '2026-01-02',
        updated_at: user === 'me' ? '2026-01-01' : '2026-01-02',
        photo_ids: user === 'me' ? ['photo-me', 'shared-photo'] : ['photo-friend', 'shared-photo'],
      }))
    );

    http.expectOne('http://localhost:8000/accounts/public').flush([
      { uuid: 'me', first_name: 'Current', last_name: 'User' },
      { uuid: 'someone-else', first_name: 'Ava', last_name: 'Martin' },
    ]);
    http.expectOne('http://localhost:8000/follows/').flush([]);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(
      fixture.nativeElement.querySelectorAll(
        '[aria-label="Options for your review"]'
      ).length
    ).toBe(2);

    const component = fixture.componentInstance;
    expect(component.filteredReviews.length).toBe(2);
    expect(component.filteredReviews.map(review => review.userId)).toEqual(['someone-else', 'me']);
    expect(fixture.nativeElement.textContent).toContain('Ava Martin');
    component.selectedMealFilter = 'Breakfast';
    expect(component.filteredReviews.map(review => review.mealType)).toEqual(['Breakfast']);
    component.selectedMealFilter = 'Lunch';
    expect(component.filteredReviews).toEqual([]);
    component.selectedMealFilter = 'All';
    expect(component.hall!.image).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.cover-image')).toBeNull();
    expect(component.hall!.reviewCount).toBe(2);
    expect(component.hall!.averageRating).toBe(9);
    expect(component.hall!.photos).toEqual([
      'http://localhost:8000/photos/photo-me',
      'http://localhost:8000/photos/shared-photo',
      'http://localhost:8000/photos/photo-friend',
    ]);
    const galleryImages = fixture.nativeElement.querySelectorAll('.photo-row img') as NodeListOf<HTMLImageElement>;
    expect(galleryImages).toHaveLength(3);
    expect(Array.from(galleryImages).every(image => image.getAttribute('loading') === 'lazy')).toBe(true);
    const openDialog = vi.spyOn(
      (component as unknown as { dialog: MatDialog }).dialog,
      'open'
    );
    const galleryThumbnail = fixture.nativeElement.querySelector('.photo-row .photo-thumbnail') as HTMLButtonElement;
    expect(galleryThumbnail.tagName).toBe('BUTTON');
    expect(galleryThumbnail.getAttribute('aria-label')).toBe('View larger photo of Commons');
    galleryThumbnail.click();
    expect(openDialog).toHaveBeenCalledWith(PhotoViewerDialog, expect.objectContaining({
      data: {
        imageUrl: 'http://localhost:8000/photos/photo-me',
        description: 'Commons',
      },
    }));
    expect(openDialog.mock.calls[0][1]?.disableClose).toBeUndefined();
    expect(component.hall!.friendRating).toBeNull();
    expect(component.ratingDistribution.map(({ count }) => count)).toEqual([
      0, 0, 0, 1, 1,
    ]);
    expect(component.ratingDistribution.map(({ percentage }) => percentage)).toEqual([
      0, 0, 0, 50, 50,
    ]);
    const ownReview = component.hall!.reviews.find(review => review.userId === 'me')!;
    const otherReview = component.hall!.reviews.find(review => review.userId === 'someone-else')!;
    expect(component.isOwnReview(ownReview)).toBe(true);
    expect(component.isOwnReview(otherReview)).toBe(false);
    component.deleteReview(otherReview);
    http.expectNone(request => request.method === 'DELETE');

    component.deleteReview(ownReview);
    component.deleteReview(ownReview);

    http
      .expectOne('http://localhost:8000/reviews/me')
      .flush({}, { status: 500, statusText: 'Error' });

    expect(component.hall!.reviews.length).toBe(2);
    expect(component.reviewError()).toContain('Please try again');
    expect(component.deletingId()).toBeNull();

    component.deleteReview(ownReview);

    const deletion = http.expectOne(
      'http://localhost:8000/reviews/me'
    );

    expect(deletion.request.method).toBe('DELETE');

    deletion.flush({
      message: 'Review deleted successfully',
    });

    expect(component.hall!.reviews.map(review => review.userId)).toEqual([
      'someone-else',
    ]);
    expect(component.hall!.reviewCount).toBe(1);
    expect(component.hall!.averageRating).toBe(10);
    expect(component.hall!.photos).toEqual([
      'http://localhost:8000/photos/photo-friend',
      'http://localhost:8000/photos/shared-photo',
    ]);
    expect(component.ratingDistribution.map(({ count }) => count)).toEqual([
      0, 0, 0, 0, 1,
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.photo-row img')).toHaveLength(2);

    TestBed.inject(AuthService).clearSession();
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelectorAll(
        '[aria-label="Options for your review"]'
      ).length
    ).toBe(0);

    http.verify();
  });

  it('lets a signed-in user follow a review author directly from the card', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: 'hall' }) },
          },
        },
      ],
    });
    authenticate(TestBed.inject(AuthService), { uuid: 'me' });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall',
      name: 'Commons',
      address: 'Campus',
    });
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([
      {
        uuid: 'review-me',
        user_id: 'me',
        location_id: 'hall',
        rating: 8,
        note: 'My review',
        meal_type: 'Lunch',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
      {
        uuid: 'review-author',
        user_id: 'author',
        location_id: 'hall',
        rating: 9,
        note: 'Great food',
        meal_type: 'Dinner',
        created_at: '2026-01-02',
        updated_at: '2026-01-02',
      },
    ]);
    http.expectOne('http://localhost:8000/accounts/public').flush([
      { uuid: 'author', first_name: 'Ava', last_name: 'Martin' },
    ]);
    http.expectOne('http://localhost:8000/follows/').flush([
      {
        uuid: 'follow-incoming',
        from_user_id: 'author',
        to_user_id: 'me',
        is_mutual: false,
        created_at: '2026-01-02T00:00:00Z',
      },
    ]);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('[aria-label="Follow Ava Martin"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Follow me"]')).toBeNull();

    (fixture.nativeElement.querySelector('[aria-label="Follow Ava Martin"]') as HTMLButtonElement).click();
    const followRequest = http.expectOne('http://localhost:8000/follows/');
    expect(followRequest.request.method).toBe('POST');
    expect(followRequest.request.body).toEqual(expect.objectContaining({
      from_user_id: 'me',
      to_user_id: 'author',
      is_mutual: true,
    }));
    followRequest.flush({
      uuid: 'follow-author',
      from_user_id: 'me',
      to_user_id: 'author',
      is_mutual: true,
      created_at: '2026-01-03T00:00:00Z',
    });
    http.expectNone('http://localhost:8000/follows/follow-incoming');

    fixture.detectChanges();
    const followingButton = fixture.nativeElement.querySelector(
      '[aria-label="Following Ava Martin"]'
    ) as HTMLButtonElement;
    expect(followingButton.textContent).toContain('Following');
    expect(followingButton.disabled).toBe(true);
    expect(fixture.componentInstance.hall!.friendRating).toBe(9);
    const incomingFollows = (fixture.componentInstance as unknown as {
      incomingFollows: Map<string, { is_mutual: boolean }>;
    }).incomingFollows;
    expect(incomingFollows.get('author')?.is_mutual).toBe(true);
    http.verify();
  });

  it('returns zeroed rating buckets when there are no reviews', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: 'hall' }) },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall',
      name: 'Commons',
      address: 'Campus',
    });
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([]);
    http.expectOne('http://localhost:8000/accounts/public').flush([]);

    fixture.detectChanges();
    await fixture.whenStable();

    const component = fixture.componentInstance;
    expect(component.hall!.averageRating).toBe(0);
    expect(component.hall!.reviewCount).toBe(0);
    expect(component.hall!.photos).toEqual([]);
    expect(component.ratingDistribution.every(({ count, percentage }) =>
      count === 0 && percentage === 0
    )).toBe(true);
    http.expectNone('http://localhost:8000/follows/');
    expect(fixture.nativeElement.textContent).toContain('No reviews yet');
    expect(fixture.nativeElement.textContent).toContain('—');
    expect(fixture.nativeElement.querySelectorAll('.rating-row').length).toBe(0);
    expect(fixture.nativeElement.querySelector('.photo-row')).toBeNull();

    const refreshReviews = component as unknown as {
      loadReviews: (locationId: string) => void;
    };
    refreshReviews.loadReviews('hall');
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush(
      [2, 6].map((rating, index) => ({
        uuid: `review-${index}`,
        user_id: `user-${index}`,
        location_id: 'hall',
        rating,
        note: 'Review',
        meal_type: 'Lunch',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      }))
    );
    expect(component.hall!.reviewCount).toBe(2);
    expect(component.hall!.averageRating).toBe(4);
    expect(component.ratingDistribution.map(({ count }) => count)).toEqual([
      1, 0, 1, 0, 0,
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('4.0');
    expect(fixture.nativeElement.querySelectorAll('.rating-row').length).toBe(5);
    expect(
      fixture.nativeElement.querySelector(
        '[aria-label="1 reviews rated 1–2 out of 10"]'
      )
    ).not.toBeNull();
    http.verify();
  });

  it('refreshes gallery photos after review creation and editing', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: 'hall' }) } },
        },
      ],
    });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall', name: 'Commons', address: 'Campus',
    });
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([]);
    http.expectOne('http://localhost:8000/accounts/public').flush([]);

    const created: ReviewResponse = {
      uuid: 'new-review', user_id: 'user', location_id: 'hall', rating: 9,
      note: 'Great', meal_type: 'Lunch', created_at: '2026-01-01', updated_at: '2026-01-01',
      photo_ids: ['created-photo'],
    };
    const edited: ReviewResponse = { ...created, photo_ids: ['edited-photo'] };
    const component = fixture.componentInstance;
    const refreshReviews = component as unknown as { loadReviews: (locationId: string) => void };
    refreshReviews.loadReviews('hall');
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([created]);
    expect(component.hall!.photos).toEqual(['http://localhost:8000/photos/created-photo']);

    refreshReviews.loadReviews('hall');
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([edited]);
    expect(component.hall!.photos).toEqual(['http://localhost:8000/photos/edited-photo']);
    http.verify();
  });

  it('averages reviews from followed users, including mutual and one-way follows', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: 'hall' }) },
          },
        },
      ],
    });
    authenticate(TestBed.inject(AuthService), { uuid: 'me' });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall',
      name: 'Commons',
      address: 'Campus',
    });
    const reviewsRequest = http.expectOne(
      'http://localhost:8000/reviews/?location_id=hall'
    );
    reviewsRequest.flush(
      [
        { user: 'me', rating: 1 },
        { user: 'mutual', rating: 9 },
        { user: 'one-way', rating: 10 },
        { user: 'stranger', rating: 2 },
      ].map(({ user, rating }) => ({
        uuid: `review-${user}`,
        user_id: user,
        location_id: 'hall',
        rating,
        note: 'Review',
        meal_type: 'Lunch',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      }))
    );
    http.expectOne('http://localhost:8000/accounts/public').flush([]);
    http.expectOne('http://localhost:8000/follows/').flush([
      {
        uuid: 'follow-mutual',
        from_user_id: 'me',
        to_user_id: 'mutual',
        is_mutual: true,
        created_at: '2026-01-01',
      },
      {
        uuid: 'follow-one-way',
        from_user_id: 'me',
        to_user_id: 'one-way',
        is_mutual: false,
        created_at: '2026-01-01',
      },
      {
        uuid: 'follow-incoming',
        from_user_id: 'stranger',
        to_user_id: 'me',
        is_mutual: false,
        created_at: '2026-01-01',
      },
    ]);

    const component = fixture.componentInstance;
    expect(component.hall!.friendRating).toBe(9.5);
    expect(component.hall!.photos).toEqual([]);

    const refreshReviews = component as unknown as {
      loadReviews: (locationId: string) => void;
    };
    refreshReviews.loadReviews('hall');
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([
      {
        uuid: 'review-mutual',
        user_id: 'mutual',
        location_id: 'hall',
        rating: 7,
        note: 'Updated review set',
        meal_type: 'Lunch',
        created_at: '2026-01-01',
        updated_at: '2026-01-02',
      },
      {
        uuid: 'review-one-way',
        user_id: 'one-way',
        location_id: 'hall',
        rating: 9,
        note: 'Review',
        meal_type: 'Lunch',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
    ]);
    expect(component.hall!.friendRating).toBe(8);
    http.verify();
  });

  it('keeps Friends rating unavailable when there is no authenticated account', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: 'hall' }) },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall',
      name: 'Commons',
      address: 'Campus',
    });
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([]);
    http.expectOne('http://localhost:8000/accounts/public').flush([]);
    http.expectNone('http://localhost:8000/follows/');
    expect(fixture.componentInstance.hall!.friendRating).toBeNull();
    http.verify();
  });

  it('keeps the location page usable when the follows request fails', async () => {
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: 'hall' }) },
          },
        },
      ],
    });
    authenticate(TestBed.inject(AuthService), { uuid: 'me' });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:8000/locations/hall').flush({
      uuid: 'hall',
      name: 'Commons',
      address: 'Campus',
    });
    http.expectOne('http://localhost:8000/reviews/?location_id=hall').flush([
      {
        uuid: 'review-friend',
        user_id: 'friend',
        location_id: 'hall',
        rating: 9,
        note: 'Review',
        meal_type: 'Lunch',
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
    ]);
    http.expectOne('http://localhost:8000/accounts/public').flush([]);
    http
      .expectOne('http://localhost:8000/follows/')
      .flush({}, { status: 500, statusText: 'Server Error' });

    fixture.detectChanges();
    expect(fixture.componentInstance.hall!.reviewCount).toBe(1);
    expect(fixture.componentInstance.hall!.friendRating).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Commons');
    http.verify();
  });

  it('shows the same mapped cover asset on the dining location detail page', async () => {
    const locationId = '650408b4-bf68-11f1-a035-00155de17b17';
    TestBed.configureTestingModule({
      imports: [LocationProfile],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: locationId }) },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(LocationProfile);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`http://localhost:8000/locations/${locationId}`).flush({
      uuid: locationId,
      name: 'The Commons Dining Center',
      address: 'Peabody Campus',
    });
    http.expectOne(`http://localhost:8000/reviews/?location_id=${locationId}`).flush([]);
    http.expectOne('http://localhost:8000/accounts/public').flush([]);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.hall!.image).toBe('/assets/commons.jpg');
    expect(fixture.nativeElement.querySelector('.cover-image')?.getAttribute('src'))
      .toBe('/assets/commons.jpg');
    http.verify();
  });
});
