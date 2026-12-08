import pytest

import database
from auth_helpers import session_cookie_headers

REVIEW_DATA = {
    "user_id": "user-123",
    "location_id": "location-456",
    "rating": 5,
    "note": "Excellent food and service.",
    "meal_type": "dinner",
    "created_at": "2026-09-23T18:30:00",
    "updated_at": "2026-09-23T18:30:00",
    "photo_ids": [],
    "favorite_dishes": ["mac and cheese", "roasted vegetables"],
}


@pytest.mark.asyncio
async def test_create_review(client):
    response = await client.post(
        "/reviews/",
        json={
            **REVIEW_DATA,
            "visibility": "hidden",
            "moderation_status": "reviewed",
            "moderated_at": "2026-10-01T00:00:00Z",
            "moderated_by": "forged-moderator",
        },
    )

    assert response.status_code == 200

    data = response.json()

    assert "uuid" in data
    assert data["uuid"] is not None

    assert data["user_id"] == REVIEW_DATA["user_id"]
    assert data["location_id"] == REVIEW_DATA["location_id"]
    assert data["rating"] == REVIEW_DATA["rating"]
    assert data["note"] == REVIEW_DATA["note"]
    assert data["meal_type"] == REVIEW_DATA["meal_type"]
    assert data["created_at"] == REVIEW_DATA["created_at"]
    assert data["updated_at"] == REVIEW_DATA["updated_at"]
    assert data["photo_ids"] == REVIEW_DATA["photo_ids"]
    assert data["favorite_dishes"] == ["Mac and cheese", "Roasted vegetables"]
    assert data["moderation_status"] == "needs_review"
    assert data["moderated_at"] is None
    assert data["moderated_by"] is None
    assert data["visibility"] == "public"


@pytest.mark.asyncio
async def test_create_review_defaults_favorite_dishes_for_legacy_requests(client):
    review_data = {key: value for key, value in REVIEW_DATA.items() if key != "favorite_dishes"}

    response = await client.post("/reviews/", json=review_data)

    assert response.status_code == 200
    assert response.json()["favorite_dishes"] == []


@pytest.mark.asyncio
async def test_review_capitalizes_only_the_first_character_of_each_favorite_dish(client):
    response = await client.post(
        "/reviews/",
        json={**REVIEW_DATA, "favorite_dishes": ["mAC and cheese", " pIZZA"]},
    )

    assert response.status_code == 200
    assert response.json()["favorite_dishes"] == ["Mac and cheese", "Pizza"]


@pytest.mark.asyncio
async def test_review_update_capitalizes_only_the_first_character_of_each_favorite_dish(client):
    created = await client.post("/reviews/", json=REVIEW_DATA)
    response = await client.put(
        f"/reviews/{created.json()['uuid']}",
        json={"favorite_dishes": ["mAC and cheese", " pIZZA"]},
    )

    assert response.status_code == 200
    assert response.json()["favorite_dishes"] == ["Mac and cheese", "Pizza"]


@pytest.mark.asyncio
async def test_get_reviews(client):
    await client.post(
        "/reviews/",
        json=REVIEW_DATA
    )

    second_review = {
        **REVIEW_DATA,
        "user_id": "user-456",
        "rating": 4,
        "note": "Pretty good.",
    }

    await client.post(
        "/reviews/",
        json=second_review
    )

    response = await client.get("/reviews/")

    assert response.status_code == 200

    data = response.json()

    assert len(data) == 2

    assert data[0]["user_id"] == "user-123"
    assert data[0]["rating"] == 5

    assert data[1]["user_id"] == "user-123"
    assert data[1]["rating"] == 4


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["needs_review", "reviewed"])
async def test_review_endpoints_accept_newer_moderation_statuses(client, status):
    await database.follows_collection.insert_one({
        "from_user_id": "user-123",
        "to_user_id": "user-456",
        "is_mutual": True,
    })
    await database.reviews_collection.insert_many([
        {
            **REVIEW_DATA,
            "uuid": "friend-review",
            "user_id": "user-456",
            "visibility": "public",
            "moderation_status": status,
        },
        {
            **REVIEW_DATA,
            "uuid": "own-review",
            "visibility": "public",
            "moderation_status": status,
        },
        {
            **REVIEW_DATA,
            "uuid": "hidden-review",
            "visibility": "hidden",
            "moderation_status": status,
        },
    ])

    listed = await client.get("/reviews/?location_id=location-456")
    assert listed.status_code == 200
    assert {review["uuid"] for review in listed.json()} == {"friend-review", "own-review"}
    assert all(review["moderation_status"] == status for review in listed.json())

    single = await client.get("/reviews/own-review")
    assert single.status_code == 200
    assert single.json()["moderation_status"] == status
    assert (await client.get("/reviews/hidden-review")).status_code == 404

    feed = await client.get("/reviews/friend-feed")
    assert feed.status_code == 200
    assert [review["uuid"] for review in feed.json()["reviews"]] == ["friend-review"]
    assert feed.json()["reviews"][0]["moderation_status"] == status

    updated = await client.put("/reviews/own-review", json={"note": "Updated"})
    assert updated.status_code == 200
    assert updated.json()["moderation_status"] == "needs_review"


