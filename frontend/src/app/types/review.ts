export interface Review {
  uuid: string;
  userId: string;
  locationId: string;
  rating: number;
  reviewText: string;
  mealType: string;
  createdAt: Date;
  updatedAt: Date;
  photoIds?: string[];
  favoriteDishes?: string[];
  visibility?: 'public' | 'hidden';
  moderationStatus?: 'needs_review' | 'reviewed';
  moderatedAt?: Date | null;
  moderatedBy?: string | null;
  likeCount?: number;
  likedByMe?: boolean;
  comments?: ReviewComment[];
}

export interface ReviewComment {
  uuid: string;
  userId: string;
  username: string;
  text: string;
  createdAt: Date;
}

export interface ReviewResponse {
  uuid: string;
  user_id: string;
  location_id: string;
  rating: number;
  note?: string | null;
  meal_type?: string | null;
  created_at: string;
  updated_at: string;
  photo_ids?: string[] | null;
  favorite_dishes?: string[] | null;
  visibility?: 'public' | 'hidden';
  moderation_status?: 'needs_review' | 'reviewed';
  moderated_at?: string | null;
  moderated_by?: string | null;
  like_count?: number;
  liked_by_me?: boolean;
  comments?: ReviewCommentResponse[];
}

export interface ReviewCommentResponse {
  uuid: string;
  user_id: string;
  username: string;
  text: string;
  created_at: string;
}
