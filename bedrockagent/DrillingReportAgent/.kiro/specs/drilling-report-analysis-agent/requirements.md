# Requirements Document

## Introduction

The Drilling Report Analysis Agent is an Amazon Bedrock-based AI agent deployed on AWS AgentCore that ingests and analyzes Daily Drilling Reports (DDRs) from Permian Basin wells. The agent reasons across Non-Productive Time (NPT) patterns, correlates root causes across wells, and generates actionable lessons-learned reports to support pre-spud planning meetings. The goal is to reduce repeat NPT events by surfacing historical failure patterns and operational insights before a new well is spudded.

## Glossary

- **Agent**: The Amazon Bedrock Agent deployed on AWS AgentCore that orchestrates analysis and report generation.
- **DDR**: Daily Drilling Report — a structured document capturing drilling operations, depth progress, NPT events, mud properties, BHA configuration, and other operational data for a single day on a well.
- **NPT**: Non-Productive Time — time spent on a well where no progress toward the drilling objective is being made (e.g., stuck pipe, wellbore instability, equipment failure, waiting on weather).
- **Pre-Spud Meeting**: A planning meeting held before drilling operations begin on a new well, where lessons learned from offset wells are reviewed to improve the upcoming well program.
- **Offset Well**: A previously drilled well in the same area whose historical data is used for comparison and planning.
- **Knowledge Base**: An Amazon Bedrock Knowledge Base backed by a vector store containing indexed DDR documents.
- **Action Group**: A set of AWS Lambda functions registered to the Bedrock Agent that enable it to invoke specific analysis and report-generation capabilities.
- **NPT Category**: A classification of NPT events (e.g., Stuck Pipe, Lost Circulation, BHA Failure, Wellbore Instability, Waiting on Weather, Equipment Failure).
- **Lessons-Learned Report**: A structured document produced by the Agent summarizing NPT patterns, root causes, and recommended mitigation actions for a target well or formation.
- **Well_Ingestor**: The component responsible for loading DDR documents into the Knowledge Base.
- **NPT_Analyzer**: The component responsible for extracting, classifying, and aggregating NPT events from DDR data.
- **Report_Generator**: The component responsible for composing the final lessons-learned report.
- **AgentCore**: AWS AgentCore runtime environment (Amazon Bedrock AgentCore) that hosts and executes the Agent.

---

## Requirements

### Requirement 1: DDR Ingestion into Knowledge Base

**User Story:** As a drilling engineer, I want Daily Drilling Reports from Permian Basin wells to be ingested into a searchable knowledge base, so that the Agent can retrieve relevant historical data during analysis.

#### Acceptance Criteria

1. THE Well_Ingestor SHALL ingest a minimum of 75 DDR documents spanning 5 Permian Basin wells into the Amazon Bedrock Knowledge Base.
2. WHEN a DDR document is ingested, THE Well_Ingestor SHALL extract and preserve metadata including well name, well API number (as a 10-digit numeric string), report date (in ISO 8601 format), measured depth at end of day, and NPT hours.
3. WHEN a DDR document metadata field cannot be extracted, THE Well_Ingestor SHALL record the field value as "Unknown" and continue processing the document without discarding it.
4. WHEN ingestion of a DDR document fails, THE Well_Ingestor SHALL log the failure with the document identifier and reason, and continue ingesting the remaining documents.
5. IF the ingestion process itself encounters a system-level error, THE Well_Ingestor SHALL log an overall ingestion error event identifying the error type and affected batch.
6. THE Well_Ingestor SHALL chunk each DDR document into segments of no more than 1000 tokens with a 200-token overlap to preserve context boundaries.
7. WHEN all documents are ingested, THE Well_Ingestor SHALL produce an ingestion summary report stating the total documents processed, total documents succeeded, and total documents failed.
8. IF the ingestion summary report generation fails, THE Well_Ingestor SHALL log the summary generation failure without invalidating the completed ingestion.

---

### Requirement 2: NPT Event Extraction and Classification

**User Story:** As a drilling engineer, I want the Agent to identify and classify all NPT events from the ingested DDRs, so that I can understand the frequency and nature of non-productive time across wells.

#### Acceptance Criteria

