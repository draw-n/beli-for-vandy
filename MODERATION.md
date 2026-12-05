Admin Moderation Dashboard – Implementation Plan
1. Project Overview

Build an administrative moderation dashboard for the existing Yelp-like website application.

The moderation dashboard will allow authorized administrators to:

Review and moderate user-submitted reviews and images.
View, manage, and restrict user accounts.
Change user roles and permissions.
Track administrative actions through an audit history.
Easily identify reviews that have already been moderated versus reviews that need attention.
Technology Stack

Use the application's existing technology stack:

Frontend: AngularJS + Angular Material
Backend: Python + FastAPI
Database: MongoDB
API Communication: REST API using JSON
Authentication: Use the application's existing authentication system.
Authorization: Role-based access control (RBAC).

Follow the existing project structure, coding conventions, authentication patterns, and component styles. Do not introduce a new frontend or backend framework.

2. Moderation Dashboard Layout [done]

Create a dedicated administrative moderation page accessible only to users with administrative permissions.

The page should be divided into three primary tabs:

Reviews
Users
Audit History

Use Angular Material tabs (mat-tab-group) to organize the page.

General UI Requirements
Follow the existing application's visual design.
Use Angular Material components wherever possible.
Ensure the page is responsive.
Display loading indicators while fetching data.
Display appropriate error messages when API requests fail.
Show confirmation dialogs before destructive actions.
Provide success notifications (Angular Material snack bars) after successful actions.
Use pagination for large datasets rather than loading all records at once.
Require appropriate administrative permissions for all moderation actions.
3. Reviews Tab

The Reviews tab is the primary moderation interface.

It should provide a review feed for browsing and moderating reviews.

3.1 Review Feed
Purpose

Provide administrators with an easy way to browse, inspect, and moderate reviews without needing to open each review individually.

Display Requirements

Display reviews in a card-based feed, similar to how reviews appear in the regular application.

Each review card should include:

Reviewer's name.
Reviewer's username.
Dining hall/location.
Review text.
Rating.
Date originally created.
Date last updated.
Associated images.
Current visibility status (Visible/Hidden).
Moderation status (Needs Review/Reviewed).
Available moderation actions.
Sorting
Sort reviews by updated_at in descending order.
The most recently updated review should appear first.
Use server-side sorting and pagination.
If a user edits an existing review, its updated_at value should be updated automatically.
An edited review should return to the top of the moderation feed.
Editing a review should also reset its moderation status to Needs Review.
Moderation Actions

Provide the following actions on each review:

Review-level actions:

Hide Review: Make the review invisible to regular users while preserving it in the database.
Restore Review: Make a previously hidden review visible again.
Delete Review: Permanently remove the review, subject to the application's existing deletion policies.
Mark as Reviewed: Indicate that an administrator has inspected or taken action on the review.

Image-level actions:

Remove individual images associated with a review.
Use **Remove images** to select thumbnails, then **Finish removing images** to confirm removal with a reason; cancel to leave them unchanged.
Allow administrators to inspect images at a larger size before taking action.
Display a confirmation dialog before removing an image.
Removing an image should not delete the associated review.
Moderation Status Indicator

Every review should have a moderation status.

Suggested statuses:

needs_review
reviewed

Behavior:

New reviews should automatically receive the needs_review status.
When an administrator takes a moderation action, update the review's moderation status to reviewed.
Display a clear visual indicator on the review card showing whether it has been reviewed.
If a user edits a review, reset its moderation status to needs_review.
A review that is edited should return to the top of the feed.
Preserve the review's moderation history where possible.

Important: Store moderation information in the database so that all administrators see the same status. Do not rely on frontend-only state.

Suggested additional fields:

moderation_status
moderated_at
moderated_by

If an administrator marks a review as reviewed without otherwise changing it, that action should still be recorded in the review's moderation metadata.

3.2 Review Feed Filtering and Pagination

Filtering

Allow administrators to filter reviews by:

Visibility:
All
Visible
Hidden
Dining Hall/Location:
All locations
Individual dining halls/locations