@pytest.mark.asyncio
async def test_friend_feed_returns_mutual_friend_reviews_in_pages_of_ten(client):
    await client.post(
        "/follows/",
        json={
            "from_user_id": "user-456",
            "to_user_id": "user-123",
            "is_mutual": False,
            "created_at": "2026-09-22T18:30:00",
        },
        headers=session_cookie_headers("user-456"),
    )
    await client.post(
        "/follows/",
        json={
            "from_user_id": "user-123",
            "to_user_id": "user-456",
            "is_mutual": True,
            "created_at": "2026-09-23T18:30:00",
        },
    )

    for index in range(11):
        await database.reviews_collection.insert_one({
                "uuid": f"friend-review-{index}",
                **REVIEW_DATA,
                "user_id": "user-456",
                "created_at": f"2026-10-{index + 1:02d}T18:30:00",
                "updated_at": f"2026-10-{index + 1:02d}T18:30:00",
                "visibility": "public",
            })

    response = await client.get("/reviews/friend-feed?page=1")

    assert response.status_code == 200
    data = response.json()
    assert len(data["reviews"]) == 10
    assert data["has_more"] is True
    assert data["reviews"][0]["created_at"] > data["reviews"][1]["created_at"]
    assert all(review["user_id"] == "user-456" for review in data["reviews"])

    second_page = await client.get("/reviews/friend-feed?page=2")
    assert len(second_page.json()["reviews"]) == 1
    assert second_page.json()["has_more"] is False


@pytest.mark.asyncio
async def test_friend_feed_excludes_non_friends(client):
    await database.reviews_collection.insert_one({
        "uuid": "not-a-friend-review",
        **REVIEW_DATA,
        "user_id": "user-456",
        "visibility": "public",
    })

    response = await client.get("/reviews/friend-feed")

    assert response.status_code == 200
    assert response.json() == {"reviews": [], "has_more": False}


@pytest.mark.asyncio
async def test_friend_feed_uses_reciprocal_follows_not_stale_mutual_flag(client):
    await database.follows_collection.insert_many([
        {
            "uuid": "outgoing-follow",
            "from_user_id": "user-123",
            "to_user_id": "user-456",
            "is_mutual": False,
            "created_at": "2026-09-23T18:30:00",
        },
        {
            "uuid": "incoming-follow",
            "from_user_id": "user-456",
            "to_user_id": "user-123",
            "is_mutual": False,
            "created_at": "2026-09-23T18:30:00",
        },
    ])
    await database.reviews_collection.insert_one({
        "uuid": "reciprocal-review",
        **REVIEW_DATA,
        "user_id": "user-456",
        "visibility": "public",
    })

    response = await client.get("/reviews/friend-feed")

    assert response.status_code == 200
    assert [review["uuid"] for review in response.json()["reviews"]] == [
        "reciprocal-review"
    ]