1. WHEN the Agent is invoked to analyze NPT, THE NPT_Analyzer SHALL extract all DDR entries that contain either an explicit NPT designation or a recorded non-productive duration greater than 0 hours, and assign each event to exactly one NPT Category.
2. THE NPT_Analyzer SHALL recognize the following NPT Categories in priority order: Stuck Pipe, Lost Circulation, BHA Failure, Wellbore Instability, Waiting on Weather, and Equipment Failure.
3. IF an NPT event matches more than one NPT Category, THE NPT_Analyzer SHALL assign it to the first matching category in the defined priority order listed in criterion 2.
4. IF an NPT event does not match any defined NPT Category, THE NPT_Analyzer SHALL assign it to an "Other" category and include the original description verbatim.
5. THE NPT_Analyzer SHALL record for each extracted NPT event: the well name, report date, depth interval (measured depth start and end in feet), NPT Category, and duration in hours rounded to two decimal places.
6. IF a required field (well name, report date, depth interval, or duration) is absent from the DDR entry, THE NPT_Analyzer SHALL record that field as "Unknown" and retain the event in the extraction output.
7. WHEN NPT event extraction is complete, THE NPT_Analyzer SHALL aggregate NPT events by Category and by Well, producing a count and total hours (rounded to two decimal places) for each Category-Well combination.

---

### Requirement 3: Cross-Well NPT Pattern Reasoning

**User Story:** As a drilling engineer, I want the Agent to reason across multiple wells to identify recurring NPT patterns, so that I can understand systemic issues in the Permian Basin formation.

#### Acceptance Criteria

1. WHEN analyzing NPT patterns across wells, THE Agent SHALL identify NPT Categories that occur in 2 or more distinct wells and include each such category in the response explicitly labeled as a recurring pattern.
2. WHEN a recurring NPT pattern is identified, THE Agent SHALL list the depth intervals, formation tops, and operational phases (spud, drilling, casing, cementing) associated with each occurrence of that pattern across all wells.
3. WHEN recurring patterns are presented, THE Agent SHALL rank them by total NPT hours descending, so that the highest-impact issues are surfaced first.
4. IF two or more NPT events of the same Category occur within the same 500-foot measured depth interval across different wells, THE Agent SHALL include in its response the NPT Category, the depth range in feet, and the names of all affected wells, labeled as a depth-correlated hazard zone.
5. THE Agent SHALL include in the comparative summary: well name, total NPT hours, total feet drilled, and computed NPT rate (hours per 1000 feet drilled) for each of the 5 wells.
6. IF a well has zero total feet drilled, THE Agent SHALL display the NPT rate as "N/A" rather than performing the division.
7. IF no recurring NPT patterns are found across the analyzed wells, THE Agent SHALL explicitly state that no recurring patterns were identified rather than returning an empty response.

---

### Requirement 4: Lessons-Learned Report Generation

**User Story:** As a drilling engineer, I want the Agent to generate a structured lessons-learned report, so that I can present actionable insights in a pre-spud planning meeting.

#### Acceptance Criteria

1. WHEN a lessons-learned report is requested for a target well or formation, THE Report_Generator SHALL produce a report containing: an executive summary, an NPT pattern summary table, depth-correlated hazard zones, root cause observations, and recommended mitigation actions.
2. THE Report_Generator SHALL format the report in Markdown with clearly labeled sections, so that it can be rendered in standard documentation tools.
3. THE Report_Generator SHALL include an inline citation of the source DDR well identifier and report date for each recommended mitigation action in the report.
4. WHEN generating a report, THE Agent SHALL include an inline citation to the source DDR well identifier and date for each factual claim, and SHALL NOT include any claim that cannot be traced to retrieved DDR content.
5. WHEN the report generation request has been processing for 120 seconds without completion, THE Report_Generator SHALL return an error notice indicating a timeout and SHALL NOT return a partial report.
6. IF the number of DDR records retrieved for the requested target is fewer than 2, THE Report_Generator SHALL include a data-gap notice identifying the target requested, the number of records found, and the minimum records required, rather than generating a report with unsupported claims.

---

### Requirement 5: Pre-Spud Meeting Query Interface

**User Story:** As a drilling engineer, I want to query the Agent with natural language questions about offset well history, so that I can quickly retrieve specific insights during a pre-spud meeting.