Allow filters to be combined.

Pagination
Implement server-side pagination.
Allow administrators to navigate between pages.
Default to 5 reviews per page and provide page size options (5, 10, 25, 50).
Preserve active filters when changing pages.
4. Users Tab

The Users tab should provide administrators with a centralized interface for viewing and managing application users.

4.1 User Management Table

Display all registered users in an Angular Material table.

Table Columns
User ID
Full Name
Username
Email Address
Role
Number of Reviews
Account Status
Date Joined
Actions
Table Requirements
Use server-side pagination.
Sort users by most recently registered by default.
Include search functionality.
Allow administrators to search by:
Name
Username
Email address
4.2 User Actions

Each user entry should have the following actions:

Update User Role

Allow administrators to change a user's role.

Initially support the following roles:

user
admin

The implementation should allow additional roles to be added in the future.

Requirements:

Provide a dropdown or dialog to select the new role.
Require confirmation before applying the change.
Immediately update the user's role in the database.
Ensure role changes take effect on subsequent authenticated requests.
Log every role change in the Audit History.

Security considerations:

Users should not be able to change their own role through the public-facing API.
Prevent administrators from accidentally removing their own administrative access.
Only appropriately authorized administrators should be able to promote or demote other administrators.
Block User

Allow administrators to block a user based on their email address.

When a user is blocked:

Add their email address to a blocked email list or collection.
Mark their existing account as blocked.
Prevent the blocked account from logging in.
Prevent the blocked email address from registering a new account.
Return an appropriate error message if someone attempts to register or log in using a blocked email.
Preserve the user's existing reviews and associated data unless another moderation action explicitly removes them.

Provide a confirmation dialog before blocking a user.

Unblock User

Allow administrators to remove an email address from the blocked list.

Requirements:

Remove the block restriction.
Restore the user's ability to authenticate, if their account is otherwise active.
Log the unblock action in the Audit History.
Account Status

Display one of the following statuses:

active
blocked

Use a visually distinct indicator for blocked accounts.

5. Audit History Tab

The Audit History tab should provide a centralized record of administrative actions performed throughout the application.

Its purpose is to provide accountability and transparency between administrators.

5.1 Audit History Table

Display a chronological list of administrative actions.

Use an Angular Material table.

Table Columns
Timestamp
Action Description
Target User
Target Resource
Admin Responsible
Example Audit Entries
Timestamp	Action Description	Target User	Target Resource	Admin Responsible
11/29/2026 2:30 PM	Review hidden	John Smith	Review #123	Admin1
11/29/2026 2:15 PM	Image removed	Jane Doe	Review #456	Admin2
11/29/2026 1:45 PM	User blocked	Bob Jones	User #789	Admin1
11/29/2026 1:20 PM	Role changed: user → admin	Alice Brown	User #321	Admin2
Actions That Must Be Logged

At a minimum, log the following:

Review Actions

Review hidden.
Review restored.
Review deleted.
Review marked as reviewed.
Review image removed.

User Actions

User blocked.
User unblocked.
User role changed.

Additional administrative actions should be logged as the application grows.

Audit Entry Data

Each audit entry should contain:

Unique audit entry ID.
Timestamp (UTC).
Admin user ID.
Admin username or display name snapshot.
Action type.
Human-readable action description.
Target resource type (review/user/image).
Target resource ID.
Target user's ID, when applicable.
Additional metadata describing the action.

For actions that change existing values, preserve the previous and new values where appropriate.

For example, a role change should record:

Previous role: user
New role: admin
Sorting and Pagination
Sort by timestamp in descending order.
Most recent actions should appear first.
Implement server-side pagination.
Provide page size options (10, 25, 50).
Display timestamps in the user's local timezone while storing them in UTC.
Audit Log Integrity
Audit entries should be append-only.
Administrators should not be able to edit or delete existing audit entries through the moderation interface.
Every destructive or state-changing administrative action should generate an audit entry.
Audit entries should only be created by the backend, never trusted from the frontend.
6. MongoDB Data Model Considerations

