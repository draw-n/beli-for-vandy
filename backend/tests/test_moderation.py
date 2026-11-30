import pytest
from datetime import datetime, timezone
from uuid import uuid4

from controllers.moderation import ModerationController
from controllers.user import UserController
from main import app
from routes.moderation import get_moderation_controller
from routes.user import get_user_controller


@pytest.fixture
def moderation_controller(mock_db):
    controller = ModerationController(mock_db)
    user_controller = UserController(mock_db, mock_db["account_blocks"])
    app.dependency_overrides[get_moderation_controller] = lambda: controller
    app.dependency_overrides[get_user_controller] = lambda: user_controller
    yield controller
    app.dependency_overrides.pop(get_moderation_controller, None)
    app.dependency_overrides.pop(get_user_controller, None)


@pytest.mark.asyncio
async def test_unauthenticated_request_cannot_read_moderation_queue(
    client, moderation_controller
):
    response = await client.get("/moderation/queue", headers={})

    assert response.status_code == 401


@pytest.mark.asyncio
async def test_regular_user_cannot_read_moderation_queue(client, moderation_controller):
    response = await client.get("/moderation/queue")

    assert response.status_code == 403
    assert response.json()["detail"] == "Moderator access required"


@pytest.mark.asyncio
async def test_moderator_can_create_and_list_a_review_report(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "moderator"}}
    )
    await mock_db["reviews"].insert_one(
        {"uuid": "review-1", "user_id": "user-456", "rating": 8}
    )

    created = await client.post(
        "/reports",
        json={"target_type": "review", "target_id": "review-1", "reason": " spam "},
    )

    assert created.status_code == 201
    report = created.json()
    assert report["reason"] == "spam"
    assert report["reporter_user_id"] == "user-123"

    queued = await client.get("/moderation/queue?target_type=review&reason=spam")

    assert queued.status_code == 200
    assert queued.json()["items"][0]["target"] == {
        "uuid": "review-1",
        "user_id": "user-456",
        "rating": 8,
    }


@pytest.mark.asyncio
async def test_duplicate_open_report_is_rejected(client, mock_db, moderation_controller):
    await mock_db["reviews"].insert_one({"uuid": "review-2", "rating": 7})
    payload = {"target_type": "review", "target_id": "review-2", "reason": "spam"}

    first = await client.post("/reports", json=payload)
    duplicate = await client.post("/reports", json=payload)

    assert first.status_code == 201
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "You already have an open report for this target."


@pytest.mark.asyncio
async def test_report_resolution_is_audited_and_cannot_be_repeated(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "moderator"}}
    )
    await mock_db["reviews"].insert_one({"uuid": "review-3", "rating": 6})
    report = await client.post(
        "/reports",
        json={"target_type": "review", "target_id": "review-3", "reason": "spam"},
    )
    report_id = report.json()["uuid"]
    resolution = {"action": "resolved", "resolution": "Removed spam content"}

    resolved = await client.post(
        f"/moderation/reports/{report_id}/resolve", json=resolution
    )
    repeated = await client.post(
        f"/moderation/reports/{report_id}/resolve", json=resolution
    )

    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"
    assert resolved.json()["history"][0]["action"] == "resolved"
    assert repeated.status_code == 409


@pytest.mark.asyncio
async def test_moderator_hide_action_updates_review_and_audit(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "moderator"}}
    )
    await mock_db["reviews"].insert_one({"uuid": "review-4", "rating": 9})

    hidden = await client.post("/moderation/reviews/review-4/hide", json={"reason": ""})

    assert hidden.status_code == 200
    assert hidden.json()["visibility"] == "hidden"
    audit = await mock_db["moderation_audit"].find_one(
        {"target_id": "review-4"}, {"_id": 0}
    )
    assert audit["action"] == "hide_review"
    assert audit["actor_user_id"] == "user-123"
    assert audit["reason"] == ""
    assert hidden.json()["moderation_status"] == "reviewed"
    assert hidden.json()["moderated_by"] == "user-123"


