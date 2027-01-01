# Only the temporary copy of this file is called by the hook. No module lookup.
param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference = 'Stop'
$case = $env:DRY_CASE
if ($File -cne $env:DRY_FILE -or !(Test-Path -LiteralPath $File -PathType Leaf)) {
    throw 'Unexpected fixture path'
}

function Confirm-FixtureRequest([hashtable]$Request) {
    $expected = @{
        Endpoint = 'https://fixture.invalid'
        CodeSigningAccountName = 'fictional-lab'
        CertificateProfileName = 'paper-only'
        Files = $File
        FileDigest = 'SHA256'
        TimestampDigest = 'SHA256'
    }
    foreach ($key in $expected.Keys) {
        if ($Request[$key] -cne $expected[$key]) { throw "Wrong request field $key" }
    }
    if (!$Request.TimestampRfc3161) { throw 'Missing timestamp request' }
    foreach ($kind in 'Environment', 'WorkloadIdentity', 'ManagedIdentity', 'SharedTokenCache',
        'VisualStudio', 'VisualStudioCode', 'AzurePowerShell', 'AzureDeveloperCli', 'InteractiveBrowser') {
        if ($Request["Exclude${kind}Credential"] -ne $true) { throw "Missing exclusion for $kind" }
    }
    if ($case -eq 'failure') { throw 'Fixture refused the request' }
    Write-Host 'mock request accepted'
}

function Get-FixtureSignature([string]$LiteralPath) {
    if ($LiteralPath -cne $env:DRY_FILE) { throw 'Checked the wrong fixture' }
    $certificate = [pscustomobject]@{ Subject = 'CN=Paper Workshop, O=Fiction' }
    $certificate | Add-Member -MemberType ScriptMethod -Name GetNameInfo -Value {
        param($kind, $issuer)
        if ($kind -ne 'SimpleName' -or $issuer) { throw 'Wrong certificate field' }
        return 'Paper Workshop'
    }
    [pscustomobject]@{
        Status = if ($case -eq 'invalid') { 'NotSigned' } else { 'Valid' }
        StatusMessage = 'fixture status'
        TimeStamperCertificate = ($case -ne 'no-time')
        SignerCertificate = $certificate
    }
}

try {
    # Parse the untouched inputs without executing them.
    if ($case -eq 'parse') {
        foreach ($name in 'windows_sign', 'windows_signing_tools', 'windows_signature') {
            $errors = $null
            $source = Join-Path $PSScriptRoot "original/$name.ps1"
            $null = [System.Management.Automation.Language.Parser]::ParseFile($source, [ref]$null, [ref]$errors)
            if ($errors) { throw $errors[0].Message }
        }
    }
    & "$PSScriptRoot/flow.ps1" -File $File
} catch {
    # signWith includes stdout in its error. Keep the reason independent of console formatting.
    Write-Host "fixture failure: $($_.Exception.Message)"
    exit 1
}
