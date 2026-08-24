# Technology Overview

This document provides a comprehensive overview of the technology stack used in the Background Job Queue System, explaining the rationale behind each choice and how it is implemented within the architecture.

## 1. Node.js & TypeScript
- **What it is:** Node.js is a JavaScript runtime environment. TypeScript is a strongly typed superset of JavaScript.
- **Why it is used:** Node.js provides a non-blocking, event-driven architecture which is highly efficient for I/O bound tasks like API servers and job dispatching. TypeScript is used to catch errors at compile-time rather than runtime, providing excellent developer experience, auto-completion, and refactoring safety. For complex systems passing structured payloads, static typing is crucial.
- **How it is used:** The entire application (API and Workers) is written in TypeScript. Code is compiled to JavaScript before being executed by Node.js.

## 2. Express.js
- **What it is:** A fast, unopinionated, minimalist web framework for Node.js.
- **Why it is used:** It is the industry standard for building REST APIs in the Node ecosystem. It has a massive ecosystem of middleware (like `cors`, `helmet`, `express-rate-limit`) which makes securing and configuring the API straightforward.
- **How it is used:** Express handles incoming HTTP requests from clients, validates the payload (using `zod`), and enqueues the jobs into BullMQ. It does *not* do the heavy lifting of the job itself.

## 3. Redis & BullMQ
- **What it is:** Redis is an in-memory data structure store. BullMQ is a premium, robust, and fast message queue based on Redis for Node.js.
- **Why it is used:** 
  - **Redis** provides the low latency required for rapid enqueueing and state management. 
  - **BullMQ** offers advanced queueing features out of the box: retries, exponential backoff, delayed jobs, parent-child flows, rate limiting, and concurrency control. It handles the complex logic of atomic queue operations safely.
- **How it is used:** The Express API acts as the *Producer*, pushing jobs onto designated queues (e.g., `emailQueue`, `pdfQueue`). The Node.js Worker processes act as the *Consumers*, picking up jobs from Redis and executing them asynchronously.

## 4. Prisma ORM & PostgreSQL / SQLite
- **What it is:** Prisma is a next-generation Node.js and TypeScript ORM (Object-Relational Mapper).
- **Why it is used:** Prisma offers a fantastic developer experience with its auto-generated and type-safe query builder. It allows the schema to be clearly defined in a `.prisma` file, serving as a single source of truth.
- **How it is used:** While Redis holds the transient state of the queues, Prisma interacts with a relational database to persist a durable audit log of every job's lifecycle (creation, updates, failures, completion), allowing historical analysis.

## 5. Bull Board
- **What it is:** A UI dashboard for BullMQ.
- **Why it is used:** Observability is critical for distributed queue systems. Being able to see stalled jobs, failed jobs, and current throughput without writing custom UI code saves immense development time.
- **How it is used:** It is mounted as an Express middleware route (`/admin/queues`) and hooks directly into the Redis instance to visualize the queue states in real-time.

## 6. Specific Job Processors
- **Puppeteer:** Used for the PDF worker to render HTML documents into PDFs via a headless Chrome instance. Perfect for complex invoice or certificate generation.
- **Sharp:** Used in the Image worker for high-performance image processing (resizing, format conversion). It uses libvips under the hood, making it significantly faster than pure JavaScript alternatives.
- **Nodemailer:** The standard for sending transactional emails from Node.js applications.
- **Firebase Admin:** Used in the Notification worker to dispatch push notifications to mobile/web clients.

## 7. Containerization (Docker)
- **What it is:** Docker packages the application and its dependencies into standardized units for software development.
- **Why it is used:** It ensures that the system works identically in local development, testing, and production environments. It also simplifies the deployment of dependent services like Redis.
- **How it is used:** `docker-compose.yml` orchestrates the local development environment, spinning up Redis and the Node.js services automatically.
