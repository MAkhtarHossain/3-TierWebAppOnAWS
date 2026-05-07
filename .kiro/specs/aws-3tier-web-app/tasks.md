# Implementation Plan: AWS 3-Tier Web Application

## Overview

Implement a 3-tier web application on AWS consisting of:
- **Infrastructure**: 5 CloudFormation stacks (network, security, data, app, cdn)
- **Application Layer**: Node.js 20 + Express REST API on ECS Fargate
- **Presentation Layer**: React + TypeScript SPA hosted on S3 + CloudFront

Tasks are ordered so each step builds on the previous, ending with full integration. All TypeScript code uses Node.js 20 and the AWS SDK v3.

---

## Tasks

- [x] 1. Set up project structure and shared tooling
  - Create monorepo directory layout: `infra/stacks/`, `backend/src/`, `frontend/src/`
  - Initialize `backend/package.json` with dependencies: `express`, `multer`, `mssql`, `jsonwebtoken`, `jwks-rsa`, `@aws-sdk/client-s3`, `@aws-sdk/client-rekognition`, `@aws-sdk/s3-request-presigner`, `@aws-sdk/client-secrets-manager`; devDependencies: `typescript`, `ts-node`, `jest`, `ts-jest`, `fast-check`, `@types/*`
  - Initialize `frontend/package.json` with dependencies: `react`, `react-dom`, `react-router-dom`, `axios`, `aws-amplify`; devDependencies: `typescript`, `vite`, `@vitejs/plugin-react`, `jest`, `@testing-library/react`, `fast-check`
  - Add `tsconfig.json` for both `backend` and `frontend` targeting ES2022 / DOM respectively
  - Add `jest.config.ts` for both packages (ts-jest preset, coverage thresholds)
  - _Requirements: 9.1_