@pytest.mark.asyncio
async def test_get_review(client):
    create_response = await client.post(
        "/reviews/",
        json=REVIEW_DATA
    )

    assert create_response.status_code == 200

    review_id = create_response.json()["uuid"]

    response = await client.get(
        f"/reviews/{review_id}"
    )

    assert response.status_code == 200

    data = response.json()

    assert data["uuid"] == review_id
    assert data["user_id"] == REVIEW_DATA["user_id"]
    assert data["location_id"] == REVIEW_DATA["location_id"]
    assert data["rating"] == REVIEW_DATA["rating"]
    assert data["note"] == REVIEW_DATA["note"]
    assert data["meal_type"] == REVIEW_DATA["meal_type"]

@pytest.mark.asyncio
async def test_get_review_not_found(client):
    response = await client.get(
        "/reviews/does-not-exist"
    )

    assert response.status_code == 404

    assert response.json() == {
        "detail": "Review not found"
    }


@pytest.mark.asyncio
async def test_review_likes_are_idempotent_and_private_to_each_user(client):
    created = await client.post("/reviews/", json=REVIEW_DATA)
    review_id = created.json()["uuid"]

    liked = await client.put(f"/reviews/{review_id}/likes")
    repeated = await client.put(f"/reviews/{review_id}/likes")

    assert liked.status_code == repeated.status_code == 200
    assert liked.json()["like_count"] == repeated.json()["like_count"] == 1
    assert repeated.json()["liked_by_me"] is True
    assert "liked_by" not in repeated.json()

    unliked = await client.delete(f"/reviews/{review_id}/likes")
    repeated_unlike = await client.delete(f"/reviews/{review_id}/likes")
    assert unliked.status_code == repeated_unlike.status_code == 200
    assert repeated_unlike.json()["like_count"] == 0
    assert repeated_unlike.json()["liked_by_me"] is False


@pytest.mark.asyncio
async def test_review_comments_are_validated_and_returned(client):
    created = await client.post("/reviews/", json=REVIEW_DATA)
    review_id = created.json()["uuid"]

    response = await client.post(
        f"/reviews/{review_id}/comments",
        json={"text": "  Nice meal!  "},
    )

    assert response.status_code == 200
    comment = response.json()["comments"][0]
    assert comment["user_id"] == "user-123"
    assert comment["username"] == "user-123"
    assert comment["text"] == "Nice meal!"
    assert comment["uuid"]
    assert comment["created_at"]
    assert (await client.get(f"/reviews/{review_id}")).json()["comments"] == [comment]

    assert (
        await client.post(
            f"/reviews/{review_id}/comments",
            json={"text": "   "},
        )
    ).status_code == 422
    assert (
        await client.post(
            f"/reviews/{review_id}/comments",
            json={"text": "x" * 1001},
        )
    ).status_code == 422


@pytest.mark.asyncio
async def test_review_reactions_require_authentication_and_visible_reviews(client):
    created = await client.post("/reviews/", json=REVIEW_DATA)
    review_id = created.json()["uuid"]

    unauthenticated = await client.put(f"/reviews/{review_id}/likes", headers={})
    assert unauthenticated.status_code == 401

    await database.reviews_collection.update_one(
        {"uuid": review_id},
        {"$set": {"visibility": "hidden"}},
    )
    assert (await client.put(f"/reviews/{review_id}/likes")).status_code == 404
    assert (
        await client.post(
            f"/reviews/{review_id}/comments",
            json={"text": "Hidden review comment"},
        )
    ).status_code == 404


@pytest.mark.asyncio
async def test_update_review(client):
    create_response = await client.post(
        "/reviews/",
        json=REVIEW_DATA
    )

    review_id = create_response.json()["uuid"]

    update_data = {
        "rating": 3,
        "note": "It was okay.",
        "meal_type": "lunch",
        "favorite_dishes": ["pizza", "salad"],
    }

    response = await client.put(
        f"/reviews/{review_id}",
        json=update_data
    )

    assert response.status_code == 200

    data = response.json()

    assert data["uuid"] == review_id

    # Updated fields
    assert data["rating"] == 3
    assert data["note"] == "It was okay."
    assert data["meal_type"] == "lunch"
    assert data["favorite_dishes"] == ["Pizza", "Salad"]

    # Unchanged fields
    assert data["user_id"] == REVIEW_DATA["user_id"]
    assert data["location_id"] == REVIEW_DATA["location_id"]
    assert data["created_at"] == REVIEW_DATA["created_at"]


