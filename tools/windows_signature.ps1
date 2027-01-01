# Stops unless each file has a valid signature by this publisher, with a timestamp. It signs nothing.
# Without the timestamp a signature ends with its certificate, after three days.
param(
    [Parameter(Mandatory)][string]$Publisher,
    [Parameter(Mandatory)][string[]]$Files
)
$ErrorActionPreference = 'Stop'
foreach ($file in $Files) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid') { throw "$file is not signed: $($signature.StatusMessage)" }
    if (!$signature.TimeStamperCertificate) { throw "$file has no timestamp" }
    # The updater accepts the whole subject or only the common name, so both may be configured.
    $certificate = $signature.SignerCertificate
    if ($Publisher -cne $certificate.Subject -and $Publisher -cne $certificate.GetNameInfo('SimpleName', $false)) {
        throw "$file is signed by $($certificate.Subject), not by the configured publisher"
    }
    Write-Host "ok  $file"
}