Use the existing MongoDB collections and extend existing schemas where appropriate. Avoid duplicating existing user or review information unnecessarily.

The following are proposed schema additions and collections.

6.1 Users Collection

Extend the existing user document with fields such as:

json
{
  "_id": "ObjectId",
  "name": "John Smith",
  "username": "johnsmith",
  "email": "john@example.com",
  "role": "user",
  "account_status": "active",
  "created_at": "ISODate",
  "updated_at": "ISODate"
}


Fields to add or verify:

role: User's current permission level.
account_status: active or blocked.
updated_at: Last time the user record was updated.
6.2 Reviews Collection

Extend the existing review document with moderation-related fields.

json
{
  "_id": "ObjectId",
  "user_id": "ObjectId",
  "location_id": "ObjectId",
  "rating": 4,
  "text": "Example review",
  "images": [],
  "visibility": "visible",
  "moderation_status": "needs_review",
  "moderated_at": null,
  "moderated_by": null,
  "created_at": "ISODate",
  "updated_at": "ISODate"
}


Fields to add or verify:

visibility: visible or hidden.
moderation_status: needs_review or reviewed.
moderated_at: Timestamp of the most recent moderation action.
moderated_by: ID of the administrator who last moderated the review.

Whenever the review is edited by its owner, reset moderation_status to needs_review and update updated_at.

6.3 Blocked Emails Collection

Create a collection named blocked_emails.

Example document:

json
{
  "_id": "ObjectId",
  "email": "blocked@example.com",
  "blocked_user_id": "ObjectId",
  "blocked_by": "ObjectId",
  "reason": "Administrative moderation",
  "created_at": "ISODate"
}


Requirements:

Normalize email addresses before storing and comparing them.
Enforce a unique index on the normalized email field.
Check this collection during registration.
Check the user's account status during authentication.
Preserve block history when a user is unblocked, either through audit history or a separate block-history collection.
6.4 Audit Logs Collection

Create a collection named audit_logs.

Example document:

json
{
  "_id": "ObjectId",
  "admin_id": "ObjectId",
  "admin_username": "admin1",
  "action_type": "review_hidden",
  "description": "Review hidden by administrator",
  "target_type": "review",
  "target_id": "ObjectId",
  "target_user_id": "ObjectId",
  "metadata": {
    "previous_visibility": "visible",
    "new_visibility": "hidden"
  },
  "created_at": "ISODate"
}


Requirements:

Store timestamps in UTC.
Create an index on created_at descending.
Create indexes on admin_id, target_type, and target_id.
Keep audit records immutable through the application API.
Store sufficient information to identify the administrator and target even if related records are later deleted.
7. Backend API Requirements (FastAPI)

Create a dedicated set of administrative endpoints.

All endpoints must:

Require authentication.
Require appropriate administrative permissions.
Validate request parameters and payloads.
Use Pydantic models for request and response validation.
Return consistent HTTP status codes.
Handle MongoDB errors appropriately.
Use the existing project's dependency injection and authentication patterns.
7.1 Review Endpoints
Method	Endpoint	Description
GET	/api/admin/reviews	Retrieve paginated reviews with optional filters
GET	/api/admin/reviews/{review_id}	Retrieve review details
PATCH	/api/admin/reviews/{review_id}/hide	Hide a review
PATCH	/api/admin/reviews/{review_id}/restore	Restore a review
PATCH	/api/admin/reviews/{review_id}/mark-reviewed	Mark a review as reviewed (reason optional)
DELETE	/api/admin/reviews/{review_id}	Delete a review
DELETE	/api/admin/reviews/{review_id}/images/{image_id}	Remove an image from a review
GET /api/admin/reviews Query Parameters
page: Page number.
page_size: Number of records per page.
visibility: Optional visibility filter.
location_id: Optional dining hall/location filter.
moderation_status: Optional moderation status filter.
sort_by: Default updated_at.
sort_order: Default desc.

Return pagination metadata along with the review records.

