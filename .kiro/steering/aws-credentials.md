---
inclusion: always
---

# AWS Credentials Management

## Isengard Account
- Account ID: 052644581771
- Region: us-east-1
- Role: Admin

## Credential Refresh Rule
Isengard temporary credentials expire every ~1 hour.

**Before running any AWS CLI command**, check if credentials are valid:
```
aws sts get-caller-identity
```

If credentials are expired (error contains "ExpiredToken" or "InvalidClientToken"):
1. Tell the user: **"Refresh AWS Credentials"**
2. Do NOT attempt to run AWS commands until the user confirms credentials are refreshed
3. The user can refresh using the "Refresh AWS Credentials" hook in the Kiro Agent Hooks panel

## Refresh Script
Location: `scripts/refresh-aws-credentials.ps1`
Run with: `pwsh scripts/refresh-aws-credentials.ps1`