#### Acceptance Criteria

1. WHEN a user submits a natural language query about NPT history or offset well performance, THE Agent SHALL respond within 30 seconds with an answer that cites the source well name and DDR document date for each piece of information provided.
2. THE Agent SHALL support queries that filter by well name, depth range, NPT Category, and date range applied simultaneously as AND conditions, so that results match all specified filters.
3. WHEN a query references a well name or NPT Category that does not exist in the Knowledge Base, THE Agent SHALL inform the user that no matching data was found and suggest up to 5 valid well names or categories closest in spelling to the query term.
4. THE Agent SHALL maintain conversational context across a minimum of 10 consecutive turns within a single session — defined as continuous interaction without a page reload or explicit session reset — so that entities and results referenced in prior turns can be referenced in subsequent turns without repetition.
5. WHEN a user requests a comparison between two or more wells, THE Agent SHALL present the comparison in a table with at minimum the following columns: well name, NPT Category, total NPT duration in hours, and depth range.
6. WHEN the Knowledge Base is unavailable at the time of a user query, THE Agent SHALL return an error response informing the user that the knowledge base is currently unavailable and the query cannot be completed.

---

### Requirement 6: Agent Deployment on AWS AgentCore

**User Story:** As a platform engineer, I want the Agent to be deployed on AWS AgentCore, so that it is accessible via a secure, managed endpoint with full AWS service integration.

#### Acceptance Criteria

1. THE Agent SHALL be deployed as an Amazon Bedrock Agent with at least one Action Group backed by AWS Lambda functions, and registered to an AgentCore runtime endpoint.
2. THE Agent SHALL use an AWS IAM role with least-privilege permissions scoped to: Amazon Bedrock Knowledge Base read access, AWS Lambda invocation, and Amazon S3 read access for DDR source documents.
3. IF the AgentCore endpoint receives a request that is missing valid AWS credentials (credentials failing IAM signature validation), is missing a valid API key (API key absent from the request header), or presents valid AWS credentials without a valid API key, THE Agent SHALL return an HTTP 401 Unauthorized response.
4. THE Agent SHALL be configurable to use Amazon Bedrock model IDs via environment variables, so that the underlying foundation model can be changed without redeployment.
5. IF the Amazon Bedrock model ID environment variable is absent or contains a value that is not a recognized Bedrock model identifier, THE Agent SHALL return an error response before any model invocation attempt and SHALL NOT proceed with the request.
6. WHEN the Agent encounters a downstream AWS service error (e.g., Lambda timeout, Knowledge Base retrieval failure), THE Agent SHALL return a response containing the failed component name as a string and a retryability indicator (true or false), and SHALL NOT return partial results alongside the error.
7. THE Agent SHALL emit to Amazon CloudWatch: invocation count (per minute), end-to-end request latency in milliseconds at p50, p90, and p99 percentiles (per minute), and error count per failed component (per minute).

---

### Requirement 7: Data Security and Compliance

**User Story:** As a platform engineer, I want all DDR data and agent interactions to be secured and auditable, so that sensitive operational data is protected and access is traceable.

#### Acceptance Criteria

1. THE Agent SHALL store all DDR source documents in an Amazon S3 bucket with server-side encryption using AWS KMS keys.
2. THE Knowledge Base SHALL use an encrypted vector store, with encryption managed by AWS KMS.
3. WHEN a user session is initiated, THE Agent SHALL log the session ID, caller identity (IAM principal ARN), and timestamp to AWS CloudTrail.
4. THE Agent SHALL enforce data residency by deploying all resources in a single AWS region defined in the deployment configuration, so that DDR data does not cross regional boundaries.
5. IF a DDR document contains well location coordinates AND the requesting user does not have an explicit allow permission via IAM policy to access sensitive well location data from the Agent resource, THE Agent SHALL exclude coordinates from any generated report output and include a notice in the report stating that location data was withheld.
6. IF AWS CloudTrail is unavailable when a user session is initiated, THE Agent SHALL reject the session initiation and return an error response indicating that the audit logging service is unavailable.
7. IF the IAM authorization check for well location coordinate access cannot complete due to a service error, THE Agent SHALL exclude coordinates from the report output and include a notice stating that location data was withheld due to an authorization check failure.
