# Asynchronous Background Job Queue System

> A scalable, production-grade backend service that offloads slow, CPU-heavy, and I/O-bound tasks into asynchronous, Redis-backed background queues with automatic retries, exponential backoff, observability, and durable audit tracking.

---

## 🏗 Architecture & Flow

```
[ Client Request ]
       │  HTTP (Bearer Token)
       ▼
[ Express API Layer ] ──> [ Zod Validation & Idempotency Check ]
       │
       ├─► [ PostgreSQL / Prisma ]  (Initial Audit Record Created: 'waiting')
       │
       ▼  Enqueue Job
[ Redis / BullMQ Queues ]
       │
 ┌─────┴───────────────┬──────────────────────┬──────────────────────┐
 │                     │                      │                      │
 ▼                     ▼                      ▼                      ▼
[ Email Worker ]      [ PDF Worker ]        [ Notification Worker ] [ Image Worker ]
 - Nodemailer          - Puppeteer            - Firebase Cloud        - Sharp
 - Handlebars          - Handlebars             Messaging / Mock      - libvips
 - Ethereal (Dev)      - Named Templates      - Multi-channel         - WebP/JPEG/PNG
 - Attachments         - S3/MinIO Upload      - Fan-out tracking      - Aspect-ratio safe
 │                     │                      │                      │
 └─────────────────────┴──────────┬───────────┴──────────────────────┘
                                  │
                                  ▼
                     [ S3 / MinIO Object Store ]
                                  │
                                  ▼
                     [ Job Completed / Failed ]
                                  │
                                  ├─► [ PostgreSQL / Prisma ] (Audit Record Updated)
                                  ├─► [ Bull Board Dashboard ] (Real-Time State UI)
                                  └─► [ Signed Download URL / Receipt Generated ]
```

---

## ⚡️ Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Runtime & Language** | Node.js (LTS), TypeScript | Type-safe backend application logic |
| **API Framework** | Express.js 5 | REST API, rate limiting, security middleware |
| **Queue Engine** | BullMQ 6 + Redis 7 | Distributed job scheduling, retries, and rate limits |
| **Durable Audit Store** | PostgreSQL + Prisma ORM | Persistent historical audit records across job lifecycles |
| **Template Engine** | Handlebars | Dynamic compilation for transactional emails and PDF docs |
| **PDF Rendering** | Puppeteer | Pixel-perfect headless Chrome HTML-to-PDF generation |
| **Image Processing** | Sharp (libvips) | Blazing-fast resize, crop, compression, and WebP conversion |
| **Email Delivery** | Nodemailer | Transactional email delivery with Ethereal dev fallback |
| **Push Notifications** | Firebase Admin SDK | Device token multicast with dev mock fallback |
| **Object Storage** | AWS S3 / MinIO | Encrypted storage with time-limited presigned download URLs |
| **Observability** | Bull Board (@bull-board/express) | Web UI for queue depth, active jobs, and manual retries |
| **Structured Logging** | Pino + pino-pretty | Fast JSON structured logging with contextual metadata |
| **Containerization** | Docker + Docker Compose | Local dev parity for Redis, PostgreSQL, and MinIO |

For an in-depth explanation of why each technology was chosen and how it works, see [technology_overview.md](./technology_overview.md).

---

## 🚀 Quick Start

### 1. Prerequisites
- **Node.js** >= 18.x
- **Docker & Docker Compose** (for Redis, PostgreSQL, and MinIO)

### 2. Clone & Install Dependencies
```bash
git clone https://github.com/rpraneet32-art/background-job-queue-system.git
cd background-job-queue-system
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

### 4. Start Docker Infrastructure
Start Redis, PostgreSQL, and MinIO:
```bash
docker-compose up -d
```

### 5. Initialize the Database Schema
Synchronize the Prisma schema with PostgreSQL:
```bash
npx prisma db push
```

### 6. Start the Development Server
```bash
npm run dev
```

The application is now running:
- **API Server:** `http://localhost:3000`
- **Bull Board Dashboard:** `http://localhost:3000/admin/queues`
- **MinIO Console:** `http://localhost:9001` (User: `minioadmin`, Pass: `minioadmin`)

