# Design Document

## aws-3tier-web-app

---

## Overview

This document describes the technical design for a 3-tier web application hosted on AWS. The application allows authenticated visitors to submit, view, update, and delete contact information — including a portrait photograph. The system is built around three tiers:

- **Presentation Layer**: A React single-page application (SPA) served via Amazon CloudFront + S3
- **Application Layer**: A Node.js (Express) REST API running on Amazon ECS (Fargate), behind an Application Load Balancer
- **Data Layer**: Amazon RDS SQL Server (Multi-AZ) for structured contact records, and Amazon S3 for image storage

Authentication is handled by Amazon Cognito User Pool. Portrait validation uses Amazon Rekognition. All infrastructure is defined as AWS CloudFormation IaC templates.

### Technology Choices

| Tier | Technology | Rationale |
|------|-----------|-----------|
| Presentation | React + TypeScript | Widely adopted SPA framework; strong ecosystem for form handling, routing, and Cognito SDK integration |
| Presentation hosting | Amazon S3 + CloudFront | Static asset hosting with global CDN; no server management |
| Application | Node.js 20 + Express | Lightweight, well-suited for I/O-bound API work; strong AWS SDK support |
| Application hosting | Amazon ECS Fargate | Serverless containers; no EC2 management; scales horizontally behind ALB |
| Database | Amazon RDS SQL Server | Required by spec; Multi-AZ for HA |
| Object storage | Amazon S3 | Required by spec; SSE-S3 encryption |
| Authentication | Amazon Cognito User Pool | Required by spec; JWT-based auth |
| Portrait validation | Amazon Rekognition | Face detection via DetectFaces API |
| IaC | AWS CloudFormation | Native AWS; no additional tooling required |

---

## Architecture

### AWS Deployment Architecture Diagram

The deployment architecture diagram is maintained as a draw.io file for easy editing:

📐 **[AWS Deployment Architecture](diagrams/aws-deployment-architecture.drawio)**

