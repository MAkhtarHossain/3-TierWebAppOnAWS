# Design Document

## Drilling Report Analysis Agent

---

## Overview

The Drilling Report Analysis Agent is an AI-powered system that ingests Daily Drilling Reports (DDRs) from Permian Basin wells, identifies Non-Productive Time (NPT) patterns, and generates actionable lessons-learned reports to support pre-spud planning. It is built on Amazon Bedrock Agents with Action Groups backed by AWS Lambda, deployed on the AWS AgentCore Runtime, and retrieves historical DDR context through an Amazon Bedrock Knowledge Base backed by an Amazon OpenSearch Serverless vector store.

### Design Goals

- Surface recurring NPT patterns across 5 Permian Basin wells (75+ DDR documents) to reduce repeat failures on new wells.
- Provide a natural-language query interface suitable for real-time pre-spud meeting use, with response time under 30 seconds.
- Ensure all DDR data remains in a single AWS region and is encrypted at rest with AWS KMS.
- Keep the underlying foundation model configurable via environment variable — no redeployment required for model changes.
- Emit structured CloudWatch metrics for operational monitoring (invocation count, latency percentiles, per-component error counts).

### Key Design Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Agent framework | Amazon Bedrock Agents | Native AWS integration; Action Groups map cleanly to the three-component design |
| Runtime | AWS AgentCore Runtime | Managed containerized runtime with built-in auth, VPC, and scaling |
| Knowledge Base backing store | Amazon OpenSearch Serverless | Fully managed, serverless, KMS-encrypted vector search |
| Embedding model | `amazon.titan-embed-text-v2:0` | High-quality embeddings; supported for metadata filtering in Bedrock KB |
| Foundation model (default) | `anthropic.claude-3-5-sonnet-20241022-v2:0` | Strong long-document reasoning; configurable via `BEDROCK_MODEL_ID` env var |
| Chunking | Fixed-size, 1000 tokens / 200-token overlap | Matches Requirement 1.6; preserves DDR day-boundary context |
| Infrastructure-as-Code | AWS CloudFormation | Declarative; native support for Bedrock, AgentCore, KMS, CloudTrail resources |

---

## Architecture

The system is composed of four layers: ingestion, storage, agent orchestration, and the client interface.

```mermaid
flowchart TD
    subgraph Ingestion["Ingestion Layer"]
        S3[(S3 DDR Bucket\nKMS-encrypted)]
        WI[Well_Ingestor\nLambda]
    end

    subgraph KB["Knowledge Layer"]
        BKB[Amazon Bedrock\nKnowledge Base]
        OSS[(OpenSearch Serverless\nVector Store\nKMS-encrypted)]
        BKB --> OSS
    end

    subgraph Agent["Agent Layer (AgentCore Runtime)"]
        ACR[AgentCore Runtime\nContainer - ARM64]
        BA[Amazon Bedrock Agent\norchestrator]
        AG1[Action Group:\nDDRIngestion]
        AG2[Action Group:\nNPTAnalysis]
        AG3[Action Group:\nReportGeneration]
        ACR --> BA
        BA --> AG1
        BA --> AG2
        BA --> AG3
    end

    subgraph Lambda["Lambda Functions"]
        L1[ingestor_handler]
        L2[npt_analyzer_handler]
        L3[report_generator_handler]
    end

    subgraph Observability
        CW[CloudWatch\nMetrics + Logs]
        CT[CloudTrail\nAudit Logs]
    end

    S3 -->|StartIngestionJob| BKB
    WI -->|Triggers ingestion| BKB
    WI --> S3

    AG1 --> L1
    AG2 --> L2
    AG3 --> L3

    L2 -->|RetrieveAndGenerate| BKB
    L3 -->|RetrieveAndGenerate| BKB

    BA --> CW
    L1 --> CW
    L2 --> CW
    L3 --> CW
    ACR --> CT

    Client([Drilling Engineer\n/ Pre-spud Meeting]) --> ACR
```

### Request Flow

1. **Query arrives** at the AgentCore Runtime `/invocations` endpoint (HTTP POST, IAM SigV4 + API key).
2. The AgentCore Runtime forwards the request to the **Amazon Bedrock Agent** orchestrator.
3. The orchestrator **retrieves context** from the Bedrock Knowledge Base using hybrid semantic + metadata-filtered search.
4. Based on the user's intent, the orchestrator invokes one or more **Action Group Lambda functions**:
   - `ingestor_handler` for ingestion status queries
   - `npt_analyzer_handler` for NPT extraction and cross-well analysis
   - `report_generator_handler` for lessons-learned report generation