---

## 🔐 Authentication

All API endpoints under `/api/v1/jobs` require an `Authorization` header with a Bearer token:
```http
Authorization: Bearer secret-api-key
```

---

## 📡 REST API Reference

### 1. Enqueue Transactional Email
`POST /api/v1/jobs/email`

**Using a Named Handlebars Template:**
```bash
curl -X POST http://localhost:3000/api/v1/jobs/email \
  -H "Authorization: Bearer secret-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "user@example.com",
    "subject": "Welcome to our Platform!",
    "templateId": "welcome",
    "variables": {
      "name": "Jane Doe",
      "loginUrl": "https://example.com/login"
    }
  }'
```

**Using Raw Body:**
```bash
curl -X POST http://localhost:3000/api/v1/jobs/email \
  -H "Authorization: Bearer secret-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "user@example.com",
    "subject": "Order Confirmation",
    "body": "<h1>Thank you for your order!</h1>",
    "isHtml": true
  }'
```

---

### 2. Enqueue PDF Generation
`POST /api/v1/jobs/pdf`

**Using a Named Handlebars Template (`invoice`, `report`, `certificate`):**
```bash
curl -X POST http://localhost:3000/api/v1/jobs/pdf \
  -H "Authorization: Bearer secret-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "template": "invoice",
    "filename": "invoice-INV-2026-001.pdf",
    "data": {
      "invoiceNumber": "INV-2026-001",
      "issueDate": "2026-08-27",
      "dueDate": "2026-09-10",
      "customer": {
        "name": "Acme Corp",
        "email": "billing@acme.com",
        "address": "123 Market St, San Francisco, CA"
      },
      "items": [
        { "description": "Cloud Hosting - Standard Plan", "quantity": 1, "price": 199.00, "total": 199.00 },
        { "description": "Dedicated IP Address", "quantity": 2, "price": 10.00, "total": 20.00 }
      ],
      "subtotal": "219.00",
      "tax": "17.52",
      "totalAmount": "236.52",
      "notes": "Thank you for your business!"
    }
  }'
```

**Response (HTTP 202 Accepted):**
```json
{
  "jobId": "8f3b2075-87d2-4467-9c96-1b0790e54d68",
  "queue": "pdfQueue",
  "status": "waiting",
  "statusUrl": "/api/v1/jobs/pdfQueue/8f3b2075-87d2-4467-9c96-1b0790e54d68"
}
```

---

### 3. Enqueue Notification
`POST /api/v1/jobs/notification`

```bash
curl -X POST http://localhost:3000/api/v1/jobs/notification \
  -H "Authorization: Bearer secret-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "push",
    "tokens": ["fcm_device_token_abc123", "fcm_device_token_xyz789"],
    "title": "Flash Sale!",
    "body": "Get 50% off all developer plans today only.",
    "data": {
      "promoCode": "DEV50",
      "targetScreen": "pricing"
    }
  }'
```

**Scheduled / Delayed Notification:**
```bash
curl -X POST http://localhost:3000/api/v1/jobs/notification \
  -H "Authorization: Bearer secret-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "push",
    "tokens": ["fcm_token_123"],
    "title": "Reminder: Upcoming Webinar",
    "body": "Starting in 15 minutes!",
    "scheduleAt": "2026-08-27T16:00:00.000Z"
  }'
```

---

### 4. Enqueue Image Processing
`POST /api/v1/jobs/image`

```bash
curl -X POST http://localhost:3000/api/v1/jobs/image \
  -H "Authorization: Bearer secret-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "sourceKey": "uploads/banner.jpg",
    "variants": [
      { "suffix": "thumb", "width": 150, "height": 150, "format": "webp", "quality": 80 },
      { "suffix": "medium", "width": 600, "format": "webp", "quality": 85 },
      { "suffix": "large", "width": 1200, "format": "jpeg", "quality": 90 }
    ]
  }'
```

---

### 5. Check Job Status & Result
`GET /api/v1/jobs/:queueName/:jobId`