> Open this file in [draw.io](https://app.diagrams.net) (File → Open from → Device) or use the draw.io VS Code extension to view and edit the diagram.

The diagram shows:
- Visitor browser connecting via HTTPS to CloudFront (SPA) and ALB (API)
- Amazon Cognito User Pool for authentication (sign-up/sign-in and JWKS validation)
- CloudFront serving the React SPA from a private S3 bucket via Origin Access Control (OAC)
- Application Load Balancer distributing traffic across ECS Fargate tasks in two Availability Zones
- ECS Fargate tasks in private app subnets connecting to RDS SQL Server, S3 (images), Rekognition, and Secrets Manager
- RDS SQL Server in Multi-AZ configuration (primary in AZ1, standby in AZ2)
- NAT Gateway for outbound internet access from private subnets
- CloudWatch for logs and metrics

### High-Level System Diagram

```mermaid
graph TB
    subgraph Internet
        Visitor["Visitor (Browser)"]
    end

    subgraph AWS["AWS Cloud"]
        subgraph CDN["Content Delivery"]
            CF["Amazon CloudFront"]
            SPABucket["S3 Bucket\n(React SPA)"]
        end

        subgraph PublicSubnets["Public Subnets (Multi-AZ)"]
            ALB["Application Load Balancer"]
        end

        subgraph PrivateSubnets["Private Subnets (Multi-AZ)"]
            ECS["ECS Fargate\n(Node.js API)"]
        end

        subgraph DataLayer["Data Layer (Private Subnets)"]
            RDS["RDS SQL Server\n(Multi-AZ)"]
            S3Images["S3 Bucket\n(Images, SSE-S3)"]
        end

        subgraph Auth["Authentication"]
            Cognito["Amazon Cognito\nUser Pool"]
        end

        subgraph AI["AI / ML"]
            Rekognition["Amazon Rekognition"]
        end
    end

    Visitor -->|HTTPS| CF
    CF -->|Static assets| SPABucket
    Visitor -->|HTTPS API calls| ALB
    ALB -->|HTTP| ECS
    ECS -->|SQL/TLS| RDS
    ECS -->|AWS SDK| S3Images
    ECS -->|AWS SDK| Rekognition
    ECS -->|Token validation| Cognito
    Visitor -->|Sign-up/Sign-in| Cognito
```

### Request Flow — Contact Submission

```mermaid
sequenceDiagram
    participant V as Visitor (Browser)
    participant CF as CloudFront
    participant ALB as ALB
    participant API as ECS API
    participant Cog as Cognito
    participant Rek as Rekognition
    participant S3 as S3 (Images)
    participant RDS as RDS SQL Server

    V->>CF: GET / (load SPA)
    CF-->>V: React app bundle

    V->>Cog: Sign-in (email + password)
    Cog-->>V: Access_Token, ID_Token, Refresh_Token

    V->>ALB: POST /api/contacts (multipart, Authorization: Bearer <token>)
    ALB->>API: Forward request
    API->>Cog: Validate Access_Token (JWKS)
    Cog-->>API: Token valid, sub claim
    API->>API: Validate fields (name, email, phone)
    API->>Rek: DetectFaces(image bytes)
    Rek-->>API: FaceDetails[]
    alt Exactly 1 face
        API->>S3: PutObject(uuid.ext, SSE-S3)
        S3-->>API: ETag
        API->>RDS: INSERT Contact_Record
        RDS-->>API: OK
        API-->>ALB: 200 { status: "success" }
    else 0 or >1 faces
        API-->>ALB: 400 { status: "error", message: "..." }
    end
    ALB-->>V: Response
```

---

## Components and Interfaces

### Presentation Layer (React SPA)

| Component | Responsibility |
|-----------|---------------|
| `AuthProvider` | Wraps app; manages Cognito tokens in memory; handles token refresh via Refresh_Token |
| `SignUpPage` | Email + password form; calls Cognito SDK `signUp`; shows verification code input |
| `SignInPage` | Email + password form; calls Cognito SDK `signIn`; stores tokens |
| `ContactFormPage` | Multipart form (name, email, phone, image upload); client-side validation; POST /api/contacts |
| `ContactDetailsPage` | Fetches and displays contact record; renders portrait via pre-signed URL |
| `ContactEditPage` | Pre-populated edit form; PUT /api/contacts/{id} |
| `DeleteConfirmModal` | Confirmation dialog; DELETE /api/contacts/{id} |
| `ApiClient` | Axios-based HTTP client; injects Authorization header; handles 401 → token refresh |

**Client-side validation rules:**
- File type: JPEG, PNG, GIF only (checked via MIME type and extension)
- File size: ≤ 5 MB
- Email: HTML5 `type="email"` + regex pre-check before submission
- Password policy: displayed inline from Cognito error responses

### Application Layer (Node.js / Express)

| Module | Responsibility |
|--------|---------------|
| `server.ts` | Express app bootstrap; middleware registration; route mounting |
| `routes/contacts.ts` | Route definitions for `/api/contacts` CRUD endpoints |
| `middleware/auth.ts` | JWT validation middleware; fetches Cognito JWKS; verifies signature + expiry |
| `controllers/contacts.ts` | Request handling; orchestrates validation, Rekognition, S3, RDS |
| `services/portraitValidator.ts` | Wraps Rekognition `DetectFaces`; returns `{ valid: boolean, reason?: string }` |
| `services/s3Service.ts` | PutObject, DeleteObject, GeneratePresignedUrl |
| `services/rdsService.ts` | Parameterized SQL queries via `mssql` driver |
| `validators/contactValidator.ts` | Field validation (RFC 5322 email, phone regex, required fields) |
| `utils/errors.ts` | Typed error classes (ValidationError, NotFoundError, AuthError, etc.) |

### Data Layer

- **RDS SQL Server**: Stores `contacts` table (see Data Models)
- **S3 Bucket (images)**: Stores portrait images; public access blocked; SSE-S3
- **S3 Bucket (SPA)**: Stores React build artifacts; served via CloudFront OAC

---

## Data Models

### RDS SQL Server — `contacts` Table

```sql
CREATE TABLE contacts (
    contact_id    UNIQUEIDENTIFIER  NOT NULL DEFAULT NEWID()  PRIMARY KEY,
    cognito_sub   NVARCHAR(128)     NOT NULL,
    first_name    NVARCHAR(100)     NOT NULL,
    last_name     NVARCHAR(100)     NOT NULL,
    email         NVARCHAR(254)     NOT NULL,
    phone         NVARCHAR(30)      NULL,
    s3_image_key  NVARCHAR(512)     NOT NULL,
    created_at    DATETIME2         NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at    DATETIME2         NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE UNIQUE INDEX uix_contacts_cognito_sub ON contacts (cognito_sub);
```

**Field notes:**
- `contact_id`: UUID primary key; returned to client as the `contactId` path parameter
- `cognito_sub`: The `sub` claim from the Cognito ID_Token; enforces one record per user
- `s3_image_key`: S3 object key in the format `portraits/{uuid}.{ext}`
- `updated_at`: Updated by application logic on every PUT

### S3 Key Structure

| Bucket | Key Pattern | Description |
|--------|------------|-------------|
| `{app}-images` | `portraits/{uuid}.{ext}` | Portrait images; `ext` ∈ {jpg, png, gif} |
| `{app}-spa` | `index.html`, `assets/*` | React SPA build artifacts |

### API Response Schema

```typescript
// Success (non-GET)
{ status: "success", message: string }

// Success (GET)
{ status: "success", data: ContactRecord }

// Error
{ status: "error", message: string, fields?: string[] }

// ContactRecord
{
  contactId: string;       // UUID
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  imageUrl: string;        // Pre-signed S3 URL (15-min TTL)
  createdAt: string;       // ISO 8601
  updatedAt: string;       // ISO 8601
}
```

---

## API Design

### Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/contacts` | Required | Create contact record + upload portrait |
| GET | `/api/contacts/{contactId}` | Required | Retrieve contact record with pre-signed image URL |
| PUT | `/api/contacts/{contactId}` | Required | Update contact fields; optionally replace portrait |
| DELETE | `/api/contacts/{contactId}` | Required | Delete contact record and portrait |

### POST /api/contacts

**Request:** `multipart/form-data`
```
firstName: string (required)
lastName:  string (required)
email:     string (required, RFC 5322)
phone:     string (optional)
image:     file   (required, JPEG/PNG/GIF, ≤5MB)
```

**Responses:**
- `200` — `{ status: "success", message: "Contact created", data: { contactId } }`
- `400` — Validation failure or portrait rejection
- `401` — Missing/invalid token
- `500` — Internal error

### GET /api/contacts/{contactId}

**Responses:**
- `200` — `{ status: "success", data: ContactRecord }`
- `401` — Missing/invalid token
- `403` — Record belongs to different user
- `404` — Record not found
- `500` — Internal error

### PUT /api/contacts/{contactId}

**Request:** `multipart/form-data` (same fields as POST; `image` optional)

**Responses:**
- `200` — `{ status: "success", message: "Contact updated" }`
- `400` — Validation failure or portrait rejection
- `401` — Missing/invalid token
- `403` — Ownership mismatch
- `404` — Record not found
- `500` — Internal error

### DELETE /api/contacts/{contactId}

**Responses:**
- `200` — `{ status: "success", message: "Contact deleted" }`
- `401` — Missing/invalid token
- `403` — Ownership mismatch
- `404` — Record not found
- `500` — Internal error

### Authorization Header

All protected endpoints require:
```
Authorization: Bearer <Access_Token>
```

---

## Authentication and Authorization Flow

```mermaid
sequenceDiagram
    participant Browser
    participant Cognito
    participant API

    %% Sign-up
    Browser->>Cognito: signUp(email, password)
    Cognito-->>Browser: UserConfirmationRequired
    Cognito->>Browser: Email: verification code
    Browser->>Cognito: confirmSignUp(email, code)
    Cognito-->>Browser: SUCCESS

    %% Sign-in
    Browser->>Cognito: initiateAuth(email, password)
    Cognito-->>Browser: Access_Token (1h), ID_Token (1h), Refresh_Token (30d)

    %% API call
    Browser->>API: GET /api/contacts/123\nAuthorization: Bearer <Access_Token>
    API->>Cognito: GET /.well-known/jwks.json (cached)
    API->>API: Verify JWT signature + exp + iss + aud
    API->>API: Extract sub from token
    API->>API: Check contacts.cognito_sub == sub
    API-->>Browser: 200 ContactRecord

    %% Token refresh
    Browser->>Cognito: initiateAuth(REFRESH_TOKEN, Refresh_Token)
    Cognito-->>Browser: New Access_Token, New ID_Token
```

**JWT Validation Steps (middleware/auth.ts):**
1. Extract `Bearer` token from `Authorization` header → 401 if absent
2. Decode header to get `kid`
3. Fetch JWKS from `https://cognito-idp.{region}.amazonaws.com/{userPoolId}/.well-known/jwks.json` (cached with 1h TTL)
4. Find matching key by `kid` → 401 if not found
5. Verify RS256 signature → 401 if invalid
6. Verify `exp` claim → 401 if expired
7. Verify `iss` matches User Pool issuer → 401 if mismatch
8. Verify `token_use` == `"access"` → 401 if wrong type
9. Attach decoded claims to `req.user`

**Ownership check (per endpoint):**
- Load record from RDS by `contactId`
- Compare `record.cognito_sub` with `req.user.sub` → 403 if mismatch

---

## Portrait Validation Flow

```mermaid
flowchart TD
    A[Receive Image_File] --> B[Call Rekognition DetectFaces]
    B --> C{API response}
    C -->|Error / timeout| D[Return: validation unavailable, retry]
    C -->|FaceDetails.length == 0| E[Return: no human face detected]
    C -->|FaceDetails.length > 1| F[Return: image must contain exactly one person]
    C -->|FaceDetails.length == 1| G[Return: valid Portrait_Image]
```

**Implementation — `services/portraitValidator.ts`:**

```typescript
import { RekognitionClient, DetectFacesCommand } from "@aws-sdk/client-rekognition";

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

export async function validatePortrait(imageBytes: Buffer): Promise<ValidationResult> {
  const client = new RekognitionClient({});
  const command = new DetectFacesCommand({
    Image: { Bytes: imageBytes },
    Attributes: ["DEFAULT"],
  });

  // 5-second timeout enforced via AbortSignal
  const response = await client.send(command, {
    abortSignal: AbortSignal.timeout(5000),
  });

  const faces = response.FaceDetails ?? [];
  if (faces.length === 0) return { valid: false, reason: "No human face detected in the image." };
  if (faces.length > 1) return { valid: false, reason: "Image must contain exactly one person." };
  return { valid: true };
}
```

---

## Infrastructure Design

### VPC and Networking

```mermaid
graph TB
    subgraph VPC["VPC (10.0.0.0/16)"]
        subgraph AZ1["Availability Zone 1"]
            PubA["Public Subnet\n10.0.1.0/24"]
            PrivA["Private Subnet (App)\n10.0.11.0/24"]
            DataA["Private Subnet (Data)\n10.0.21.0/24"]
        end
        subgraph AZ2["Availability Zone 2"]
            PubB["Public Subnet\n10.0.2.0/24"]
            PrivB["Private Subnet (App)\n10.0.12.0/24"]
            DataB["Private Subnet (Data)\n10.0.22.0/24"]
        end
        IGW["Internet Gateway"]
        NATGW["NAT Gateway"]
        ALB2["ALB\n(Public Subnets)"]
        ECS2["ECS Fargate Tasks\n(Private App Subnets)"]
        RDS2["RDS SQL Server\n(Private Data Subnets)"]
    end

    IGW --> PubA
    IGW --> PubB
    PubA --> NATGW
    NATGW --> PrivA
    NATGW --> PrivB
    ALB2 --> PubA
    ALB2 --> PubB
    ECS2 --> PrivA
    ECS2 --> PrivB
    RDS2 --> DataA
    RDS2 --> DataB
```

### Security Groups

| Security Group | Inbound | Outbound |
|---------------|---------|----------|
| `sg-alb` | 443 from 0.0.0.0/0 | 8080 to `sg-ecs` |
| `sg-ecs` | 8080 from `sg-alb` | 1433 to `sg-rds`; 443 to 0.0.0.0/0 (AWS APIs) |
| `sg-rds` | 1433 from `sg-ecs` | None |

### CloudFormation Stack Structure

```
stacks/
├── network.yaml          # VPC, subnets, IGW, NAT GW, route tables
├── security.yaml         # Security groups, IAM roles
├── data.yaml             # RDS SQL Server, S3 buckets, Cognito User Pool
├── app.yaml              # ECS cluster, task definition, Fargate service, ALB
└── cdn.yaml              # CloudFront distribution, SPA S3 bucket, OAC
```

### IAM Role — ECS Task Role

Permissions granted to the ECS task execution role:
- `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on `{app}-images/*`
- `rekognition:DetectFaces`
- `secretsmanager:GetSecretValue` on the RDS credentials secret

### RDS Configuration

| Parameter | Value |
|-----------|-------|
| Engine | SQL Server SE (or EE) |
| Multi-AZ | Yes |
| Storage encryption | AWS-managed KMS key |
| TLS | `rds.force_ssl = 1` parameter group |
| Credentials | Stored in AWS Secrets Manager; rotated automatically |
| Subnet group | `data-subnet-group` (DataA + DataB) |

### CloudFront Distribution

| Setting | Value |
|---------|-------|
| Origin | S3 SPA bucket via Origin Access Control (OAC) |
| Default root object | `index.html` |
| Custom error response | 404 → `index.html` (SPA routing) |
| HTTPS | Redirect HTTP → HTTPS |
| Cache policy | Managed-CachingOptimized for assets; no-cache for `index.html` |

---

## Error Handling

### Application Layer Error Strategy

| Error Type | HTTP Status | Behavior |
|-----------|-------------|----------|
| Missing required fields | 400 | Return field names in `fields[]` |
| Invalid email format | 400 | Descriptive message |
| Invalid phone format | 400 | Descriptive message |
| Portrait validation failure | 400 | Rekognition reason forwarded |
| Missing/invalid JWT | 401 | Generic auth error (no detail leaked) |
| Expired JWT | 401 | "Token expired" message |
| Ownership mismatch | 403 | Generic forbidden |
| Record not found | 404 | "Contact not found" |
| RDS unreachable | 500 | "Temporary service issue, please retry" |
| S3 unreachable | 500 | "Temporary service issue, please retry" |
| Rekognition timeout/error | 500 | "Image validation unavailable, please retry" |

### Atomicity and Rollback

**POST (create):**
1. Validate fields
2. Validate portrait (Rekognition)
3. Upload image to S3
4. INSERT into RDS
5. If step 4 fails → DELETE S3 object → return 500

**PUT (update with new image):**
1. Validate fields
2. Validate new portrait (Rekognition)
3. Upload new image to S3 (new key)
4. UPDATE RDS record (new s3_image_key)
5. If step 4 fails → DELETE new S3 object → return 500 (original record unchanged)
6. If step 4 succeeds → DELETE old S3 object (best-effort; log failure)

**DELETE:**
1. DELETE from RDS
2. If step 1 fails → return 500
3. DELETE from S3 (best-effort; log orphaned key on failure)
4. Return 200

### Presentation Layer Error Handling

- Network errors: display "Unable to reach the server. Please check your connection."
- 401 responses: trigger token refresh; if refresh fails, redirect to sign-in
- 403 responses: display "You do not have permission to access this resource."
- 400 responses: display field-level validation messages from API response
- 500 responses: display "A server error occurred. Please try again later."

---

## Testing Strategy

### Unit Tests

Focus on pure logic components:
- `validators/contactValidator.ts` — email regex, phone regex, required field checks
- `services/portraitValidator.ts` — mock Rekognition responses (0 faces, 1 face, >1 faces, error)
- `services/s3Service.ts` — mock AWS SDK; verify correct parameters passed
- `services/rdsService.ts` — mock `mssql`; verify parameterized query structure
- `middleware/auth.ts` — mock JWKS; test valid token, expired token, wrong issuer, missing header
- `controllers/contacts.ts` — mock all services; test orchestration logic and rollback paths

### Integration Tests

- POST /api/contacts end-to-end with a real (localstack) S3 and mocked Rekognition
- RDS connectivity and schema validation against a test SQL Server instance
- Cognito token validation against a real User Pool (staging environment)

### Property-Based Tests

See Correctness Properties section below. Property tests use **fast-check** (TypeScript PBT library) with a minimum of 100 iterations per property.

### Infrastructure Tests

- CloudFormation template linting via `cfn-lint`
- CloudFormation snapshot tests for stack drift detection
- Security group rule validation (no 0.0.0.0/0 inbound on `sg-ecs` or `sg-rds`)

---

## Correctness Properties

Property-based tests for this feature use **fast-check** (TypeScript). Each test runs a minimum of 100 iterations.

---

### Property 1: Required Field Validation Rejects Incomplete Submissions

For any contact submission payload where one or more of the required fields (first name, last name, email, image) is absent or empty, the `validateContact` function SHALL return an error result that identifies each missing field by name.

**Validates: Requirements 1.4, 1.7**

---

### Property 2: Email Validator Accepts Exactly RFC 5322-Conforming Strings

For any string, the email validator SHALL accept it if and only if it conforms to the RFC 5322 email address format. Strings that do not conform SHALL be rejected with an error indicating invalid email format.

**Validates: Requirements 1.5, 1.8**

---

### Property 3: Phone Validator Accepts Exactly Strings Over the Allowed Character Set

For any string, the phone validator SHALL accept it if and only if every character in the string is a digit, space, hyphen, parenthesis, or a leading plus sign. Any string containing a character outside this set SHALL be rejected.

**Validates: Requirement 1.6**

---

### Property 4: Portrait Classifier Returns Valid If and Only If Exactly One Face Is Detected

For any integer N ≥ 0 representing the number of faces returned by a mocked Rekognition `DetectFaces` response, the `validatePortrait` function SHALL return `{ valid: true }` if and only if N equals 1. For N = 0 it SHALL return a rejection with a "no face detected" reason; for N > 1 it SHALL return a rejection with an "exactly one person" reason.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4**

---

### Property 5: Portrait Validator Returns Consistent Retriable Error on Any Rekognition Failure

For any error thrown by the Rekognition client (network error, throttling, invalid image, timeout), the `validatePortrait` function SHALL return `{ valid: false, reason: <message indicating retry> }` and SHALL NOT propagate the raw AWS error to the caller.

**Validates: Requirement 3.6**

---

### Property 6: Contact Record INSERT Includes All Required Fields

For any valid contact submission (firstName, lastName, email, phone, s3ImageKey, cognitoSub), the parameterized SQL INSERT constructed by `rdsService.createContact` SHALL include all of: `first_name`, `last_name`, `email`, `phone`, `s3_image_key`, `cognito_sub`, and `created_at` / `updated_at` timestamps, with values matching the input.

**Validates: Requirement 4.1**

---

### Property 7: Create Operation Rolls Back RDS Record on S3 Failure

For any valid contact submission where the S3 `PutObject` call fails after the RDS `INSERT` has succeeded, the contact controller SHALL issue a compensating RDS `DELETE` for the inserted `contact_id` before returning an error response, leaving the database in its pre-submission state.

**Validates: Requirement 4.5**

---

### Property 8: Update Operation Rolls Back New S3 Object on RDS Failure

For any contact update that includes a replacement image, where the RDS `UPDATE` fails after the new S3 object has been uploaded, the contact controller SHALL delete the newly uploaded S3 object and return an error response, leaving the existing Contact_Record and original S3 object unchanged.

**Validates: Requirement 12.8**

---

### Property 9: Every API Response Contains `status` and `message` Fields

For any HTTP request to any `/api/contacts` endpoint — regardless of whether the request is valid, invalid, authenticated, or unauthenticated — the JSON response body SHALL always contain a `status` field (value `"success"` or `"error"`) and a `message` field (non-empty string).

**Validates: Requirements 8.5, 8.6, 8.9**

---

### Property 10: Invalid or Missing Token Always Yields HTTP 401

For any request to a protected `/api/contacts` endpoint where the `Authorization` header is absent, malformed, expired, or signed with an incorrect key, the auth middleware SHALL respond with HTTP status 401 and `{ status: "error" }` without invoking the route handler.

**Validates: Requirements 8.11, 10.8, 10.9**

---

### Property 11: Cross-User Access Always Yields HTTP 403

For any authenticated request where the `sub` claim in the Access_Token does not match the `cognito_sub` stored in the target Contact_Record, the Application_Layer SHALL respond with HTTP status 403 and `{ status: "error" }`, regardless of which endpoint (GET, PUT, DELETE) is called.

**Validates: Requirements 8.12, 11.3, 12.3, 13.3**
