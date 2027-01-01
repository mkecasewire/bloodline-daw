# Signs one file with Azure Artifact Signing and checks the result. The companion and desktop/windows/sign.cjs use it.
# It installs nothing, and stops if windows_signing_tools.ps1 -Install has not run before.
param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference = 'Stop'
# sign.cjs reads the output as UTF-8. Windows would write accented letters in a path in an older encoding.
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$setting = @{}
foreach ($name in 'ENDPOINT', 'ACCOUNT', 'PROFILE', 'PUBLISHER') {
    $setting[$name] = [Environment]::GetEnvironmentVariable("WINDOWS_SIGNING_$name")
    if ([string]::IsNullOrWhiteSpace($setting[$name])) { throw "WINDOWS_SIGNING_$name is not set" }
}
& "$PSScriptRoot/windows_signing_tools.ps1"
# With any other version the build stops here.
Import-Module ArtifactSigning -RequiredVersion 0.1.8
$options = @{
    Endpoint = $setting.ENDPOINT
    CodeSigningAccountName = $setting.ACCOUNT
    CertificateProfileName = $setting.PROFILE
    Files = $File
    FileDigest = 'SHA256'
    TimestampRfc3161 = 'http://timestamp.acs.microsoft.com'
    TimestampDigest = 'SHA256'
}
# Leaves only Azure's command line, where azure/login has signed in.
foreach ($kind in 'Environment', 'WorkloadIdentity', 'ManagedIdentity', 'SharedTokenCache', 'VisualStudio', 'VisualStudioCode',
    'AzurePowerShell', 'AzureDeveloperCli', 'InteractiveBrowser') {
    $options["Exclude${kind}Credential"] = $true
}
Invoke-ArtifactSigning @options | Out-Host
# The module lets signtool's warnings pass. So look at the file itself.
& "$PSScriptRoot/windows_signature.ps1" -Publisher $setting.PUBLISHER -Files $File
Write-Host "signed and checked: $File"