5. Results are merged by the orchestrator, citations are attached, and the response is returned to the caller.
6. Metrics are emitted to **CloudWatch** at each step; session initiation events are sent to **CloudTrail**.

---

## Components and Interfaces

### 3.1 Well_Ingestor

**Responsibility:** Load DDR source documents from S3 into the Bedrock Knowledge Base and produce an ingestion summary report.

**Trigger:** Invoked as a Lambda function directly (e.g., via EventBridge schedule or manual invocation) and optionally exposed through the `DDRIngestion` Action Group for status queries.

**Interface — Action Group schema (function detail):**

```yaml
name: ingestDDRDocuments
description: Triggers or checks the status of DDR document ingestion into the Knowledge Base.
parameters:
  - name: action
    type: string
    required: true
    description: "One of: trigger | status"
  - name: batchId
    type: string
    required: false
    description: Batch identifier for status lookup.
```

**Internal logic:**

1. List objects in the configured S3 prefix (DDR source bucket).
2. For each document, extract metadata (well name, API number, report date, measured depth, NPT hours) using a metadata extraction utility. If a field is unextractable, record `"Unknown"`.
3. Write a companion `.metadata.json` file alongside each DDR object in S3 (Bedrock KB metadata file convention).
4. Call `StartIngestionJob` on the Bedrock Knowledge Base data source to trigger vector indexing.
5. Poll `GetIngestionJob` until terminal state (`COMPLETE` or `FAILED`).
6. On per-document failures, log `{ documentId, reason }` and continue.
7. Emit ingestion summary: `{ totalProcessed, totalSucceeded, totalFailed }` to CloudWatch and return as function output.

**Error handling:**
- System-level S3 or Bedrock API errors are caught, logged with error type and batch ID, and re-raised so the caller receives a clear failure signal.
- Summary generation failures are logged but do not invalidate the completed ingestion (the function returns the best-available partial summary).

---

### 3.2 NPT_Analyzer

**Responsibility:** Extract NPT events from retrieved DDR text, classify them into the defined categories, aggregate by well and category, and perform cross-well pattern analysis.

**Trigger:** Invoked by the Bedrock Agent orchestrator via the `NPTAnalysis` Action Group.

**Interface — Action Group schema (function detail):**

```yaml
name: extractAndAnalyzeNPT
description: Extracts NPT events from retrieved DDR content and performs cross-well analysis.
parameters:
  - name: wellNames
    type: array
    required: false
    description: Filter to specific well names. If omitted, analyzes all wells.
  - name: depthRangeStart
    type: number
    required: false
    description: Minimum measured depth in feet.
  - name: depthRangeEnd
    type: number
    required: false
    description: Maximum measured depth in feet.
  - name: dateRangeStart
    type: string
    required: false
    description: ISO 8601 start date for filtering DDR entries.
  - name: dateRangeEnd
    type: string
    required: false
    description: ISO 8601 end date for filtering DDR entries.
  - name: nptCategories
    type: array
    required: false
    description: Filter to specific NPT categories.
```

**NPT Category Priority Order (from Requirement 2.2):**

| Priority | Category |
|---|---|
| 1 | Stuck Pipe |
| 2 | Lost Circulation |
| 3 | BHA Failure |
| 4 | Wellbore Instability |
| 5 | Waiting on Weather |
| 6 | Equipment Failure |
| 7 | Other (fallback) |

**Classification algorithm:**

```
for each DDR entry with NPT hours > 0 or explicit NPT flag:
    assigned_category = None
    for category in PRIORITY_ORDER:
        if category_keywords_match(entry.description, category):
            assigned_category = category
            break
    if assigned_category is None:
        assigned_category = "Other"
        event.originalDescription = entry.description
```

**Cross-well pattern detection:**

- A category is a *recurring pattern* if it appears in ≥ 2 distinct wells.
- A *depth-correlated hazard zone* exists when ≥ 2 events of the same category fall within the same 500-foot depth window across different wells.
- Patterns are ranked by total NPT hours descending.
- Per-well summary includes: well name, total NPT hours, total feet drilled, NPT rate (hours / 1000 ft). If total feet drilled = 0, NPT rate is displayed as `"N/A"`.

**Output schema:**

