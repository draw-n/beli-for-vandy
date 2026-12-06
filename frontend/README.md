# BeliForVandyFrontend

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.24.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Responsive layout

Layouts use 576px, 768px, 992px, and 1200px viewport breakpoints. The dining
grid displays one column below 576px, two from 576px, three from 992px, and
four from 1200px. Smaller layouts wrap navigation, forms, and actions while
keeping the existing typography. Run the responsive browser checks with
`npm run test:integration -- responsive.spec.ts`.

## Buttons and tags

Angular Material buttons and chips share the sign-up page's warm accent and pill
shape through the theme in `src/material-theme.scss`. Use filled buttons for
primary actions, outlined buttons for secondary actions, and text buttons for
less prominent actions. Use `beli-tag` for non-Material status badges.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

## Review form integration

The location review dialog submits to `POST <API_BASE_URL>/reviews/`. The base URL defaults
to `http://localhost:8000` for local development and can be supplied to `npm run build`
through the `API_BASE_URL` environment variable.
It uses the signed-in `currentAccount.uuid` for `user_id` and the current location UUID
for `location_id`. Rating is a whole number from 1–10; review text maps to `note`,
and the selected meal maps to `meal_type`. Both timestamps are generated as ISO
strings at submission. `photo_ids` is empty while photo uploads are unavailable.
The dialog stays open on errors, prevents duplicate submissions while saving, and
refreshes the location's reviews, count, and average rating after a successful save.
This connects creation to the existing read flow; editing/deleting reviews has no UI yet.

Reviews matching the signed-in account show a vertical three-dot menu with **Edit review**.
Editing reuses the form and calls `PUT /reviews/{review_id}` with `rating`, `note`,
`meal_type`, and `updated_at`; author, location, creation time, and photo IDs are preserved.
The list and average refresh after saving. The UI limits editing to the review
owner; the backend independently enforces review ownership and active-session
authorization. The profile still displays account details only, without a review list.

### Reusing review items

`ReviewItem` (`app-review-item`) renders an individual review and its optional edit
menu. Pass a typed `Review` through `[review]`, an ownership decision through
`[canEdit]` (defaults to false), and handle `(editRequested)` in the containing page.
The component has no route, dialog, or HTTP dependencies; the page owns fetching,
authentication context, editing, and refreshing. Its styles are
encapsulated, so the same item can be used in a future profile review list.

```html
<app-review-item
  [review]="review"
  [canEdit]="isOwnReview(review)"
  (editRequested)="openReviewDialog($event)"
/>
```

The review menu offers **Edit** (pencil) and **Delete** (trash). `deleteRequested`
emits the selected review; the dining hall page calls `DELETE /reviews/{review_id}`.
The review is removed from the displayed list only after the API succeeds, and the
count and average are recalculated. Failed deletions preserve the review and show
an error for retry. The `busy` input disables menu actions while deletion is pending.

## Moderation experience

The browser authenticates with the HttpOnly session cookie set by
`POST /accounts/login`; the cookie is never readable by JavaScript and no
credential or account snapshot is stored in browser storage. At application
startup, Angular restores account state and obtains a session-bound CSRF token
from `GET /accounts/me`. The HTTP interceptor sends cookies and the appropriate
CSRF header only to the configured API origin. A failed session restore leaves
the app unauthenticated and reports the connection failure; a `401` from a
protected API request clears the in-memory state and redirects to sign-in.
Logout calls `POST /accounts/logout` and clears local state only after the
server confirms revocation. Other tabs receive a notification and revalidate
through `/accounts/me`; the notification itself is never treated as proof of
authentication. Moderator and administrator routes are protected by Angular
guards for usability; FastAPI remains the authorization boundary and returns
`403` for insufficient privileges.

Moderators can open `/moderation` to review the queue, inspect reported targets,
hide/restore/remove reviews or photos, resolve reports, and view append-only audit
history. Every review exposes a **Report review** action. Administrators also see
account suspension and registration-block controls. Destructive actions require a
reason and are submitted only after explicit confirmation; the UI does not
optimistically remove queue items.
