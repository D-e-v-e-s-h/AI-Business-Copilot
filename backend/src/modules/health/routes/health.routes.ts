import { Router } from "express";

import { healthController } from "../controller/health.controller.js";

/**
 * Architecture_Design.excalidraw "Health / Readiness API" (Milestone 38):
 *
 * | Method | Endpoint  | Purpose                  | Authentication / Permission |
 * | `GET`  | `/health` | Health / Readiness Check | **Public / No Authentication** |
 *
 * and the amended MIDDLEWARE ORDER, which branches this route out of the
 * application chain immediately after the logger:
 *
 *   Request → Operational Logger ├── GET /health ──► Health Controller
 *                                │                        │
 *                                ▼                        ▼
 *                          Pre-auth Rate Limit      Health Response
 *
 * **One route and nothing else**, mounted at the application root rather than
 * under `/api`: this is an operational endpoint, not part of the customer-facing
 * API surface, and the table places it at `/health`.
 *
 * **No use case and no repository**, which is the one place this module departs
 * from the project's Route → Controller → Use Case → Repository layering. That
 * layering exists to keep domain logic and data access out of the transport
 * layer; this endpoint has neither. A use case returning a constant would be
 * ceremony, not architecture — and it would invite someone to give it a
 * dependency, which is precisely what the endpoint must not have.
 *
 * `authenticateJwt`, `postAuthRateLimit`, `observeNotificationRecipient`,
 * `requirePermission` and `validateRequest` are all deliberately absent. A probe
 * carries no JWT, so authentication would make the endpoint useless; and a probe
 * that a rate limit could shed would report an outage that is not happening.
 */
export const healthRoutes = Router();

healthRoutes.get("/health", healthController());