```json
{
  "nptEvents": [
    {
      "wellName": "string",
      "reportDate": "ISO-8601",
      "depthStart": "number | \"Unknown\"",
      "depthEnd": "number | \"Unknown\"",
      "nptCategory": "string",
      "durationHours": "number (2 dp) | \"Unknown\"",
      "originalDescription": "string (only for Other category)"
    }
  ],
  "aggregation": [
    {
      "nptCategory": "string",
      "wellName": "string",
      "eventCount": "number",
      "totalHours": "number (2 dp)"
    }
  ],
  "recurringPatterns": [
    {
      "nptCategory": "string",
      "affectedWells": ["string"],
      "totalHours": "number",
      "depthIntervals": ["string"],
      "formationTops": ["string"],
      "operationalPhases": ["string"]
    }
  ],
  "depthCorrelatedHazardZones": [
    {
      "nptCategory": "string",
      "depthRangeStart": "number",
      "depthRangeEnd": "number",
      "affectedWells": ["string"]
    }
  ],
  "wellSummaries": [
    {
      "wellName": "string",
      "totalNptHours": "number",
      "totalFeetDrilled": "number",
      "nptRatePer1000Ft": "number | \"N/A\""
    }
  ],
  "noRecurringPatternsFound": "boolean"
}
```

---

### 3.3 Report_Generator

**Responsibility:** Compose a structured, Markdown-formatted lessons-learned report with inline DDR citations for each factual claim.

**Trigger:** Invoked by the Bedrock Agent orchestrator via the `ReportGeneration` Action Group.

**Interface — Action Group schema (function detail):**

```yaml
name: generateLessonsLearnedReport
description: Generates a structured lessons-learned Markdown report for a target well or formation.
parameters:
  - name: targetWellOrFormation
    type: string
    required: true
    description: The well name or formation name for which the report is generated.
  - name: offsetWells
    type: array
    required: false
    description: Explicit list of offset well names to include. Defaults to all available wells.
  - name: timeoutSeconds
    type: number
    required: false
    description: Maximum seconds to wait before returning a timeout error (default 120).
```

**Report structure (Markdown sections):**

```markdown
# Lessons-Learned Report: {target}
Generated: {ISO-8601 timestamp}

## 1. Executive Summary
## 2. NPT Pattern Summary Table
## 3. Depth-Correlated Hazard Zones
## 4. Root Cause Observations
## 5. Recommended Mitigation Actions
```

**Constraints:**
- Each factual claim includes an inline citation: `[Well_Name, YYYY-MM-DD]`.
- Each recommended mitigation action cites the source DDR well identifier and date.
- No claim may appear in the report unless it can be traced to retrieved DDR content (grounding enforcement).
- If fewer than 2 DDR records are found for the requested target, returns a `data-gap notice` instead of a report:  
  `"Data gap: only {N} record(s) found for '{target}'. Minimum 2 required for report generation."`
- Hard timeout at 120 seconds: returns an error notice `"Report generation timed out after 120 seconds."` with no partial report.

---

### 3.4 AgentCore Runtime Container

**Responsibility:** Host the Bedrock Agent invocation logic in a containerized process exposed via the AgentCore Runtime protocol.

**Protocol contract:**
- `POST /invocations` — accepts agent query payload, returns streamed or synchronous response.
- `GET /ping` — health check endpoint; returns HTTP 200 when ready.
- Container base architecture: ARM64 (required by AgentCore Runtime).
- Port: 8080.

**Authentication (Requirement 6.3):**
The AgentCore endpoint enforces a two-factor check before forwarding to the Bedrock Agent:

| Condition | Response |
|---|---|
| Missing or invalid AWS credentials (IAM SigV4) | HTTP 401 Unauthorized |
| Missing API key in request header | HTTP 401 Unauthorized |
| Valid AWS credentials but missing API key | HTTP 401 Unauthorized |

---

### 3.5 Amazon Bedrock Knowledge Base

**Configuration:**

| Parameter | Value |
|---|---|
| Data source | S3 bucket (DDR source documents) |
| Embedding model | `amazon.titan-embed-text-v2:0` |
| Vector store | Amazon OpenSearch Serverless |
| Chunking strategy | Fixed-size |
| Max tokens per chunk | 1000 |
| Token overlap | 200 |
| Metadata fields | `wellName`, `wellApiNumber`, `reportDate`, `measuredDepthEndOfDay`, `nptHours` |