7.2 User Endpoints
Method	Endpoint	Description
GET	/api/admin/users	Retrieve paginated users
GET	/api/admin/users/{user_id}	Retrieve user details
PATCH	/api/admin/users/{user_id}/role	Update user role
PATCH	/api/admin/users/{user_id}/block	Block user
PATCH	/api/admin/users/{user_id}/unblock	Unblock user
GET /api/admin/users Query Parameters
page
page_size
search
role
account_status
sort_by
sort_order

The response should include the number of reviews associated with each user.

Use MongoDB aggregation or another efficient approach to calculate review counts. Avoid issuing a separate database query for every user.

7.3 Audit History Endpoints
Method	Endpoint	Description
GET	/api/admin/audit-logs	Retrieve paginated audit history
GET	/api/admin/audit-logs/{audit_id}	Retrieve individual audit entry details
GET /api/admin/audit-logs Query Parameters
page
page_size
action_type
admin_id
target_type
sort_order (default: desc)

The endpoint should return audit entries sorted by timestamp descending.

There should be no administrative API endpoint for modifying or deleting audit logs.

8. Frontend AngularJS Implementation

Follow the existing AngularJS architecture and conventions.

Suggested component structure:

text
admin/
├── moderation/
│   ├── moderation.module.js
│   ├── moderation.controller.js
│   ├── moderation.service.js
│   ├── moderation.html
│   │
│   ├── reviews/
│   │   ├── review-feed.controller.js
│   │   └── review-feed.html
│   │
│   ├── users/
│   │   ├── users.controller.js
│   │   ├── users.html
│   │   └── user-role-dialog.controller.js
│   │
│   └── audit-history/
│       ├── audit-history.controller.js
│       └── audit-history.html


Adapt this structure to the existing application's organization rather than creating unnecessary duplicate modules.

Frontend Responsibilities

Moderation Controller

Manage the three primary tabs.
Handle tab navigation.
Load the appropriate data when a tab is opened.

Review Feed Controller

Retrieve and display reviews.
Handle pagination.
Handle review moderation actions.
Update the UI after successful moderation actions.

Users Controller

Retrieve and display users.
Handle search and filtering.
Handle role changes.
Handle blocking and unblocking users.

Audit History Controller

Retrieve audit entries.
Display administrative activity.
Handle pagination.

Moderation Service

Centralize HTTP requests to administrative API endpoints.
Provide reusable methods for reviews, users, and audit history.
Handle common API response and error patterns.
9. Security and Authorization

Security is a critical part of the moderation dashboard.

Implement the following requirements:

Only authenticated users with administrative permissions may access the moderation page.
Backend endpoints must independently verify administrative permissions.
Never rely exclusively on frontend route guards or hidden UI elements for authorization.
Regular users must not be able to call administrative endpoints directly.
Prevent administrators from modifying their own roles through the normal user-management workflow.
Validate all IDs and request payloads on the backend.
Prevent blocked users from authenticating or creating new accounts with blocked email addresses.
Audit logs must be created server-side.
Audit log records must not be editable through normal administrative endpoints.
Use the existing authentication token/session handling and permission system.

If the application supports multiple administrator permission levels in the future, structure the authorization logic so that permissions can be expanded without rewriting the moderation functionality.

10. Performance and Database Considerations
Use server-side pagination for all large tables and feeds.
Avoid retrieving all reviews or users in a single request.
Add indexes to frequently queried fields.
Index reviews by updated_at descending.
Index reviews by visibility, location_id, and moderation_status where useful.
Index users by normalized email and relevant search fields.
Index audit logs by created_at descending.
Avoid unnecessary database queries when calculating user review counts.
Use MongoDB projections to avoid returning unnecessary fields.
Ensure image deletion also handles the associated image storage system (if images are stored outside MongoDB).

For moderation actions that update multiple records or collections, use MongoDB transactions where supported, or another reliable consistency strategy.

In particular, an administrative action and its audit entry should be committed together so that a successful moderation action cannot silently go unrecorded.

11. Implementation Order

Implement the moderation dashboard incrementally.

