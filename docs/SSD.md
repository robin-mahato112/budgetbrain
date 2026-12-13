# Request sequences

All routes below use the authenticated account. The diagrams show the manual plan and the separate confirmation path for document extraction.

## Save a plan and settle a bill

```mermaid
sequenceDiagram
    participant UI as React
    participant API as Finance API
    participant DB as PostgreSQL
    UI->>API: PATCH /api/finance/plan
    API->>DB: Upsert plan under account lock
    DB-->>API: Saved
    API-->>UI: Refresh insights
    UI->>API: POST /api/finance/schedules/{id}/settle with expectedDate
    API->>DB: Lock account and load current occurrence
    alt Missing or different occurrence
        API-->>UI: Reject stale request
    else Current occurrence
        API->>DB: Post expense and advance or remove schedule atomically
        API-->>UI: Return settlement and next date
        UI->>API: GET /api/finance/insights
        API->>DB: Read plan, schedules, shifts and relevant history
        API-->>UI: Reconciled balance and updated reserve
    end
```

With a synced bank balance, settlement advances or removes the schedule and leaves the transaction to bank sync. See [planning routes](../server/routes/planning.js).

## Review a sentence or document

```mermaid
sequenceDiagram
    actor User
    participant UI as Smart Add
    participant API as Finance API
    participant DB as PostgreSQL
    User->>UI: Enter text or choose a document
    UI->>API: POST /api/finance/documents/quick-add or /upload
    API->>API: Parse locally and extract fields
    API->>DB: Save preview with 24-hour expiry
    API-->>UI: Return editable candidates
    User->>UI: Review, correct and confirm
    UI->>API: POST /api/finance/documents/{id}/confirm
    API->>DB: Look up unexpired preview for this user
    alt Missing, expired or already claimed
        API-->>UI: Return unavailable status
    else Valid preview and confirmed fields
        API->>DB: Consume preview and save transactions or unpaid bill atomically
        API-->>UI: Return saved count
    end
```

Invalid edits leave the preview available for correction until expiry. CSV files go directly to the [transaction importer](../server/controllers/ledgerController.js).

## Check a purchase

The dashboard sends an amount to `POST /api/finance/affordability`. The [controller](../server/controllers/financeController.js) loads a new snapshot and returns either a setup prompt or a simulation. It leaves the ledger unchanged. An optional explanation of the dashboard figure uses a separate `POST /api/ai/explain-safe-to-spend` request, subject to consent, configuration and quota.