Metadata-based filtering (via `RetrieveAndGenerate` API `filter` parameter) enables the NPT_Analyzer and Report_Generator to scope retrieval to specific wells, date ranges, and depth intervals without semantic drift.

---

## Data Models

### 4.1 DDR Document Metadata

Stored as an S3 companion file (`{document_key}.metadata.json`) and indexed by the Bedrock Knowledge Base:

```json
{
  "metadataAttributes": {
    "wellName": "string",
    "wellApiNumber": "string (10-digit numeric)",
    "reportDate": "string (ISO 8601, e.g. 2024-03-15)",
    "measuredDepthEndOfDay": "number | \"Unknown\"",
    "nptHours": "number | \"Unknown\""
  }
}
```

Field constraints:
- `wellApiNumber`: exactly 10 numeric digits; set to `"Unknown"` if unextractable.
- `reportDate`: ISO 8601 date string (`YYYY-MM-DD`); set to `"Unknown"` if unextractable.
- `nptHours`: non-negative float; set to `"Unknown"` if unextractable.

### 4.2 NPT Event Record

Represents a single extracted NPT event as processed by the NPT_Analyzer:

```python
@dataclass
class NPTEvent:
    well_name: str               # "Unknown" if absent
    report_date: str             # ISO 8601 or "Unknown"
    depth_start: float | str     # feet or "Unknown"
    depth_end: float | str       # feet or "Unknown"
    npt_category: str            # one of the 7 categories
    duration_hours: float | str  # rounded to 2 dp, or "Unknown"
    original_description: str | None  # populated only for "Other" category
```

### 4.3 Ingestion Summary

Returned by Well_Ingestor at completion:

```python
@dataclass
class IngestionSummary:
    batch_id: str
    total_processed: int
    total_succeeded: int
    total_failed: int
    failed_documents: list[dict]   # [{documentId, reason}]
    timestamp: str                 # ISO 8601
```

### 4.4 Report Generation Request / Response

```python
@dataclass
class ReportRequest:
    target_well_or_formation: str
    offset_wells: list[str] | None
    timeout_seconds: int = 120

@dataclass
class ReportResponse:
    success: bool
    report_markdown: str | None      # None on failure
    error_message: str | None        # None on success
    data_gap_notice: str | None      # populated when record count < 2
    timed_out: bool = False
```

### 4.5 Agent Error Response

Returned by any component on downstream AWS service failure (Requirement 6.6):

```python
@dataclass
class AgentErrorResponse:
    failed_component: str      # e.g. "NPT_Analyzer", "KnowledgeBase", "ReportGenerator"
    retryable: bool
    error_message: str
```

No partial results are included alongside an error response.

### 4.6 CloudWatch Metric Schema

Emitted per invocation using `boto3` `put_metric_data`:

| Metric Name | Unit | Dimensions | Description |
|---|---|---|---|
| `AgentInvocationCount` | Count | `AgentName` | Incremented per request |
| `AgentLatencyP50` | Milliseconds | `AgentName` | p50 end-to-end latency |
| `AgentLatencyP90` | Milliseconds | `AgentName` | p90 end-to-end latency |
| `AgentLatencyP99` | Milliseconds | `AgentName` | p99 end-to-end latency |
| `ComponentErrorCount` | Count | `AgentName`, `Component` | Per failed component |

Metrics are emitted under the CloudWatch namespace `DrillingReportAgent`.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Metadata extraction correctness and defaulting

*For any* DDR document with any combination of present and absent metadata fields, the Well_Ingestor SHALL correctly extract and preserve the values of all present fields unchanged, and SHALL record each unextractable or absent field as exactly the string `"Unknown"`. No present field value may be silently altered, and no absent field may cause the document to be discarded.

**Validates: Requirements 1.2, 1.3**

---

### Property 2: Batch ingestion fault tolerance

*For any* batch of DDR documents where a random subset of individual document ingestions fail, the Well_Ingestor SHALL continue processing all remaining documents, log each failure with the document identifier and failure reason, and include every failure in the final summary. No document outside the failing subset may be skipped.

**Validates: Requirements 1.4**

---

### Property 3: Ingestion summary arithmetic correctness

*For any* completed ingestion run with a known set of successful and failed document outcomes, the ingestion summary SHALL satisfy: `totalProcessed = totalSucceeded + totalFailed`, and each count SHALL equal the actual number of documents in that outcome category. The summary may not over-count or under-count any outcome.