Phase 1: Foundation
Inspect the existing AngularJS application structure.
Inspect the existing FastAPI backend structure.
Inspect existing user and review MongoDB schemas.
Identify the current authentication and authorization implementation.
Identify how images are stored and retrieved.
Create the administrative moderation page.
Implement the three primary Angular Material tabs.
Add backend administrative authorization dependencies.
Phase 2: Reviews Moderation
Implement the review feed.
Implement review cards and image previews.
Implement server-side pagination.
Implement updated-at descending sorting.
Implement moderation status tracking.
Implement hide and restore actions.
Implement review deletion.
Implement individual image removal.
Implement mark-as-reviewed functionality.
Ensure edited reviews return to the top and reset to needs_review.
Implement visibility and location filters.
Phase 3: User Management
Implement the users table.
Display user names, usernames, emails, roles, and review counts.
Implement server-side pagination.
Implement user search.
Implement role changes.
Implement user blocking.
Implement user unblocking.
Implement the blocked email collection.
Integrate blocked email checks into registration and authentication.
Phase 4: Audit History
Create the audit logs MongoDB collection.
Implement the audit logging service in FastAPI.
Integrate audit logging with review moderation actions.
Integrate audit logging with user management actions.
Implement the audit history table.
Implement timestamp sorting.
Implement server-side pagination.
Verify that audit entries cannot be modified or deleted through the API.
Phase 5: Testing and Polish
Test all administrative endpoints.
Test authorization with regular users and administrators.
Test review visibility changes.
Test review editing and moderation status resets.
Test image removal.
Test user role changes.
Test blocking and unblocking accounts.
Test blocked email registration prevention.
Test audit log generation for every administrative action.
Test pagination and filtering.
Test error handling and loading states.
Verify responsive behavior.
Verify that multiple administrators see consistent moderation statuses.
12. Acceptance Criteria

The implementation is considered complete when all of the following are true:

Reviews
Administrators can view all reviews and associated images.
Reviews are sorted by most recently updated.
Administrators can hide, restore, and delete reviews.
Administrators can remove individual review images.
Administrators can mark reviews as reviewed.
All administrators see the same moderation status.
User-edited reviews automatically return to needs_review and move to the top of the feed.
Administrators can filter reviews by visibility and dining hall/location.
Administrators can open any review from the table and perform moderation actions.
Users
Administrators can view all registered users.
User information includes name, username, email, role, and review count.
Administrators can change user roles.
Administrators can block and unblock users.
Blocked users cannot log in or register again with their blocked email address.
All user management actions are recorded in audit history.
Audit History
All administrative state-changing actions are logged.
Each log contains a timestamp, action description, target user/resource, and responsible administrator.
Logs are sorted newest first.
Logs support server-side pagination.
Audit entries cannot be modified or deleted through the moderation interface or normal administrative API.
Overall
The page is accessible only to authorized administrators.
All administrative actions are enforced by the backend.
All three tabs function independently.
The page follows the existing application's design and architecture.
The implementation does not break existing user-facing functionality.
13. Instructions for GitHub Copilot

Before implementing anything, inspect the existing codebase to understand:

Existing AngularJS module/component conventions.
Existing Angular Material usage.
Existing FastAPI routers and service layers.
Existing MongoDB collections and document structures.
Existing authentication and authorization mechanisms.
Existing image storage and deletion logic.
Existing API response formats and error handling.

Important implementation guidelines:

Reuse existing models, services, components, and utilities wherever possible.
Do not create duplicate user or review collections if they already exist.
Do not assume the proposed MongoDB schemas are identical to the existing schemas. Adapt them appropriately.
Preserve backward compatibility with the existing application.
Keep frontend components modular and backend responsibilities separated.
Implement actual working API integrations rather than placeholder or mock data.
Ensure all destructive operations have confirmation dialogs.
Ensure audit logging is integrated into backend operations, not implemented as a separate frontend request after the action.
Handle failures gracefully and do not show successful UI updates if the backend operation fails.
Implement and test one phase at a time.

Start by inspecting the existing project and proposing the necessary file changes, database changes, and API changes. Once that plan is established, implement the dashboard incrementally, beginning with Phase 1.