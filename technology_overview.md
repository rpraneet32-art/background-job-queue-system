# Technology Overview & Architecture Guide

This document provides a comprehensive, deep-dive overview of the technology stack used in the **Background Job Queue System**, detailing what each technology is, why it was selected, and how it is applied across the system architecture.

---

## 1. Node.js (Runtime) & TypeScript (Language)
- **What it is:** Node.js is an open-source, cross-platform JavaScript runtime built on Chrome's V8 engine. TypeScript is a strongly typed superset of JavaScript developed by Microsoft.
- **Why it is used:**
  - **Asynchronous I/O:** Node's non-blocking event loop is optimal for I/O-intensive workloads (API dispatching, network requests, Redis pub/sub).
  - **Type Safety & Reliability:** TypeScript catches payload shape mismatches, missing config keys, and unhandled promises at compile-time before any worker executes in production.
  - **Ecosystem:** Rich library ecosystem for queueing (BullMQ), image processing (Sharp), and browser automation (Puppeteer).
- **How it is used:** All API routes, middleware, queue definitions, and background workers are written in TypeScript and bundled to standard CommonJS using `tsup`.

---

## 2. Express.js (REST API Layer)
- **What it is:** Minimalist, fast web framework for Node.js.
- **Why it is used:**
  - Standard, battle-tested HTTP layer with modular middleware composition (`cors`, `helmet`, `express-rate-limit`).
  - Separation of concerns: the API layer acts purely as a **producer**, validating payloads and returning `202 Accepted` within `< 100ms` without waiting for long-running worker tasks to finish.
- **How it is used:**
  - `POST /api/v1/jobs/:type`: Validates schema using Zod, enforces authentication, assigns a UUID, registers an audit record, and enqueues to BullMQ.
  - `GET /api/v1/jobs/:queueName`: Lists jobs filtered by state (`waiting`, `active`, `completed`, `failed`, `delayed`).
  - `GET /api/v1/jobs/:queueName/:jobId`: Returns full lifecycle status, result payload, or failure reason.
  - `POST /api/v1/jobs/:queueName/:jobId/retry`: Manually triggers retries for failed jobs.
  - `DELETE /api/v1/jobs/:queueName/:jobId`: Cancels waiting jobs or purges records.
  - `GET /api/v1/queues/health`: Returns queue depth, active worker count, and failure rates.

---

## 3. Redis & BullMQ (Distributed Queue Engine)
- **What it is:** Redis is an in-memory data store with disk persistence (AOF/RDB). BullMQ is a NodeJS distributed job and message queue built natively on Redis streams, hashes, and sorted sets.
- **Why it is used:**
  - **High Throughput & Atomic Ops:** Redis atomic operations (via Lua scripts) prevent race conditions when multiple worker processes claim jobs concurrently.
  - **Advanced Queue Semantics:** BullMQ provides exponential/fixed backoff retries, priority ordering, delayed/scheduled execution, stalled-job auto-recovery, concurrency caps, and TTL auto-cleanup.
- **How it is used:**
  - **Four Named Queues:**
    - `emailQueue`: Concurrency 10, max 5 attempts, exponential backoff (2s base), priority support.
    - `pdfQueue`: Concurrency 4 (CPU-bound), max 3 attempts, exponential backoff (5s base).
    - `notificationQueue`: Concurrency 20, max 4 attempts, exponential backoff (3s base).
    - `imageQueue`: Concurrency 6 (CPU-bound), max 3 attempts, fixed backoff (10s delay).
  - Shared `IORedis` connection configured with `maxRetriesPerRequest: null` as required by BullMQ blocking commands.

---

## 4. Prisma ORM & PostgreSQL (Durable Audit Store)
- **What it is:** Prisma is a modern type-safe ORM. PostgreSQL is an enterprise relational database.
- **Why it is used:**
  - Redis holds ephemeral/transient queue state; once jobs expire or are cleaned up from Redis, historical audit records and compliance logs must persist in durable storage.
  - Prisma generates type-safe query methods based on the `JobRecord` schema (`id`, `queueName`, `type`, `payload`, `status`, `attempts`, `result`, `errorMessage`, timestamps).
- **How it is used:**
  - On enqueue: `AuditService.logJobCreated()` creates an initial database record.
  - On worker lifecycle events (`active`, `completed`, `failed`): `AuditService.updateJobStatus()` records transitions, execution timestamps, and error stacks.

---