**Validates: Requirements 1.7**

---

### Property 4: NPT event assignment completeness

*For any* DDR entry with a non-productive duration greater than 0 hours or an explicit NPT designation, the NPT_Analyzer SHALL assign it to exactly one NPT category (one of the 6 defined categories or `"Other"`). No such event may be left unclassified, and no event may be assigned to more than one category.

**Validates: Requirements 2.1, 2.2**

---

### Property 5: NPT category priority ordering

*For any* NPT event description that contains keywords matching two or more defined NPT categories simultaneously, the NPT_Analyzer SHALL assign the event to the category with the lowest priority index in the defined order (Stuck Pipe=1 through Equipment Failure=6). The assignment must be deterministic and must not depend on the order in which matching keywords appear within the description.

**Validates: Requirements 2.2, 2.3**

---

### Property 6: NPT "Other" fallback with verbatim preservation

*For any* NPT event description that does not match any keyword set for the 6 defined categories, the NPT_Analyzer SHALL assign the category `"Other"` and SHALL record the `originalDescription` field with the exact verbatim content of the input description — no truncation, normalization, or substitution permitted.

**Validates: Requirements 2.4**

---

### Property 7: NPT event field completeness and defaulting

*For any* extracted NPT event, all five required output fields (well name, report date, depth start, depth end, duration hours) SHALL be present in the output record. For each required field that is absent from the source DDR entry, the output SHALL record exactly the string `"Unknown"`. Fields present in the source SHALL retain their extracted values.

**Validates: Requirements 2.5, 2.6**

---

### Property 8: NPT aggregation arithmetic correctness

*For any* set of extracted NPT events, the aggregated `totalHours` for each (NPT Category, Well Name) combination SHALL equal the arithmetic sum of `duration_hours` across all events in that combination, rounded to exactly two decimal places. The event `count` SHALL equal the cardinality of events in that combination.

**Validates: Requirements 2.7**

---

### Property 9: Recurring pattern threshold

*For any* collection of NPT events spanning multiple wells, the recurring-patterns output list SHALL contain a category if and only if that category appears in 2 or more distinct wells. Categories present in exactly 1 well SHALL NOT appear in the list. When no category meets the threshold, the `noRecurringPatternsFound` flag SHALL be `true` and the list SHALL be empty.

**Validates: Requirements 3.1, 3.7**

---

### Property 10: Recurring pattern metadata completeness

*For any* identified recurring NPT pattern, the pattern record SHALL include the associated depth intervals, formation tops, and operational phases for each occurrence across all affected wells. No recurring pattern entry may omit these fields.

**Validates: Requirements 3.2**

---

### Property 11: Recurring pattern ranking by total NPT hours

*For any* list of two or more recurring NPT patterns, the patterns SHALL appear in descending order of total NPT hours. For any adjacent pair in the output list, the pattern at index `i` SHALL have total NPT hours greater than or equal to the pattern at index `i+1`. No pair may violate this ordering.

**Validates: Requirements 3.3**

---

### Property 12: Depth-correlated hazard zone detection

*For any* pair of NPT events sharing the same category from two different wells, if the distance between their measured depth intervals falls within a 500-foot window, the system SHALL produce a depth-correlated hazard zone entry naming both wells, the category, and the depth range. Conversely, for any such pair with depth separation exceeding 500 feet, no hazard zone entry for that pair may appear. No false negatives or false positives are permitted at the 500-foot boundary.

**Validates: Requirements 3.4**

---

### Property 13: NPT rate computation and zero-division guard

*For any* well with total feet drilled greater than zero, the computed NPT rate SHALL equal `round((totalNptHours / totalFeetDrilled) * 1000, 2)`. For any well with total feet drilled equal to zero, the NPT rate field SHALL contain exactly the string `"N/A"` and no division operation may be performed.

**Validates: Requirements 3.5, 3.6**

---

### Property 14: Report structural completeness

*For any* valid report generation request where 2 or more DDR records are retrieved, the generated Markdown report SHALL contain all five required section headers: Executive Summary, NPT Pattern Summary Table, Depth-Correlated Hazard Zones, Root Cause Observations, and Recommended Mitigation Actions. No required section may be absent from the output.

**Validates: Requirements 4.1, 4.2**

---

### Property 15: Report citation completeness