@pytest.mark.asyncio
async def test_review_management_queue_is_updated_sorted_and_filterable(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "moderator"}}
    )
    await mock_db["locations"].insert_one(
        {"uuid": "hall-1", "name": "Rand"}
    )
    await mock_db["reviews"].insert_many([
        {
            "uuid": "old-review",
            "user_id": "user-123",
            "location_id": "hall-1",
            "updated_at": "2026-01-01T00:00:00Z",
            "visibility": "public",
            "moderation_status": "needs_review",
        },
        {
            "uuid": "new-review",
            "user_id": "user-123",
            "location_id": "hall-1",
            "updated_at": "2026-02-01T00:00:00Z",
            "visibility": "hidden",
            "moderation_status": "reviewed",
        },
    ])

    queue = await client.get("/moderation/reviews?page=1&page_size=1")
    filtered = await client.get(
        "/moderation/reviews?visibility=hidden&moderation_status=reviewed"
    )

    assert queue.status_code == 200
    assert queue.json()["total"] == 2
    assert queue.json()["items"][0]["uuid"] == "new-review"
    assert queue.json()["items"][0]["location_name"] == "Rand"
    assert filtered.status_code == 200
    assert [item["uuid"] for item in filtered.json()["items"]] == ["new-review"]


@pytest.mark.asyncio
async def test_moderator_can_mark_reviewed_remove_photo_and_delete_review(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "moderator"}}
    )
    await mock_db["reviews"].insert_one(
        {"uuid": "review-actions", "photo_ids": ["photo-1"], "moderation_status": "needs_review"}
    )

    marked = await client.post(
        "/moderation/reviews/review-actions/mark-reviewed",
        json={"reason": ""},
    )
    hidden = await client.post(
        "/moderation/reviews/review-actions/hide",
        json={"reason": ""},
    )
    removed_photo = await client.request(
        "DELETE",
        "/moderation/reviews/review-actions/photos/photo-1",
        json={"reason": "Image violates policy"},
    )
    deleted = await client.request(
        "DELETE",
        "/moderation/reviews/review-actions",
        json={"reason": ""},
    )

    assert marked.status_code == 200
    assert marked.json()["moderation_status"] == "reviewed"
    marked_audit = await mock_db["moderation_audit"].find_one(
        {"target_id": "review-actions", "action": "mark_reviewed"},
        {"_id": 0, "reason": 1},
    )
    assert marked_audit["reason"] is None
    assert hidden.status_code == 200
    assert hidden.json()["visibility"] == "hidden"
    assert removed_photo.status_code == 200
    assert removed_photo.json()["photo_ids"] == []
    assert deleted.status_code == 204
    assert await mock_db["reviews"].find_one({"uuid": "review-actions"}) is None
    audit_actions = await mock_db["moderation_audit"].find(
        {"target_id": "review-actions"}, {"_id": 0, "action": 1}
    ).to_list(None)
    assert {item["action"] for item in audit_actions} == {
        "mark_reviewed",
        "hide_review",
        "remove_review_image",
        "delete_review",
    }


@pytest.mark.asyncio
async def test_admin_only_suspension_updates_account_and_token_version(
    client, mock_db, moderation_controller
):
    denied = await client.post(
        "/moderation/accounts/user-456/suspend", json={"reason": "abuse"}
    )
    assert denied.status_code == 403

    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "admin"}}
    )
    suspended = await client.post(
        "/moderation/accounts/user-456/suspend",
        json={"reason": "abuse", "appeal_notes": "Contact support"},
    )

    assert suspended.status_code == 200
    assert suspended.json()["status"] == "suspended"
    assert suspended.json()["security_version"] == 1
    assert suspended.json()["appeal_notes"] == "Contact support"

    unsuspended = await client.post(
        "/moderation/accounts/user-456/unsuspend", json={"reason": "appeal accepted"}
    )

    assert unsuspended.status_code == 200
    assert unsuspended.json()["status"] == "active"
    assert unsuspended.json()["security_version"] == 2
    assert "suspended_until" not in unsuspended.json()


@pytest.mark.asyncio
async def test_last_administrator_cannot_be_suspended(client, mock_db, moderation_controller):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "admin"}}
    )

    response = await client.post(
        "/moderation/accounts/user-123/suspend", json={"reason": "self action"}
    )

    assert response.status_code == 409
    assert response.json()["detail"] == "The last administrator cannot be suspended."


