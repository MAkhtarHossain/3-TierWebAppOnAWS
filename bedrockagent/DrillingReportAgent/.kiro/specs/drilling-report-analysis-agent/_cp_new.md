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

