# Product Requirements Document
# Asynchronous Background Job Queue System

**Scalable Email, PDF, Notification & Image Processing Backend**

| Field | Detail |
|---|---|
| Document Version | 1.0 |
| Status | Draft — For Review |
| Date | August 14, 2026 |
| Author | Project Owner |
| Primary Stack | Node.js, Express, BullMQ, Redis |
| Architecture Pattern | Request → Queue → Worker → Done |

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Problem Statement](#2-problem-statement)
3. [Goals & Objectives](#3-goals--objectives)
4. [Target Users & Use Cases](#4-target-users--use-cases)
5. [System Architecture](#5-system-architecture)
6. [Technology Stack](#6-technology-stack)
7. [Functional Requirements](#7-functional-requirements)
8. [Non-Functional Requirements](#8-non-functional-requirements)
9. [API Design](#9-api-design)
10. [Data Model](#10-data-model)
11. [Job Lifecycle & State Machine](#11-job-lifecycle--state-machine)
12. [Error Handling & Retry Strategy](#12-error-handling--retry-strategy)
13. [Monitoring & Observability](#13-monitoring--observability)
14. [Security Considerations](#14-security-considerations)
15. [Deployment Architecture](#15-deployment-architecture)
16. [Project Roadmap & Milestones](#16-project-roadmap--milestones)
17. [Success Metrics (KPIs)](#17-success-metrics-kpis)
18. [Risks & Mitigations](#18-risks--mitigations)
19. [Future Enhancements](#19-future-enhancements)
20. [Appendix](#20-appendix)

---

## 1. Executive Summary

This document defines the product and technical requirements for a Background Job Queue System — a backend service that offloads slow, resource-intensive, or non-critical operations from the main request/response cycle into asynchronous, queued jobs. The system processes four primary job types: transactional email delivery, PDF generation, push/in-app notifications, and image upload processing (resizing, optimization, thumbnailing).

The core architectural pattern is simple and production-proven: a client makes an API request, the request is validated and pushed onto a Redis-backed queue, an independent worker process picks up the job and executes it, and the result/status is persisted and made queryable. This decouples slow work from the HTTP request lifecycle, improves API responsiveness, and allows the system to scale workers independently of the API layer.

This project is designed to demonstrate production-grade backend architecture: horizontal scalability, fault tolerance, retry and backoff strategies, job prioritization, observability, and graceful failure handling — patterns used in real-world systems at companies processing millions of asynchronous tasks per day.

---

## 2. Problem Statement

Modern web applications frequently need to perform operations that are too slow, too resource-intensive, or too unreliable to run synchronously inside an HTTP request:

- Sending emails can take 1–5 seconds per request due to third-party SMTP/API latency, and a slow email provider should never block a user-facing API response.
- PDF generation (invoices, reports, certificates) is CPU-intensive and can take several seconds for complex documents.
- Notification delivery (push, SMS, in-app) often fans out to multiple providers and channels, each with independent failure modes.
- Image processing (resizing, format conversion, thumbnail generation, compression) is CPU/memory-heavy and does not need to happen before the API responds to the user.

Without an asynchronous processing layer, these operations either (a) block the HTTP thread and degrade API latency and throughput, (b) risk data loss if a request fails mid-operation with no retry mechanism, or (c) cause cascading failures when a downstream provider (e.g., an email API) is slow or down. A dedicated job queue system solves all three problems while providing a single, reusable pattern for any future asynchronous workload.

---

## 3. Goals & Objectives

### 3.1 Primary Goals

1. Decouple slow/heavy operations from the synchronous API request-response cycle.
2. Provide a single, reusable async processing pattern for four job types: email, PDF generation, notifications, and image uploads.
3. Guarantee at-least-once job execution with automatic retries and exponential backoff.
4. Support horizontal scaling of workers independent of the API layer.
5. Provide full observability into job state (queued, active, completed, failed, delayed) at any point in time.
6. Demonstrate production-grade backend architecture suitable for a portfolio / real-world deployment.

### 3.2 Non-Goals (Out of Scope for v1)

- Building a full-featured admin dashboard UI (a lightweight Bull Board integration is sufficient for v1).
- Multi-region / multi-datacenter queue replication.
- Billing, multi-tenant quota enforcement, or per-customer rate limiting (may be considered in a future phase).
- A dedicated mobile push notification SDK — v1 will integrate with one provider (e.g., Firebase Cloud Messaging) as a proof of concept.

---

## 4. Target Users & Use Cases

| User / Consumer | Use Case |
|---|---|
| Frontend / client applications | Submit a job (e.g., "generate invoice PDF") and receive an immediate job ID + status URL instead of waiting on the full operation. |
| Internal microservices | Publish events (e.g., "user signed up") that trigger downstream async work such as a welcome email and notification. |
| Backend developers | Reuse the queue infrastructure for any future async workload without re-architecting. |
| Operations / SRE | Monitor queue health, retry failed jobs, and inspect throughput and failure rates. |

---

## 5. System Architecture

The system follows a strict producer–consumer architecture. The API layer never performs the actual work; it only validates input and enqueues a job. Workers are separate Node.js processes (can be separate containers/pods) that pull jobs off the queue and execute them.

### 5.1 High-Level Flow

```
Client Request
   |
   v
[ Express API Layer ]
   | validates + authenticates
   v
[ Job Enqueued in Redis / BullMQ ]
   |
   v
[ Worker Pool (N processes) ]
   |
   +---------+---------+------------+---------+
   v         v         v            v
Email      PDF      Notification  Image
Worker    Worker      Worker      Worker
   |         |            |         |
   +---------+---------+------------+---------+
             |
             v
[ Job Result / Status Persisted ]
             |
             v
[ Client polls status, or is notified via webhook/WS ]
```

### 5.2 Component Breakdown

| Component | Responsibility |
|---|---|
| API Layer (Express) | Accepts HTTP requests, validates payloads, authenticates callers, and enqueues jobs. Returns 202 Accepted with a job ID immediately — never waits for job completion. |
| Queue Layer (BullMQ + Redis) | Durable, in-memory-backed queue storage. Manages job states, delays, priorities, and retry scheduling. One named queue per job type (emailQueue, pdfQueue, notificationQueue, imageQueue). |
| Worker Processes | Independent Node.js processes that subscribe to a queue, process jobs with configurable concurrency, and report success/failure back to BullMQ. |
| Job Processors | Type-specific business logic (e.g., renderPdf(), sendEmail(), resizeImage()) invoked by workers. Kept separate from queue/worker plumbing for testability. |
| Storage / Object Store | Generated artifacts (PDFs, resized images) are written to disk or S3-compatible object storage; the job result stores a reference URL, not the binary blob. |
| Monitoring Layer (Bull Board / Redis Insight) | Real-time dashboard of queue depth, active/failed/completed jobs, and manual retry/removal controls. |
| Notification Channel | Optional WebSocket or webhook callback to inform the client when a job completes, avoiding constant polling. |

### 5.3 Why Redis + BullMQ

- Redis provides fast, durable (with AOF/RDB persistence) in-memory storage with atomic operations ideal for queue semantics.
- BullMQ (successor to Bull) offers first-class TypeScript support, job priorities, rate limiting, repeatable/cron jobs, flow (parent-child) jobs, and a well-tested retry/backoff engine.
- Both are widely adopted in production systems, making this architecture directly transferable to real-world roles.

---

## 6. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Runtime | Node.js (LTS) | JavaScript runtime for API and workers |
| API Framework | Express.js | REST API layer for job submission and status queries |
| Queue Engine | BullMQ | Job queue management on top of Redis |
| Data Store | Redis | Queue storage, job state, pub/sub for real-time updates |
| PDF Generation | Puppeteer / PDFKit | Render HTML-to-PDF or programmatic PDF documents |
| Email Delivery | Nodemailer + SMTP/SendGrid API | Transactional email sending |
| Image Processing | Sharp | High-performance image resizing, format conversion, compression |
| Notifications | Firebase Cloud Messaging / Web Push | Push notification delivery |
| Object Storage | AWS S3 / MinIO (local dev) | Storing generated PDFs and processed images |
| Monitoring | Bull Board (@bull-board/express) | Web UI for queue and job inspection |
| Logging | Winston / Pino | Structured application and worker logging |
| Containerization | Docker + Docker Compose | Local dev parity and deployment packaging |
| Process Management | PM2 / Kubernetes (prod) | Worker process scaling and restarts |
| Testing | Jest + Supertest | Unit and integration testing |

---

## 7. Functional Requirements

### 7.1 Job Type: Email Processing

- **FR-1.1:** System shall accept a request to send a transactional email with recipient, subject, template ID, and dynamic template variables.
- **FR-1.2:** System shall support HTML and plain-text email bodies via templating (e.g., Handlebars).
- **FR-1.3:** System shall support attachments (e.g., an invoice PDF generated by the PDF job).
- **FR-1.4:** System shall retry failed email sends up to 5 times with exponential backoff before marking the job as permanently failed.
- **FR-1.5:** System shall log delivery provider response (message ID, status) against the job record.

### 7.2 Job Type: PDF Generation

- **FR-2.1:** System shall accept a request containing a template name and a JSON data payload to render into a PDF.
- **FR-2.2:** System shall render HTML templates to PDF using a headless browser (Puppeteer) or a lightweight generator (PDFKit) depending on complexity.
- **FR-2.3:** System shall store the generated PDF in object storage and return a signed/expiring download URL.
- **FR-2.4:** System shall support common document types: invoices, reports, certificates.
- **FR-2.5:** System shall enforce a maximum generation timeout (e.g., 30s) after which the job is marked failed and retried.

### 7.3 Job Type: Notifications

- **FR-3.1:** System shall accept a request specifying notification channel (push, in-app, SMS-ready for future extension), recipient(s), and message payload.
- **FR-3.2:** System shall support fan-out to multiple recipients from a single job (batch notification) via BullMQ flows or bulk add.
- **FR-3.3:** System shall track per-recipient delivery status for batch jobs.
- **FR-3.4:** System shall support scheduled/delayed notifications (e.g., "send in 10 minutes").

### 7.4 Job Type: Image Upload Processing

- **FR-4.1:** System shall accept an uploaded image reference (object storage key) and a set of desired output variants (e.g., thumbnail 150x150, medium 600x600).
- **FR-4.2:** System shall generate all requested variants using Sharp, preserving aspect ratio unless cropping is explicitly requested.
- **FR-4.3:** System shall support format conversion (e.g., PNG/JPEG to WebP) and compression to a target quality/size.
- **FR-4.4:** System shall reject/quarantine files exceeding a configurable maximum size or invalid MIME type before enqueuing.
- **FR-4.5:** System shall write processed variants back to object storage with a predictable naming convention.

### 7.5 Cross-Cutting Job Management

- **FR-5.1:** Every enqueued job shall return a unique job ID immediately to the caller (HTTP 202 Accepted).
- **FR-5.2:** System shall expose a status endpoint to query job state: waiting, active, completed, failed, delayed.
- **FR-5.3:** System shall support job prioritization (e.g., transactional email > bulk notification).
- **FR-5.4:** System shall support manual retry of failed jobs via an admin endpoint or dashboard.
- **FR-5.5:** System shall support job cancellation for jobs still in the waiting state.

---

## 8. Non-Functional Requirements

| Category | Requirement |
|---|---|
| Scalability | Workers must scale horizontally by adding processes/containers with no code change; concurrency per worker is configurable via environment variable. |
| Reliability | At-least-once job execution guaranteed by Redis persistence (AOF) and BullMQ's job-completion acknowledgment model. |
| Performance | API enqueue endpoint must respond in under 100ms (p95) regardless of downstream job processing time. |
| Fault Tolerance | A crashed worker must not lose in-flight jobs; BullMQ's stalled-job detection re-queues jobs whose worker died mid-processing. |
| Observability | All job state transitions must be logged and visible in Bull Board within 1 second of occurring. |
| Security | All API endpoints require authentication (API key or JWT); file uploads are validated for MIME type and size before processing. |
| Idempotency | Job processors must be idempotent or use idempotency keys to avoid duplicate side effects (e.g., duplicate emails) on retry. |
| Maintainability | Business logic (processors) is decoupled from queue/worker infrastructure code to allow independent testing. |
| Data Retention | Completed job records auto-expire after a configurable TTL (e.g., 24h) to bound Redis memory growth; failed jobs retained longer for debugging. |

---

## 9. API Design

All endpoints are prefixed with `/api/v1` and require an `Authorization` header (Bearer token or API key).

### 9.1 Job Submission Endpoints

| Method & Path | Description |
|---|---|
| `POST /api/v1/jobs/email` | Enqueue a transactional email job. Body: `{ to, templateId, variables, attachments? }` |
| `POST /api/v1/jobs/pdf` | Enqueue a PDF generation job. Body: `{ template, data, filename }` |
| `POST /api/v1/jobs/notification` | Enqueue a notification job. Body: `{ channel, recipients[], message, scheduleAt? }` |
| `POST /api/v1/jobs/image` | Enqueue an image processing job. Body: `{ sourceKey, variants[], format? }` |

### 9.2 Job Status & Management Endpoints

| Method & Path | Description |
|---|---|
| `GET /api/v1/jobs/:queue/:jobId` | Retrieve current status, progress, and result/error of a job. |
| `GET /api/v1/jobs/:queue` | List jobs in a queue, filterable by state (waiting, active, completed, failed). |
| `POST /api/v1/jobs/:queue/:jobId/retry` | Manually retry a failed job. |
| `DELETE /api/v1/jobs/:queue/:jobId` | Cancel a waiting job or remove a completed/failed job record. |
| `GET /api/v1/queues/health` | Return queue depth, active worker count, and failure rate per queue. |

### 9.3 Sample Request / Response

**Request — `POST /api/v1/jobs/pdf`**

```json
{
  "template": "invoice",
  "data": { "invoiceId": "INV-1042", "amount": 249.99, "customer": "Acme Co." },
  "filename": "invoice-1042.pdf"
}
```

**Response — `202 Accepted`**

```json
{
  "jobId": "pdf_9f21ab",
  "queue": "pdfQueue",
  "status": "waiting",
  "statusUrl": "/api/v1/jobs/pdfQueue/pdf_9f21ab"
}
```

---

## 10. Data Model

Redis stores job data natively via BullMQ (hashes per job, sorted sets for delayed/priority ordering). A lightweight relational or document store (Postgres/MongoDB) is used for durable audit history beyond Redis's TTL window.

### 10.1 Job Record Schema (persisted audit copy)

| Field | Type | Description |
|---|---|---|
| jobId | string (UUID) | Unique identifier, mirrors BullMQ job ID |
| queueName | string | One of: emailQueue, pdfQueue, notificationQueue, imageQueue |
| type | string | Sub-type, e.g. "welcome-email", "invoice-pdf" |
| payload | JSON | Original request payload |
| status | enum | waiting \| active \| completed \| failed \| delayed \| cancelled |
| attempts | integer | Number of processing attempts made |
| maxAttempts | integer | Configured retry ceiling for this job type |
| result | JSON, nullable | Output reference (e.g., file URL, provider message ID) |
| errorMessage | string, nullable | Last failure reason, if any |
| createdAt / startedAt / completedAt | timestamp | Lifecycle timestamps for latency reporting |
| requestedBy | string | API key / service identity that submitted the job |

### 10.2 Queue Configuration (per queue)

| Queue | Concurrency | Retry Attempts | Backoff | Priority Support |
|---|---|---|---|---|
| emailQueue | 10 | 5 | Exponential, 2s base | Yes (transactional > bulk) |
| pdfQueue | 4 (CPU-bound) | 3 | Exponential, 5s base | No |
| notificationQueue | 20 | 4 | Exponential, 3s base | Yes |
| imageQueue | 6 (CPU-bound) | 3 | Fixed, 10s | No |

---

## 11. Job Lifecycle & State Machine

```
waiting --> active --> completed
   |           |
   |           +--> failed --> (retry, if attempts remain) --> active
   |                            |
   |                            +--> failed (permanent, attempts exhausted)
   |
   +--> delayed --> waiting (when delay elapses)
   |
   +--> cancelled (only valid from 'waiting')
```

- **waiting:** Job is enqueued and awaiting a free worker slot.
- **delayed:** Job is scheduled for future execution (e.g., scheduled notification).
- **active:** A worker has claimed the job and is executing the processor function.
- **completed:** Processor resolved successfully; result stored.
- **failed:** Processor threw an error; job is retried per backoff policy until maxAttempts is reached, then marked permanently failed.
- **cancelled:** Explicitly removed by the client/admin before processing began.

---

## 12. Error Handling & Retry Strategy

### 12.1 Retry Policy

Each queue defines a maximum attempt count and a backoff strategy (exponential or fixed) configured at the BullMQ queue level. Transient failures (network timeouts, provider 5xx errors) are retried automatically; permanent failures (invalid input, 4xx validation errors) are not retried and are immediately marked failed to avoid wasted attempts.

### 12.2 Dead-Letter Handling

Jobs that exhaust all retry attempts remain visible in the failed state within BullMQ (not silently dropped) and are surfaced in Bull Board for manual inspection and retry. A scheduled cleanup job removes failed records older than a configurable retention window after they have been reviewed or exported to long-term storage.

### 12.3 Stalled Job Recovery

BullMQ's built-in stalled-job detection identifies jobs whose worker crashed or hung mid-processing (missed heartbeat) and automatically re-queues them, up to the configured max stalled count, preventing jobs from being lost due to worker failure.

### 12.4 Idempotency

Processors that trigger external side effects (sending an email, pushing a notification) accept an idempotency key derived from the job payload so that a retried job does not cause duplicate delivery if the first attempt actually succeeded but the acknowledgment was lost.

---

## 13. Monitoring & Observability

- Bull Board dashboard mounted at `/admin/queues` (auth-protected) showing real-time queue depth, active/completed/failed counts, and per-job detail with manual retry/remove actions.
- Structured logging (Pino/Winston) for every job lifecycle event, tagged with jobId, queue, and correlation ID for tracing a request end-to-end.
- Health check endpoint (`/api/v1/queues/health`) reporting queue depth and worker liveness, suitable for load balancer / Kubernetes liveness probes.
- Metrics export (Prometheus-compatible) for job throughput, average processing time, and failure rate per queue — enables alerting on backlog growth or elevated failure rates.
- Optional: Redis Insight for low-level queue/data inspection during development.

---

## 14. Security Considerations

- All job submission endpoints require authentication (API key or JWT) — no anonymous job creation.
- Input validation and schema enforcement (e.g., Zod/Joi) on every job payload before it is enqueued, preventing malformed or oversized payloads from reaching workers.
- Uploaded images are scanned for valid MIME type/magic bytes (not just file extension) before processing to prevent malicious file uploads.
- Bull Board dashboard is protected behind admin authentication and not exposed publicly.
- Secrets (SMTP credentials, S3 keys, Redis connection string) are managed via environment variables / a secrets manager, never committed to source control.
- Rate limiting on job submission endpoints to prevent queue-flooding abuse.
- Generated file URLs (PDFs, images) are time-limited signed URLs rather than permanently public links.

---

## 15. Deployment Architecture

Local development uses Docker Compose to run the API service, worker service(s), Redis, and (optionally) MinIO as an S3-compatible object store, providing full environment parity.

```
docker-compose.yml services:
  - api          (Express app, port 3000)
  - worker-email
  - worker-pdf
  - worker-notification
  - worker-image
  - redis        (persistence: AOF enabled)
  - minio        (local object storage, dev only)
```

In production, the API and each worker type are deployed as independently scalable services (e.g., separate Kubernetes Deployments or ECS services), so CPU-bound workloads like PDF/image processing can be scaled and resourced differently from lightweight I/O-bound email/notification workers. Redis runs as a managed service (e.g., AWS ElastiCache) with persistence and automatic failover enabled for production durability.

### 15.1 Scaling Strategy

| Component | Scaling Trigger | Scaling Method |
|---|---|---|
| API layer | Request throughput / CPU | Horizontal pod/instance autoscaling |
| Email / Notification workers | Queue depth (waiting jobs) | Horizontal scaling, lightweight instances |
| PDF / Image workers | Queue depth + CPU utilization | Horizontal scaling, higher-CPU instances |
| Redis | Memory / connection count | Vertical scaling + managed replica |

---

## 16. Project Roadmap & Milestones

| Phase | Deliverables | Est. Duration |
|---|---|---|
| Phase 1 — Foundation | Express API skeleton, Redis + BullMQ setup, job submission + status endpoints, Docker Compose environment | 1 week |
| Phase 2 — Email & Notification Workers | Email worker with Nodemailer, templating, retries; notification worker with FCM integration | 1 week |
| Phase 3 — PDF & Image Workers | PDF worker (Puppeteer/PDFKit) with template rendering; image worker (Sharp) with resize/convert pipeline | 1–1.5 weeks |
| Phase 4 — Observability & Hardening | Bull Board integration, structured logging, health checks, idempotency, rate limiting, input validation | 1 week |
| Phase 5 — Deployment & Documentation | Production deployment config (Docker/K8s), README, architecture diagrams, API documentation, load testing | 3–5 days |

---

## 17. Success Metrics (KPIs)

| Metric | Target |
|---|---|
| API enqueue response time (p95) | < 100ms |
| Job processing success rate | > 99% (excluding permanently invalid input) |
| Average email delivery latency (enqueue to sent) | < 5 seconds under normal load |
| Average PDF generation time | < 3 seconds for standard templates |
| Worker recovery time after crash | < 30 seconds (stalled job re-queued automatically) |
| Queue backlog under 10x normal load | Fully drained within 5 minutes of load returning to normal |

---

## 18. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Redis becomes a single point of failure | Use managed Redis with persistence (AOF) and automatic failover/replica in production. |
| Worker crash mid-job causes silent data loss | Rely on BullMQ stalled-job detection and idempotent processors to safely re-run jobs. |
| Third-party provider outage (email/push) causes cascading failures | Circuit-breaker pattern + exponential backoff prevents hammering a down provider; jobs remain queued rather than lost. |
| Queue flooding / abuse from a malicious or buggy client | Rate limiting at the API layer and per-API-key job quotas. |
| Large file uploads exhausting worker memory | Enforce max file size and stream processing (e.g., Sharp's streaming API) instead of loading full files into memory. |
| Duplicate side effects on retry (e.g., double email) | Idempotency keys per job payload checked before executing the side effect. |

---

## 19. Future Enhancements

- Multi-tenant support with per-tenant rate limits and isolated queues.
- Webhook callbacks / WebSocket push to notify clients of job completion instead of polling.
- Support for job "flows" — chained/dependent jobs (e.g., generate PDF → then email it as an attachment) using BullMQ FlowProducer.
- Additional notification channels: SMS (Twilio), Slack, in-app real-time via WebSocket.
- Admin analytics dashboard beyond Bull Board with historical throughput and cost reporting.
- Autoscaling workers based on live queue depth (KEDA on Kubernetes).

---

## 20. Appendix

### 20.1 Glossary

| Term | Definition |
|---|---|
| Queue | A named, ordered list of jobs awaiting processing, backed by Redis. |
| Worker | A process that consumes jobs from a queue and executes the corresponding business logic. |
| Job | A single unit of work with a payload, state, and lifecycle (e.g., "send this email"). |
| Backoff | The delay strategy applied between retry attempts after a job fails. |
| Stalled Job | A job whose worker stopped responding (crash/hang) before completion; automatically recovered. |
| Idempotency Key | A unique value ensuring an operation's side effect happens at most once, even if retried. |
| Dead-Letter (Failed) Job | A job that exhausted all retry attempts and requires manual review. |

### 20.2 References

- BullMQ Documentation — https://docs.bullmq.io
- Redis Documentation — https://redis.io/docs
- Sharp (image processing) — https://sharp.pixelplumbing.com
- Puppeteer — https://pptr.dev
