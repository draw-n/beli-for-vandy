import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { apiBaseUrl } from './api-base-url';
import { ReviewApi, type ReviewCreateRequest } from './review.api';
import { authInterceptor } from '../auth.interceptor';
import { AuthService } from '../auth.service';
import { authenticate } from '../testing/auth-test-helpers';

const reviewRequest: ReviewCreateRequest = {
  user_id: 'user-1', location_id: 'location-1', rating: 9, note: 'Great meal',
  meal_type: 'Lunch', created_at: '2026-10-18T12:00:00Z',
  updated_at: '2026-10-18T12:00:00Z', photo_ids: [], favorite_dishes: [],
};

describe('ReviewApi HTTP contract', () => {
  let api: ReviewApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    api = TestBed.inject(ReviewApi);
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    http.verify();
  });

  it('creates a text-only review without attaching an authorization header', () => {
    const response = { ...reviewRequest, uuid: 'review-1' };
    let received: unknown = undefined;
    api.create(reviewRequest).subscribe((result) => received = result);

    const request = http.expectOne(`${apiBaseUrl}/reviews/`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(reviewRequest);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(response);
    expect(received).toEqual(response);
  });

  it('creates a photo-bearing review without a bearer token', () => {
    const body = { ...reviewRequest, photo_ids: ['photo-1'] };
    api.create(body).subscribe();

    const request = http.expectOne(`${apiBaseUrl}/reviews/`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(body);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ ...body, uuid: 'review-1' });
  });

  it('updates encoded review IDs and omits auth when photo_ids is omitted', () => {
    api.update('review/1', {
      rating: 10, note: 'Updated', meal_type: 'Dinner', updated_at: '2026-10-18T13:00:00Z',
      favorite_dishes: ['soup'],
    }).subscribe();

    const request = http.expectOne(`${apiBaseUrl}/reviews/review%2F1`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      rating: 10, note: 'Updated', meal_type: 'Dinner', updated_at: '2026-10-18T13:00:00Z',
      favorite_dishes: ['soup'],
    });
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ uuid: 'review/1' });
  });

  it.each([[], null])('updates photo references without bearer auth when photo_ids is %s', (photoIds) => {
    const body = {
      rating: 9, note: '', meal_type: 'Lunch', updated_at: '2026-10-18T13:00:00Z',
      favorite_dishes: [],
      photo_ids: photoIds,
    };
    api.update('review-1', body).subscribe();

    const request = http.expectOne(`${apiBaseUrl}/reviews/review-1`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(body);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ uuid: 'review-1' });
  });

  it('deletes a review without attaching a bearer token', () => {
    api.delete('review/1').subscribe();

    const request = http.expectOne(`${apiBaseUrl}/reviews/review%2F1`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ message: 'Review deleted successfully' });
  });

  it('sends session-authenticated like and unlike requests for encoded review IDs', () => {
    authenticate(TestBed.inject(AuthService));
    api.setLike('review/1', true).subscribe();
    const like = http.expectOne(`${apiBaseUrl}/reviews/review%2F1/likes`);
    expect(like.request.method).toBe('PUT');
    expect(like.request.withCredentials).toBe(true);
    expect(like.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(like.request.headers.has('Authorization')).toBe(false);
    like.flush({ uuid: 'review/1' });

    api.setLike('review/1', false).subscribe();
    const unlike = http.expectOne(`${apiBaseUrl}/reviews/review%2F1/likes`);
    expect(unlike.request.method).toBe('DELETE');
    expect(unlike.request.withCredentials).toBe(true);
    expect(unlike.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(unlike.request.headers.has('Authorization')).toBe(false);
    unlike.flush({ uuid: 'review/1' });
  });

  it('posts session-authenticated comments', () => {
    authenticate(TestBed.inject(AuthService));
    api.addComment('review-1', 'Nice meal').subscribe();

    const request = http.expectOne(`${apiBaseUrl}/reviews/review-1/comments`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ text: 'Nice meal' });
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-CSRF-Token')).toBe('test-csrf-token');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ uuid: 'review-1' });
  });

  it('uploads multipart photo data without a bearer token', () => {
    const file = new File(['food image'], 'food.png', { type: 'image/png' });
    api.uploadPhoto(file).subscribe();

    const request = http.expectOne(`${apiBaseUrl}/photos/`);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.headers.has('Content-Type')).toBe(false);
    expect(request.request.body instanceof FormData).toBe(true);
    expect(request.request.body.get('file')).toBe(file);
    request.flush({ uuid: 'photo-1' });
  });

  it.each([401, 403, 413, 422, 500])('preserves HTTP %i errors for callers', (status) => {
    let receivedStatus: number | undefined;
    api.create(reviewRequest).subscribe({
      error: (error: { status: number }) => receivedStatus = error.status,
    });
    http.expectOne(`${apiBaseUrl}/reviews/`).flush(
      { detail: 'request failed' }, { status, statusText: 'Request failed' },
    );
    expect(receivedStatus).toBe(status);
  });
});