*For any* generated lessons-learned report, every factual claim and every recommended mitigation action appearing in the report body SHALL contain an inline citation in the form `[WellName, YYYY-MM-DD]` referencing the source DDR. No factual claim that cannot be traced to a retrieved DDR document may appear in the report.

**Validates: Requirements 4.3, 4.4**

---

### Property 16: Data gap notice on insufficient records

*For any* report generation request where the number of retrieved DDR records for the requested target is 0 or 1, the Report_Generator SHALL return a data-gap notice — not a report — and the notice SHALL identify the target requested, the number of records found, and the minimum records required (2). The `report_markdown` field SHALL be `None` in all such cases.

**Validates: Requirements 4.6**

---

### Property 17: Query filter AND semantics

*For any* query that specifies two or more filter parameters (well name, depth range, NPT category, date range) simultaneously, every result in the response SHALL satisfy ALL specified filter conditions. No result that fails any single filter condition may appear in the response.

**Validates: Requirements 5.2**

---

### Property 18: Unknown entity suggestion bound

*For any* query that references a well name or NPT category not present in the Knowledge Base, the system SHALL return zero results for that entity AND the suggestion list SHALL contain between 0 and 5 entries (inclusive) representing valid alternatives closest in spelling. The list may never contain more than 5 entries.

**Validates: Requirements 5.3**

---

### Property 19: Comparison table required columns

*For any* agent response to a well-comparison query, the output table SHALL contain at minimum the four required column headers: well name, NPT Category, total NPT duration in hours, and depth range. No comparison response may omit any of these columns.

**Validates: Requirements 5.5**

---

### Property 20: HTTP 401 for all invalid authentication combinations

*For any* request to the AgentCore endpoint that (a) is missing valid AWS credentials, (b) contains invalid AWS credentials, (c) is missing the API key header, or (d) presents valid AWS credentials without a valid API key, the system SHALL return HTTP 401 Unauthorized. No non-401 response may be returned for any of these invalid authentication states.

**Validates: Requirements 6.3**

---

### Property 21: Model ID environment variable guard

*For any* agent invocation where the `BEDROCK_MODEL_ID` environment variable is absent, empty, or set to a value that is not a recognized Amazon Bedrock model identifier, the system SHALL return an error response before any Bedrock model invocation is attempted. No Bedrock model API call may be made when the model ID is invalid.

**Validates: Requirements 6.4, 6.5**

---

### Property 22: Error response atomicity

*For any* downstream AWS service failure in any component (Well_Ingestor, NPT_Analyzer, Report_Generator, Knowledge Base), the response SHALL contain exactly the `failedComponent` string and a `retryable` boolean, and SHALL NOT include any partial result data alongside the error. No partial results may appear in an error response.

**Validates: Requirements 6.6**

---

### Property 23: Well location coordinate exclusion under all access-denied conditions

*For any* generated report output where the requesting user either (a) does not have an explicit IAM `Allow` permission for well location coordinate access, or (b) the IAM authorization check itself fails with a service error, the report SHALL contain no well location coordinates and SHALL include a coordinate-withholding notice. This property must hold regardless of whether the denial originates from a permission check result or a check-execution failure.

**Validates: Requirements 7.5, 7.7**



## Error Handling

### Taxonomy of Failure Modes

| Failure | Component | Behavior | Retryable |
|---|---|---|---|
| S3 read error during ingestion | Well_Ingestor | Log batch error; continue with remaining documents | Yes |
| Per-document ingestion failure | Well_Ingestor | Log `{documentId, reason}`; continue | Yes |
| Summary generation failure | Well_Ingestor | Log failure; return best-available partial summary | No |
| Knowledge Base retrieval unavailable | NPT_Analyzer / Report_Generator | Return `AgentErrorResponse{failedComponent="KnowledgeBase", retryable=true}` | Yes |
| Lambda timeout | Any Lambda | Return `AgentErrorResponse{retryable=true}` | Yes |
| Bedrock model invocation error | Agent orchestrator | Return `AgentErrorResponse{failedComponent="BedrockModel", retryable=true}` | Yes |
| Invalid model ID (`BEDROCK_MODEL_ID`) | Agent orchestrator | Return error before invocation; no partial result | No |
| Report generation timeout (120 s) | Report_Generator | Return timeout notice; no partial report | No |
| Insufficient DDR records (< 2) | Report_Generator | Return data-gap notice; no partial report | No |
| CloudTrail unavailable at session start | AgentCore Runtime | Reject session; return audit-logging-unavailable error | No |
| IAM auth check failure (location coords) | Report_Generator | Exclude coordinates; add withholding notice | No |
| Missing/invalid credentials or API key | AgentCore Runtime | HTTP 401 Unauthorized | No |