@pytest.mark.asyncio
async def test_audit_history_is_sorted_and_paginated(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"}, {"$set": {"role": "moderator"}}
    )
    await mock_db["moderation_audit"].insert_many([
        {
            "uuid": str(uuid4()),
            "action": "older_action",
            "actor_user_id": "user-123",
            "target_type": "review",
            "target_id": "review-old",
            "reason": None,
            "metadata": {},
            "created_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
        },
        {
            "uuid": str(uuid4()),
            "action": "newer_action",
            "actor_user_id": "user-123",
            "target_type": "review",
            "target_id": "review-new",
            "reason": None,
            "metadata": {},
            "created_at": datetime(2026, 2, 1, tzinfo=timezone.utc),
        },
    ])

    response = await client.get("/admin/audit-log?page=1&page_size=1")

    assert response.status_code == 200
    assert response.json()["total"] == 2
    assert response.json()["page"] == 1
    assert response.json()["page_size"] == 1
    assert response.json()["items"][0]["action"] == "newer_action"
    assert response.json()["items"][0]["actor_name"] == "Test User"
    assert response.json()["items"][0]["actor_username"] == "user-123"


@pytest.mark.asyncio
async def test_regular_user_cannot_read_audit_history(client, moderation_controller):
    response = await client.get("/admin/audit-log")

    assert response.status_code == 403


@pytest.mark.asyncio
async def test_audit_history_resolves_actor_and_review_author(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"},
        {
            "$set": {
                "role": "moderator",
                "first_name": "Morgan",
                "last_name": "Admin",
            }
        },
    )
    await mock_db["users"].update_one(
        {"uuid": "user-456"},
        {
            "$set": {
                "first_name": "Riley",
                "last_name": "Reviewer",
            }
        },
    )
    await mock_db["reviews"].insert_one(
        {"uuid": "review-author", "user_id": "user-456", "rating": 8}
    )

    hidden = await client.post(
        "/moderation/reviews/review-author/hide",
        json={"reason": ""},
    )
    audit = await client.get("/admin/audit-log")

    assert hidden.status_code == 200
    assert audit.status_code == 200
    entry = audit.json()["items"][0]
    assert entry["actor_name"] == "Morgan Admin"
    assert entry["actor_username"] == "user-123"
    assert entry["target_name"] == "Riley Reviewer"
    assert entry["target_username"] == "user-456"
    assert entry["affected_user_id"] == "user-456"


@pytest.mark.asyncio
async def test_admin_user_table_search_pagination_and_block(
    client, mock_db, moderation_controller
):
    await mock_db["users"].update_one(
        {"uuid": "user-123"},
        {
            "$set": {
                "role": "admin",
                "first_name": "Morgan",
                "last_name": "Admin",
                "email": "morgan@vanderbilt.edu",
            }
        },
    )
    await mock_db["users"].insert_one(
        {
            "uuid": "user-456",
            "username": "blocked.user",
            "first_name": "Blocked",
            "last_name": "User",
            "email": "blocked@vanderbilt.edu",
            "role": "user",
            "status": "active",
            "created_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
            "password_hash": "unused",
        }
    )
    await mock_db["reviews"].insert_many([
        {"uuid": "review-a", "user_id": "user-456"},
        {"uuid": "review-b", "user_id": "user-456"},
    ])

    users = await client.get("/admin/users?page=1&page_size=5")
    searched = await client.get(
        "/admin/users?page=1&page_size=5&search=blocked&role=user&account_status=active"
    )
    blocked = await client.patch(
        "/admin/users/user-456/block",
        json={"reason": "Repeated abuse"},
    )
    unblocked = await client.patch(
        "/admin/users/user-456/unblock",
        json={"reason": "Appeal accepted"},
    )

    assert users.status_code == 200
    assert users.json()["total"] >= 1
    assert searched.status_code == 200
    assert searched.json()["total"] == 1
    assert searched.json()["items"][0]["review_count"] == 2
    assert blocked.status_code == 200
    assert blocked.json()["status"] == "suspended"
    assert unblocked.status_code == 200
    assert unblocked.json()["status"] == "active"
