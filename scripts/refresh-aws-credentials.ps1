#!/usr/bin/env pwsh
# ============================================================
# Refresh AWS Credentials for Isengard Account
# ============================================================
# Usage: pwsh scripts/refresh-aws-credentials.ps1
#
# Attempts to use 'ada' (Amazon internal tool) first.
# Falls back to guided manual Isengard refresh.
# ============================================================

$ACCOUNT_ID = "052644581771"
$ROLE       = "Admin"
$REGION     = "us-east-1"
$CRED_FILE  = "$env:USERPROFILE\.aws\credentials"

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host " AWS Credential Refresh - Isengard Account " -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host " Account : $ACCOUNT_ID"
Write-Host " Role    : $ROLE"
Write-Host " Region  : $REGION"
Write-Host ""

# Try ada first
$adaAvailable = Get-Command ada -ErrorAction SilentlyContinue
if ($adaAvailable) {
    Write-Host "Found 'ada'. Refreshing automatically..." -ForegroundColor Green
    ada credentials update --account=$ACCOUNT_ID --provider=isengard --role=$ROLE --once
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ada failed. Falling back to manual refresh." -ForegroundColor Yellow
        $adaAvailable = $null
    }
}

if (-not $adaAvailable) {
    Write-Host "MANUAL REFRESH STEPS:" -ForegroundColor Yellow
    Write-Host "1. Open https://isengard.amazon.com" -ForegroundColor White
    Write-Host "2. Find account $ACCOUNT_ID" -ForegroundColor White
    Write-Host "3. Click 'CLI Credentials' and copy the 3 values" -ForegroundColor White
    Write-Host ""

    $keyId  = Read-Host "Paste AWS_ACCESS_KEY_ID"
    $secret = Read-Host "Paste AWS_SECRET_ACCESS_KEY"
    $token  = Read-Host "Paste AWS_SESSION_TOKEN"

    # Write directly to file to avoid line-break corruption from aws configure set
    # (special chars like + and = in secrets/tokens can cause broken lines)
    Write-Host ""
    Write-Host "Writing credentials to $CRED_FILE ..." -ForegroundColor Cyan

    $credContent = "[default]`naws_access_key_id = $keyId`naws_secret_access_key = $secret`naws_session_token = $token`n"
    [System.IO.File]::WriteAllText($CRED_FILE, $credContent)

    # Set region separately via config (safe - no special chars)
    aws configure set region $REGION

    # Verify file integrity - check for broken lines
    Write-Host "Checking file integrity..." -ForegroundColor Cyan
    $lines = Get-Content $CRED_FILE
    $broken = $false
    foreach ($line in $lines) {
        if ($line -notmatch '^\[' -and $line -notmatch '^aws_' -and $line -ne '') {
            Write-Host "WARNING: Possible broken line detected: $line" -ForegroundColor Red
            $broken = $true
        }
    }
    if (-not $broken) {
        Write-Host "File integrity OK." -ForegroundColor Green
    } else {
        Write-Host "Credential file may be corrupted. Please re-run and re-paste values." -ForegroundColor Red
        exit 1
    }
}

# Final verification
Write-Host ""
Write-Host "Verifying credentials with AWS..." -ForegroundColor Cyan
$result = aws sts get-caller-identity 2>&1
if ($LASTEXITCODE -eq 0) {
    Write-Host $result -ForegroundColor Green
    Write-Host ""
    Write-Host "AWS credentials are valid and ready!" -ForegroundColor Green
} else {
    Write-Host "Verification failed: $result" -ForegroundColor Red
    exit 1
}