```bash
curl -X GET http://localhost:3000/api/v1/jobs/pdfQueue/8f3b2075-87d2-4467-9c96-1b0790e54d68 \
  -H "Authorization: Bearer secret-api-key"
```

**Response (Completed):**
```json
{
  "id": "8f3b2075-87d2-4467-9c96-1b0790e54d68",
  "queueName": "pdfQueue",
  "type": "pdf",
  "status": "completed",
  "attempts": 1,
  "maxAttempts": 3,
  "result": {
    "key": "pdfs/8f3b2075-87d2-4467-9c96-1b0790e54d68/invoice-INV-2026-001.pdf",
    "downloadUrl": "http://localhost:9000/job-queue-bucket/pdfs/...",
    "filename": "invoice-INV-2026-001.pdf",
    "sizeBytes": 42190,
    "generatedAt": "2026-08-27T14:30:00.000Z"
  },
  "errorMessage": null,
  "createdAt": "2026-08-27T14:29:58.000Z",
  "startedAt": "2026-08-27T14:29:58.120Z",
  "completedAt": "2026-08-27T14:30:00.450Z"
}
```

---

### 6. List Jobs by Queue & State
`GET /api/v1/jobs/:queueName?state=waiting|active|completed|failed|delayed`

```bash
curl -X GET "http://localhost:3000/api/v1/jobs/emailQueue?state=completed&start=0&end=10" \
  -H "Authorization: Bearer secret-api-key"
```

---

### 7. Cancel / Delete a Job
`DELETE /api/v1/jobs/:queueName/:jobId`

```bash
curl -X DELETE http://localhost:3000/api/v1/jobs/notificationQueue/job_id_123 \
  -H "Authorization: Bearer secret-api-key"
```

---

### 8. Manually Retry a Failed Job
`POST /api/v1/jobs/:queueName/:jobId/retry`

```bash
curl -X POST http://localhost:3000/api/v1/jobs/emailQueue/job_id_123/retry \
  -H "Authorization: Bearer secret-api-key"
```

---

### 9. Queue Health & Metrics
`GET /api/v1/queues/health`

```bash
curl -X GET http://localhost:3000/api/v1/queues/health \
  -H "Authorization: Bearer secret-api-key"
```

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-08-27T14:30:00.000Z",
  "queues": {
    "emailQueue": { "waiting": 0, "active": 0, "completed": 45, "failed": 1, "delayed": 0, "failureRate": "2.17%" },
    "pdfQueue": { "waiting": 2, "active": 1, "completed": 120, "failed": 0, "delayed": 0, "failureRate": "0%" },
    "notificationQueue": { "waiting": 0, "active": 0, "completed": 350, "failed": 2, "delayed": 5, "failureRate": "0.57%" },
    "imageQueue": { "waiting": 0, "active": 0, "completed": 88, "failed": 0, "delayed": 0, "failureRate": "0%" }
  }
}
```

---

## ⚙️ Queue Configuration Table

| Queue Name | Concurrency | Retry Attempts | Backoff Strategy | Priority Support |
|---|---|---|---|---|
| `emailQueue` | 10 | 5 | Exponential (2s base) | Yes (1 = highest, 10 = lowest) |
| `pdfQueue` | 4 (CPU-bound) | 3 | Exponential (5s base) | Yes |
| `notificationQueue` | 20 | 4 | Exponential (3s base) | Yes |
| `imageQueue` | 6 (CPU-bound) | 3 | Fixed (10s delay) | Yes |

---

## 🛡 Fault Tolerance & Idempotency

1. **Idempotency Keys:** Pass `"idempotencyKey": "unique-request-id"` in any job payload to prevent duplicate executions across network retries.
2. **Error Classification:**
   - Permanent errors (e.g. invalid template, bad email format) throw `PermanentError` (`UnrecoverableError`) and fail immediately without burning retry attempts.
   - Transient errors (e.g. SMTP timeout, database reconnect) throw `TransientError` and back off exponentially.
3. **Graceful Shutdown:** The server catches `SIGTERM` and `SIGINT`, halts worker intake, finishes in-flight jobs, cleanly closes Redis sockets, and disconnects the database before exit.

---

## 📜 License
ISC