@pytest.mark.asyncio
async def test_owner_edit_resets_moderation_and_advances_updated_at(client, mock_db):
    created = await client.post("/reviews/", json=REVIEW_DATA)
    review_id = created.json()["uuid"]
    await mock_db["reviews"].update_one(
        {"uuid": review_id},
        {
            "$set": {
                "moderation_status": "reviewed",
                "moderated_at": "2026-10-01T00:00:00Z",
                "moderated_by": "moderator-1",
            }
        },
    )

    updated = await client.put(
        f"/reviews/{review_id}",
        json={"note": "The updated review"},
    )

    assert updated.status_code == 200
    assert updated.json()["moderation_status"] == "needs_review"
    assert updated.json()["moderated_at"] is None
    assert updated.json()["moderated_by"] is None
    assert updated.json()["updated_at"] > REVIEW_DATA["updated_at"]

@pytest.mark.asyncio
async def test_update_review_not_found(client):
    response = await client.put(
        "/reviews/does-not-exist",
        json={
            "rating": 3
        }
    )

    assert response.status_code == 404

    assert response.json() == {
        "detail": "Review not found"
    }

@pytest.mark.asyncio
async def test_update_review_no_fields(client):
    create_response = await client.post(
        "/reviews/",
        json=REVIEW_DATA
    )

    review_id = create_response.json()["uuid"]

    response = await client.put(
        f"/reviews/{review_id}",
        json={}
    )

    assert response.status_code == 400

    assert response.json() == {
        "detail": "No fields provided for update"
    }

@pytest.mark.asyncio
async def test_delete_review(client):
    create_response = await client.post(
        "/reviews/",
        json=REVIEW_DATA
    )

    review_id = create_response.json()["uuid"]

    response = await client.delete(
        f"/reviews/{review_id}"
    )

    assert response.status_code == 200

    assert response.json() == {
        "message": "Review deleted successfully"
    }

    # Verify it is actually gone
    get_response = await client.get(
        f"/reviews/{review_id}"
    )

    assert get_response.status_code == 404

@pytest.mark.asyncio
async def test_delete_review_not_found(client):
    response = await client.delete(
        "/reviews/does-not-exist"
    )

    assert response.status_code == 404

    assert response.json() == {
        "detail": "Review not found"
    }

@pytest.mark.asyncio
async def test_create_review_missing_rating(client):
    invalid_review = {
        **REVIEW_DATA
    }

    del invalid_review["rating"]

    response = await client.post(
        "/reviews/",
        json=invalid_review
    )

    assert response.status_code == 422

@pytest.mark.asyncio
async def test_create_review_missing_user_id(client):
    invalid_review = {
        **REVIEW_DATA
    }

    del invalid_review["user_id"]

    response = await client.post(
        "/reviews/",
        json=invalid_review
    )

    assert response.status_code == 422

@pytest.mark.asyncio
async def test_create_review_invalid_rating(client):
    invalid_review = {
        **REVIEW_DATA,
        "rating": "five"
    }

    response = await client.post(
        "/reviews/",
        json=invalid_review
    )

    assert response.status_code == 422


@pytest.mark.parametrize("rating", [0, 1, 10, 11], ids=["below-ui-min", "ui-min", "ui-max", "above-ui-max"])
@pytest.mark.asyncio
async def test_backend_currently_accepts_integer_ratings_without_range_validation(client, rating):
    response = await client.post("/reviews/", json={**REVIEW_DATA, "rating": rating})

    # The backend model currently requires an integer but defines no 1-10 (or 1-5) bound.
    assert response.status_code == 200
    assert response.json()["rating"] == rating


@pytest.mark.asyncio
async def test_review_text_update_and_delete_are_currently_unauthenticated(client):
    created = await client.post("/reviews/", json=REVIEW_DATA)
    review_id = created.json()["uuid"]

    updated = await client.put(
        f"/reviews/{review_id}",
        json={"note": "Updated without bearer authentication"},
    )
    deleted = await client.delete(f"/reviews/{review_id}")

    assert updated.status_code == 200
    assert updated.json()["note"] == "Updated without bearer authentication"
    assert deleted.status_code == 200
    assert (await client.get(f"/reviews/{review_id}")).status_code == 404
