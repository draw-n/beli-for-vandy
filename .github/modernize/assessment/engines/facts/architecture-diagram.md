# Architecture Diagram

This view summarizes the deployed Angular and FastAPI application and the primary component boundaries. The companion [deployment diagram](../../../../../docs/architecture/deployment.svg) describes CI, Vercel environments, and their data isolation.

## Application Architecture

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph Client["Client"]
        Browser["Web browser"]
    end
    subgraph Presentation["Presentation layer"]
        Angular["Angular and TypeScript SPA"]
        ApiClient["HTTP API clients and auth interceptor"]
    end
    subgraph Services["Application services"]
        Routing["Vercel routes /api to backend"]
        FastAPI["FastAPI routes and middleware"]
        Controllers["Controllers and Pydantic models"]
    end
    subgraph Persistence["Persistence"]
        Motor["Motor async driver"]
        Atlas[("MongoDB Atlas and GridFS")]
    end
    subgraph Telemetry["Telemetry"]
        Sentry["Sentry SDK"]
    end

    Browser -->|"HTTPS"| Routing
    Routing -->|"frontend route"| Angular
    Angular --> ApiClient
    ApiClient -->|"same-origin /api"| Routing
    Routing -->|"API route"| FastAPI
    FastAPI --> Controllers
    Controllers --> Motor
    Motor -->|"async database operations"| Atlas
    FastAPI -.->|"telemetry"| Sentry
```

### Technology Stack Summary

| Layer | Technology | Version | Purpose |
|---|---|---:|---|
| Frontend | Angular, TypeScript | Angular 21, TypeScript 5.9 | Browser application and typed API clients |
| Frontend runtime | Nginx | Unpinned container tag | Serves static frontend files |
| API runtime | Python | 3.12 container; Python 3.11+ project metadata | Backend runtime |
| API | FastAPI, Uvicorn | FastAPI 0.141.1, Uvicorn 0.53.0 | HTTP endpoints and application runtime |
| Data access | Motor | 3.7.1 | Asynchronous MongoDB access |
| Database | MongoDB Atlas and GridFS | Managed service | Application records, sessions, and review photos |
| Telemetry | Sentry SDK | 3.0.2 | Backend application telemetry |
| Containerization | Docker | Multi-stage builds | Separate frontend and backend runtime images |

### Data Storage & External Services

The backend selects the database from the `MONGODB_URI` database name, with
`beli_db` as the local-development fallback. Review photo bytes are stored in
MongoDB GridFS and review documents retain photo IDs. Vercel routes frontend
and `/api/*` requests to separate services; Docker Compose uses local Nginx
and MongoDB instead. The backend initializes the Sentry SDK and writes
structured logs to its runtime output.

### Key Architectural Decisions

- Angular presentation, FastAPI APIs and business logic, and MongoDB persistence remain separate layers.
- MongoDB access is asynchronous through Motor; GridFS stores photo bytes.
- Vercel staging and Production use separate database names and settings; local Compose uses its own MongoDB volume.

## Component Relationships

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    subgraph PresentationLayer["Presentation"]
        cPages["Angular pages and components"]
        cApi["API clients"]
        cAuth["Auth interceptor and session services"]
    end
    subgraph ApiLayer["API layer"]
        cRoutes["FastAPI route modules"]
        cMiddleware["Auth, CSRF, CORS, and logging middleware"]
    end
    subgraph BusinessLayer["Business logic"]
        cControllers["Controllers"]
        cModels["Pydantic models"]
    end
    subgraph DataLayer["Data access"]
        cDatabase["Motor database client"]
        cMongo[("MongoDB collections and GridFS")]
    end
    subgraph CrossCutting["Cross-cutting telemetry"]
        cSentry["Sentry SDK"]
    end

    cPages -->|"calls"| cApi
    cApi -->|"credentials and CSRF headers"| cAuth
    cApi -->|"HTTP /api requests"| cRoutes
    cMiddleware -.->|"protects and logs"| cRoutes
    cRoutes -->|"validates and delegates"| cControllers
    cControllers -->|"reads and writes"| cDatabase
    cRoutes -->|"request and response schemas"| cModels
    cDatabase -->|"async operations"| cMongo
    cRoutes -.->|"captures telemetry"| cSentry
```

### Component Inventory

| Component | Layer | Type | Responsibility |
|---|---|---|---|
| Angular pages and components | Presentation | UI | Render locations, reviews, friends, and account flows |
| API clients | Presentation | HTTP clients | Call FastAPI endpoints using the configured API base URL |
| Auth interceptor and session services | Presentation | HTTP interceptor/services | Send session credentials and CSRF headers; handle session state |
| FastAPI route modules | API | Routers | Define HTTP endpoints and dependency injection |
| Auth, CSRF, CORS, and logging middleware | API | Middleware | Enforce request protections, browser-origin policy, and structured request logging |
| Controllers | Business logic | Controllers | Coordinate validation, business rules, and persistence |
| Pydantic models | Business logic | Data models | Validate and shape application data |
| Motor database client | Data access | Async database driver | Connect API logic to MongoDB collections and GridFS |
| MongoDB collections and GridFS | Data access | Document store and file storage | Persist user/application data, sessions, and photo bytes |
| Sentry SDK | Infrastructure | Telemetry SDK | Send backend telemetry to Sentry |