### Retry and Circuit-Breaker Strategy

- Lambda functions use **exponential back-off with jitter** for Bedrock KB `RetrieveAndGenerate` calls (max 3 retries, base delay 500 ms).
- The Agent orchestrator does not retry on model errors beyond one automatic Bedrock retry; it returns an error response to keep end-to-end latency within the 30-second query SLA.
- Report generation timeout is enforced using a `concurrent.futures.ThreadPoolExecutor` with a `timeout=120` on the `Future.result()` call.

---

## Testing Strategy

### Approach

The testing strategy uses a **dual-layer** approach:

1. **Unit tests** — verify specific behaviors with concrete examples and edge cases using mocks for all AWS services.
2. **Property-based tests** — verify universal correctness properties across randomly generated inputs using [Hypothesis](https://hypothesis.readthedocs.io/en/latest/) (Python PBT library, minimum 100 iterations per property).

Both layers are run in CI without requiring live AWS resources.

### Unit Tests

Targeted at specific scenarios and integration edge cases:

- Ingestion with a mix of valid and malformed DDR documents (metadata extraction fallback to `"Unknown"`).
- NPT classification with overlapping keyword matches (priority ordering verified with specific examples).
- Report generation with exactly 1 DDR record (data-gap notice path).
- Report generation timeout path (mocked sleep/timer).
- CloudTrail-unavailable rejection path.
- HTTP 401 paths: missing credentials, missing API key, valid credentials + missing API key.
- Model ID environment variable: absent, empty string, nonsense string, valid ID.

### Property-Based Tests (Hypothesis)

Each property-based test is tagged with the corresponding design property.

```python
# Tag format: Feature: drilling-report-analysis-agent, Property {N}: {property_text}
```

| Test | Property | Strategy |
|---|---|---|
| Metadata field defaulting | Property 1 | Generate DDR dicts with random subsets of fields missing; verify missing→"Unknown", present→unchanged |
| NPT category completeness | Property 2 | Generate arbitrary NPT event descriptions; verify every event gets exactly one category |
| Priority ordering | Property 3 | Generate descriptions matching multiple category keyword sets; verify first-in-priority wins |
| Aggregation correctness | Property 4 | Generate random event lists; verify per-(category, well) sum matches manual sum |
| Recurring pattern threshold | Property 5 | Generate event sets with controlled well-count per category; verify inclusion/exclusion |
| Depth-hazard zone detection | Property 6 | Generate event pairs within and outside 500-ft windows; verify no false negatives |
| NPT rate computation | Property 7 | Generate random (nptHours, feetDrilled) pairs; verify formula and N/A guard |
| Report citation completeness | Property 8 | Generate mock retrieved DDR sets; verify every claim in rendered Markdown has a `[Well, Date]` citation |
| Query filter AND semantics | Property 9 | Generate random filter combinations and event lists; verify all returned results satisfy every filter |
| Unknown entity suggestions | Property 10 | Generate random well-name queries not in KB; verify ≤5 suggestions returned |
| Error response atomicity | Property 11 | Simulate random component failures; verify response has required fields and no partial data |
| Model ID guard | Property 12 | Generate random non-model-ID strings; verify error before invocation |
| Coordinate exclusion | Property 13 | Generate reports with coordinates; simulate unauthorized/error IAM state; verify no coordinates in output |

**Configuration:**

```python
settings = settings(
    max_examples=200,   # minimum 100 as required; 200 for safety margin
    deriving_using=hypothesis.strategies,
)
```

### Integration Tests

Run against a real (sandbox) AWS environment — not in main CI:

- End-to-end DDR ingestion into a test Bedrock Knowledge Base (≥5 documents, 1 well).
- `RetrieveAndGenerate` call with metadata filter (verify results respect well name filter).
- CloudWatch metric emission (verify metric data points are present after invocation).
- AgentCore Runtime health check (`GET /ping` returns 200).

### Smoke Tests

Run at deployment time:

- Verify KMS key exists and is in `Enabled` state.
- Verify CloudTrail trail is active and logging.
- Verify `BEDROCK_MODEL_ID` environment variable is set and non-empty on the Lambda functions.
- Verify OpenSearch Serverless collection status is `ACTIVE`.