## 5. Handlebars (Template Engine)
- **What it is:** Logic-less templating engine that compiles semantic templates into efficient JavaScript functions.
- **Why it is used:**
  - Decouples document/email layout design from code.
  - Allows reusable components, standard branding headers/footers, and clean HTML injection with dynamic data binding.
- **How it is used:**
  - `TemplateService` compiles and caches templates from the `src/templates/` directory:
    - **Email:** `welcome.hbs`, `password-reset.hbs`
    - **PDF:** `invoice.hbs`, `report.hbs`, `certificate.hbs`

---

## 6. Puppeteer (Headless Browser PDF Generation)
- **What it is:** Node library which provides a high-level API to control headless Chrome/Chromium.
- **Why it is used:**
  - Generates pixel-perfect PDFs from modern CSS3 layouts, flexbox, grid, custom web fonts, and charts.
- **How it is used:**
  - The PDF worker launches Chromium, compiles the named template or raw HTML, renders the page with print CSS, captures an A4 PDF buffer, enforces a 30s timeout, and uploads the artifact to S3/MinIO.

---

## 7. Sharp (High-Performance Image Pipeline)
- **What it is:** High-speed Node.js image processing module powered by the `libvips` C library.
- **Why it is used:**
  - 4x–8x faster than ImageMagick/GraphicsMagick and consumes minimal memory.
  - Supports streaming to avoid loading full uncompressed raster images into memory.
- **How it is used:**
  - Fetches the source image from object storage, validates MIME magic bytes, and generates resized variants (preserving aspect ratio via `fit: 'inside'`), converts formats (`webp`, `jpeg`, `png`), applies compression quality, and saves variants back to object storage.

---

## 8. Nodemailer & Ethereal / SMTP (Email Delivery)
- **What it is:** Cross-platform email client for Node.js.
- **Why it is used:**
  - Supports standard SMTP transports, SendGrid/SES relays, custom HTML/text bodies, and attachments.
- **How it is used:**
  - In production: Relays through configured SMTP credentials.
  - In development: Auto-provisions an ephemeral **Ethereal test account** on the fly and logs web preview URLs to the console for instantaneous visual verification without real inbox delivery.

---

## 9. Firebase Cloud Messaging (Notification Dispatch)
- **What it is:** Cross-platform messaging solution for mobile and web push notifications.
- **Why it is used:**
  - Efficient multicast fan-out to thousands of device tokens with delivery receipts.
- **How it is used:**
  - When configured: Sends batches via `admin.messaging().sendMulticast()`.
  - When unconfigured in dev: Seamlessly falls back to an internal mock dispatcher to prevent local errors while logging simulated delivery receipts.

---

## 10. AWS S3 & MinIO (Object Storage)
- **What it is:** MinIO is an S3-compatible high-performance object store designed for cloud-native infrastructure.
- **Why it is used:**
  - Decouples large binary blobs (PDF files, high-res images) from the database and queue payloads.
  - Supports time-limited **Presigned Download URLs** (`@aws-sdk/s3-request-presigner`) so generated assets are never publicly exposed.
- **How it is used:** `StorageService` uploads buffers with proper MIME types and returns 1-hour expiring signed download URLs in the job completion result.

---

## 11. Bull Board (Real-Time Queue Dashboard)
- **What it is:** Web UI mounted directly onto the Express application.
- **Why it is used:**
  - Provides real-time visibility into queue depth, active jobs, completed jobs, failed jobs, and delay schedules without external APM tooling.
  - Includes UI buttons to manually retry, clean, or inspect job payloads.
- **How it is used:** Mounted securely at `/admin/queues`.

---

## 12. Pino (Structured Logging) & Error Classification
- **What it is:** Ultra-fast JSON logger for Node.js.
- **Why it is used:**
  - Structured log objects (JSON) enable log ingestion into ELK / Datadog / CloudWatch.
  - In development, `pino-pretty` formats readable, color-coded terminal output.
- **Error Classification:**
  - `TransientError`: Network glitches, 5xx server errors, rate limits → triggers BullMQ retry with exponential backoff.
  - `PermanentError` (`UnrecoverableError`): Schema violations, 4xx rejections, invalid template names → immediately fails the job to prevent wasted retry cycles.

---

## 13. Docker & Docker Compose (Environment Parity)
- **What it is:** Containerization platform for consistent local and production environments.
- **How it is used:**
  - Runs `redis:7-alpine` (with AOF enabled), `postgres:15-alpine`, and `minio/minio` locally with isolated persistent volumes.