- [ ] 2. Author CloudFormation infrastructure stacks
  - [x] 2.1 Create `infra/stacks/network.yaml`
    - Define VPC (10.0.0.0/16), Internet Gateway, 2 public subnets (10.0.1.0/24, 10.0.2.0/24), 2 private app subnets (10.0.11.0/24, 10.0.12.0/24), 2 private data subnets (10.0.21.0/24, 10.0.22.0/24)
    - Add NAT Gateway in public subnet AZ1, route tables for private subnets routing 0.0.0.0/0 → NAT GW
    - Export subnet IDs and VPC ID as stack outputs
    - _Requirements: 9.1, 9.4_

  - [x] 2.2 Create `infra/stacks/security.yaml`
    - Define `sg-alb` (inbound 443 from 0.0.0.0/0; outbound 8080 to `sg-ecs`)
    - Define `sg-ecs` (inbound 8080 from `sg-alb`; outbound 1433 to `sg-rds`, 443 to 0.0.0.0/0)
    - Define `sg-rds` (inbound 1433 from `sg-ecs`; no outbound)
    - Define ECS Task IAM Role with `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on images bucket, `rekognition:DetectFaces`, `secretsmanager:GetSecretValue`
    - Export security group IDs and IAM role ARN
    - _Requirements: 6.1, 6.3, 7.1, 7.4, 9.1_

  - [x] 2.3 Create `infra/stacks/data.yaml`
    - Define S3 images bucket with `BlockPublicAcls`, `BlockPublicPolicy`, `IgnorePublicAcls`, `RestrictPublicBuckets` all true; default SSE-S3 encryption
    - Define Cognito User Pool with email as username, email verification, and a User Pool Client (no client secret) for SPA use
    - Define RDS SQL Server SE instance: Multi-AZ, private data subnet group, `rds.force_ssl=1` parameter group, KMS encryption, credentials stored in Secrets Manager with rotation
    - Export bucket name, Cognito User Pool ID, App Client ID, RDS endpoint, and Secrets Manager ARN
    - _Requirements: 6.1, 6.2, 7.1, 7.4, 9.1, 9.4, 10.1–10.4_

  - [x] 2.4 Create `infra/stacks/app.yaml`
    - Define ECS Cluster, Task Definition (Node.js 20 image, port 8080, environment variables from SSM/Secrets Manager), Fargate Service (2 tasks, private app subnets, `sg-ecs`)
    - Define Application Load Balancer in public subnets with `sg-alb`, HTTPS listener (ACM cert), target group forwarding to ECS tasks on port 8080
    - Add CloudWatch log group for ECS task logs
    - Export ALB DNS name
    - _Requirements: 9.1, 9.2_

  - [x] 2.5 Create `infra/stacks/cdn.yaml`
    - Define S3 SPA bucket (private, static website disabled)
    - Define Origin Access Control (OAC) and CloudFront distribution: S3 SPA origin via OAC, default root object `index.html`, custom error response 404 → `index.html` (for SPA routing), HTTP → HTTPS redirect, Managed-CachingOptimized for assets, no-cache for `index.html`
    - Attach S3 bucket policy granting CloudFront OAC read access
    - Export CloudFront distribution domain and SPA bucket name
    - _Requirements: 9.1, 9.3_

  - [ ]* 2.6 Lint all CloudFormation templates with `cfn-lint`
    - Run `cfn-lint infra/stacks/*.yaml` and resolve all errors and warnings
    - Verify no security group has 0.0.0.0/0 inbound on `sg-ecs` or `sg-rds`
    - _Requirements: 9.1_

- [ ] 3. Implement Application Layer — core infrastructure code
  - [x] 3.1 Create `backend/src/utils/errors.ts`
    - Define typed error classes: `ValidationError` (400, optional `fields: string[]`), `AuthError` (401), `ForbiddenError` (403), `NotFoundError` (404), `ServiceError` (500)
    - Each class extends `Error` and carries an `httpStatus` property
    - _Requirements: 8.5, 8.9, 8.11, 8.12, 8.13_

  - [x] 3.2 Create `backend/src/server.ts`
    - Bootstrap Express app; register `express.json()`, `multer` (memory storage, 5 MB limit), CORS, and a global error handler that maps typed errors to JSON responses `{ status, message, fields? }`
    - Mount `/api/contacts` router (stub for now)
    - Export `app` for testing; start server on `process.env.PORT ?? 8080` in `main` block
    - _Requirements: 8.1–8.13_

- [ ] 4. Implement field validation
  - [x] 4.1 Create `backend/src/validators/contactValidator.ts`
    - Implement `validateContact(fields)` that checks: `firstName`, `lastName`, `email`, `image` are present and non-empty; email matches RFC 5322 regex; phone (if provided) matches `^[+\d\s\-()]*$`
    - Return `{ valid: true }` or `{ valid: false, fields: string[], message: string }`
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 1.8_

  - [ ]* 4.2 Write property test — Property 1: Required field validation rejects incomplete submissions
    - Use fast-check to generate payloads with one or more required fields (firstName, lastName, email, image) absent or empty
    - Assert `validateContact` returns `valid: false` and lists each missing field by name
    - **Property 1: Required Field Validation Rejects Incomplete Submissions**
    - **Validates: Requirements 1.4, 1.7**

  - [ ]* 4.3 Write property test — Property 2: Email validator accepts exactly RFC 5322-conforming strings
    - Use fast-check to generate arbitrary strings; assert acceptance iff string matches RFC 5322 format
    - Also generate known-valid RFC 5322 addresses and assert they are accepted
    - **Property 2: Email Validator Accepts Exactly RFC 5322-Conforming Strings**
    - **Validates: Requirements 1.5, 1.8**

  - [ ]* 4.4 Write property test — Property 3: Phone validator accepts exactly strings over the allowed character set
    - Use fast-check to generate strings over `[+\d\s\-()]` and assert acceptance; generate strings with characters outside this set and assert rejection
    - **Property 3: Phone Validator Accepts Exactly Strings Over the Allowed Character Set**
    - **Validates: Requirement 1.6**

- [ ] 5. Implement authentication middleware
  - [x] 5.1 Create `backend/src/middleware/auth.ts`
    - Implement JWT validation middleware: extract Bearer token → decode header for `kid` → fetch JWKS from Cognito (cached 1 h via in-memory map) → find key by `kid` → verify RS256 signature, `exp`, `iss`, `token_use == "access"` → attach decoded claims to `req.user` → throw `AuthError` on any failure
    - _Requirements: 10.8, 10.9_

  - [ ]* 5.2 Write property test — Property 10: Invalid or missing token always yields HTTP 401
    - Use fast-check to generate absent, malformed, expired, and wrong-key Authorization headers
    - Mount auth middleware on a test Express app; assert every such request returns HTTP 401 with `{ status: "error" }`
    - **Property 10: Invalid or Missing Token Always Yields HTTP 401**
    - **Validates: Requirements 8.11, 10.8, 10.9**

- [ ] 6. Implement portrait validation service
  - [x] 6.1 Create `backend/src/services/portraitValidator.ts`
    - Implement `validatePortrait(imageBytes: Buffer): Promise<ValidationResult>` using `RekognitionClient` and `DetectFacesCommand` with a 5-second `AbortSignal.timeout`
    - Return `{ valid: true }` for exactly 1 face; `{ valid: false, reason: "No human face detected..." }` for 0 faces; `{ valid: false, reason: "Image must contain exactly one person." }` for >1 faces; `{ valid: false, reason: <retry message> }` for any Rekognition error
    - _Requirements: 3.1–3.6_

  - [ ]* 6.2 Write property test — Property 4: Portrait classifier returns valid iff exactly one face is detected
    - Use fast-check to generate integer N ≥ 0; mock Rekognition to return N `FaceDetails` entries; assert `valid === (N === 1)` and correct reason strings
    - **Property 4: Portrait Classifier Returns Valid If and Only If Exactly One Face Is Detected**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4**

  - [ ]* 6.3 Write property test — Property 5: Portrait validator returns consistent retriable error on any Rekognition failure
    - Use fast-check to generate arbitrary Error objects thrown by the Rekognition client; assert `validatePortrait` returns `{ valid: false, reason: <retry message> }` and does not propagate the raw error
    - **Property 5: Portrait Validator Returns Consistent Retriable Error on Any Rekognition Failure**
    - **Validates: Requirement 3.6**

- [ ] 7. Implement data layer services
  - [x] 7.1 Create `backend/src/services/rdsService.ts`
    - Implement `createContact`, `getContact`, `updateContact`, `deleteContact` using the `mssql` driver
    - All queries MUST use parameterized inputs (no string interpolation)
    - `createContact` inserts all fields including `cognito_sub`, `s3_image_key`, `created_at`, `updated_at`; returns the new `contact_id`
    - `getContact` returns the full row or `null`; `updateContact` sets `updated_at = SYSUTCDATETIME()`; `deleteContact` returns affected row count
    - Load RDS credentials from AWS Secrets Manager on startup; enforce TLS (`encrypt: true, trustServerCertificate: false`)
    - _Requirements: 4.1, 7.2, 7.3, 7.4_

  - [ ]* 7.2 Write property test — Property 6: Contact record INSERT includes all required fields
    - Use fast-check to generate valid contact payloads; mock `mssql` request; capture the parameterized query and assert all required columns and matching values are present
    - **Property 6: Contact Record INSERT Includes All Required Fields**
    - **Validates: Requirement 4.1**

  - [x] 7.3 Create `backend/src/services/s3Service.ts`
    - Implement `uploadImage(key, buffer, contentType)` using `PutObjectCommand` with `ServerSideEncryption: "AES256"`
    - Implement `deleteImage(key)` using `DeleteObjectCommand` (best-effort; log errors, do not throw)
    - Implement `getPresignedUrl(key, ttlSeconds = 900)` using `@aws-sdk/s3-request-presigner`
    - _Requirements: 2.7, 6.1, 6.2, 6.3, 11.4_

- [ ] 8. Implement contact controllers and routes
  - [x] 8.1 Create `backend/src/controllers/contacts.ts` — POST handler
    - Orchestrate: validate fields → validate portrait → upload to S3 → INSERT into RDS → on RDS failure delete S3 object → return `{ status: "success", data: { contactId } }` or appropriate error
    - _Requirements: 1.3, 1.4, 2.6, 2.7, 4.1, 4.2, 4.5_

  - [ ]* 8.2 Write property test — Property 7: Create operation rolls back RDS record on S3 failure
    - Use fast-check to generate valid contact payloads; mock S3 `PutObject` to succeed then RDS `INSERT` to fail; assert controller calls RDS `DELETE` for the inserted `contact_id` and returns an error response
    - **Property 7: Create Operation Rolls Back RDS Record on S3 Failure**
    - **Validates: Requirement 4.5**

  - [x] 8.3 Create `backend/src/controllers/contacts.ts` — GET handler
    - Load record by `contactId`; verify `record.cognito_sub === req.user.sub` (→ 403); generate pre-signed URL; return `ContactRecord` DTO
    - _Requirements: 8.2, 8.7, 11.2, 11.3, 11.4_

  - [x] 8.4 Create `backend/src/controllers/contacts.ts` — PUT handler
    - Verify ownership; validate fields; if new image: validate portrait → upload new S3 object → UPDATE RDS → on RDS failure delete new S3 object (rollback) → on success delete old S3 object (best-effort)
    - _Requirements: 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10_

  - [ ]* 8.5 Write property test — Property 8: Update operation rolls back new S3 object on RDS failure
    - Use fast-check to generate valid update payloads with replacement image; mock new S3 upload to succeed then RDS UPDATE to fail; assert new S3 object is deleted and original record is unchanged
    - **Property 8: Update Operation Rolls Back New S3 Object on RDS Failure**
    - **Validates: Requirement 12.8**

  - [x] 8.6 Create `backend/src/controllers/contacts.ts` — DELETE handler
    - Verify ownership; DELETE from RDS (→ 500 on failure); DELETE from S3 best-effort (log orphaned key on failure); return `{ status: "success", message: "Contact deleted" }`
    - _Requirements: 13.3, 13.4, 13.5, 13.7, 13.8_

  - [x] 8.7 Create `backend/src/routes/contacts.ts`
    - Mount auth middleware on all routes; wire POST, GET, PUT, DELETE to their respective controller handlers
    - _Requirements: 8.1–8.4_

  - [ ]* 8.8 Write property test — Property 9: Every API response contains `status` and `message` fields
    - Use fast-check to generate arbitrary valid and invalid request shapes for all four endpoints; assert every JSON response body contains non-empty `status` and `message` fields
    - **Property 9: Every API Response Contains `status` and `message` Fields**
    - **Validates: Requirements 8.5, 8.6, 8.9**

  - [ ]* 8.9 Write property test — Property 11: Cross-user access always yields HTTP 403
    - Use fast-check to generate pairs of distinct `sub` values; seed a mock RDS record with one sub; make GET, PUT, DELETE requests authenticated as the other sub; assert HTTP 403 with `{ status: "error" }` for all three
    - **Property 11: Cross-User Access Always Yields HTTP 403**
    - **Validates: Requirements 8.12, 11.3, 12.3, 13.3**

- [x] 9. Checkpoint — Backend unit and property tests
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Implement Presentation Layer — project scaffold and auth
  - [x] 10.1 Scaffold React + TypeScript SPA with Vite
    - Create `frontend/` with Vite React-TS template; configure `vite.config.ts` with `/api` proxy to ALB for local dev
    - Set up React Router v6 with routes: `/signup`, `/signin`, `/contacts/new`, `/contacts/:id`, `/contacts/:id/edit`
    - _Requirements: 9.3_

  - [x] 10.2 Implement `AuthProvider` context (`frontend/src/context/AuthProvider.tsx`)
    - Store `accessToken`, `idToken`, `refreshToken` in React state (never in localStorage)
    - Expose `signUp`, `confirmSignUp`, `signIn`, `signOut`, `refreshTokens` methods via Amplify Auth SDK
    - Auto-refresh Access_Token using Refresh_Token before expiry (schedule refresh at `exp - 60s`)
    - _Requirements: 10.1–10.12_

  - [x] 10.3 Implement `SignUpPage` (`frontend/src/pages/SignUpPage.tsx`)
    - Email + password form; call `AuthProvider.signUp`; on `UserConfirmationRequired` show verification code input; call `confirmSignUp`; on success redirect to `/signin`
    - Display Cognito error messages inline (password policy violations, duplicate email)
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.11_

  - [x] 10.4 Implement `SignInPage` (`frontend/src/pages/SignInPage.tsx`)
    - Email + password form; call `AuthProvider.signIn`; on success redirect to `/contacts/new` (or stored return URL)
    - Display "email or password is invalid" on auth failure
    - _Requirements: 10.5, 10.6, 10.12_

  - [x] 10.5 Implement `ApiClient` (`frontend/src/api/apiClient.ts`)
    - Axios instance with base URL from env; request interceptor injects `Authorization: Bearer <accessToken>`; response interceptor catches 401 → calls `refreshTokens` → retries once → on second 401 redirects to `/signin`
    - _Requirements: 10.7, 10.10_

- [ ] 11. Implement Presentation Layer — contact management pages
  - [x] 11.1 Implement `ContactFormPage` (`frontend/src/pages/ContactFormPage.tsx`)
    - Form fields: firstName, lastName, email (type="email"), phone (optional), image file input
    - Client-side validation: file type ∈ {image/jpeg, image/png, image/gif}, file size ≤ 5 MB; display inline errors for unsupported type and oversized file
    - On submit: POST multipart/form-data to `/api/contacts` via `ApiClient`; on success display confirmation message and reset form; on error display field-level messages from API response
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 5.1, 5.2, 5.3_

  - [x] 11.2 Implement `ContactDetailsPage` (`frontend/src/pages/ContactDetailsPage.tsx`)
    - On mount: GET `/api/contacts/:id` via `ApiClient`; render firstName, lastName, email, phone, and `<img>` with pre-signed URL
    - If no contact exists (404): display "No contact information is on file"
    - Provide Edit button (→ `/contacts/:id/edit`) and Delete button (opens `DeleteConfirmModal`)
    - _Requirements: 11.1, 11.2, 11.5, 11.6_

  - [x] 11.3 Implement `ContactEditPage` (`frontend/src/pages/ContactEditPage.tsx`)
    - Pre-populate form with current contact data fetched via GET; optional image replacement upload
    - On submit: PUT multipart/form-data to `/api/contacts/:id`; on success redirect to `/contacts/:id`; on error display field-level messages
    - _Requirements: 12.1, 12.2, 12.7, 12.9, 12.10_

  - [x] 11.4 Implement `DeleteConfirmModal` (`frontend/src/components/DeleteConfirmModal.tsx`)
    - Confirmation dialog with "Cancel" and "Confirm Delete" buttons
    - On confirm: DELETE `/api/contacts/:id` via `ApiClient`; on success display confirmation message and redirect to `/`; on error display error message
    - _Requirements: 13.1, 13.2, 13.5, 13.6_

  - [x] 11.5 Implement global error boundary and error display components
    - Handle 403 → "You do not have permission to access this resource."
    - Handle 500 → "A server error occurred. Please try again later."
    - Handle network errors → "Unable to reach the server. Please check your connection."
    - _Requirements: 5.2_

- [x] 12. Checkpoint — Frontend unit tests
  - Ensure all tests pass, ask the user if questions arise.

- [x] 13. Create database schema migration script
  - Create `backend/src/db/schema.sql` with the `CREATE TABLE contacts` DDL and `CREATE UNIQUE INDEX uix_contacts_cognito_sub` as defined in the design
  - Create `backend/src/db/migrate.ts` script that connects to RDS (using Secrets Manager credentials) and executes `schema.sql` idempotently (using `IF NOT EXISTS` guards)
  - _Requirements: 4.1, 7.3_

- [x] 14. Wire backend into Docker container
  - Create `backend/Dockerfile` using `node:20-alpine`; copy compiled output; expose port 8080; set `NODE_ENV=production`
  - Create `backend/.dockerignore` excluding `node_modules`, `src`, test files
  - Update `infra/stacks/app.yaml` Task Definition to reference the ECR image URI via a CloudFormation parameter
  - _Requirements: 9.1, 9.2_

- [x] 15. Wire frontend build into CDN deployment
  - Create `frontend/Dockerfile` (multi-stage: build with Node 20, serve with nginx) for local testing
  - Add `infra/scripts/deploy-spa.sh`: runs `npm run build` in `frontend/`, then syncs `dist/` to the SPA S3 bucket and invalidates the CloudFront distribution
  - _Requirements: 9.1, 9.3_

- [x] 16. Final checkpoint — Full integration
  - Ensure all backend and frontend tests pass, ask the user if questions arise.

---

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Property tests use **fast-check** with a minimum of 100 iterations per property
- Unit tests use **Jest** with **ts-jest**
- Checkpoints at tasks 9, 12, and 16 ensure incremental validation
- The 11 correctness properties map directly to property test sub-tasks (4.2, 4.3, 4.4, 5.2, 6.2, 6.3, 7.2, 8.2, 8.5, 8.8, 8.9)
- CloudFormation stacks must be deployed in order: network → security → data → app → cdn
