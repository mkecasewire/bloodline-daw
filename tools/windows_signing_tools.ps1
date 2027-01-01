# Checks that the tools which Microsoft's module ArtifactSigning 0.1.8 starts are there and are the published ones. Stops if not.
# With -Install it fetches the module and its tools first. Only that needs the network, and it belongs before the login to Azure.
# Without it nothing is installed: the module itself fetches a tool only if its folder is missing, and then this stops first.
param([switch]$Install)
$ErrorActionPreference = 'Stop'
$root = "$env:LOCALAPPDATA\ArtifactSigning"
# SHA-256 of the files in the packages on nuget.org. For another version of the module, take its versions and new sums.
$tools = @(
    @{ Folder = "$root\Microsoft.Windows.SDK.BuildTools\Microsoft.Windows.SDK.BuildTools.10.0.26100.4188\bin\10.0.26100.0\x64"
       File = 'signtool.exe'; Sum = '0E2896A643540CAD3B7078C796C2135911D224F3E76A8284B71673D621220921' }
    @{ Folder = "$root\Microsoft.ArtifactSigning.Client\Microsoft.ArtifactSigning.Client.1.0.128\bin\x64"
       File = 'Azure.CodeSigning.Dlib.dll'; Sum = '2D4C1BBC87467B3AC25BBC49DF58CC8B36A0F92B3E21AA98BBBAD08A4D7C98BA' }
    @{ Folder = "$root\sign\sign.0.9.1-beta.26227.3\tools\net8.0\any"
       File = 'sign.dll'; Sum = '52E1499E1D73F603F4358942F95C01003E7B576959063FA676BF547B0452D7D5' }
)
if ($Install) {
    Install-Module ArtifactSigning -RequiredVersion 0.1.8 -Repository PSGallery -Scope CurrentUser -Force
    $module = Import-Module ArtifactSigning -RequiredVersion 0.1.8 -PassThru
    # The part of the module that Invoke-ArtifactSigning calls for the same work.
    Import-Module (Join-Path $module.ModuleBase 'NugetInstall\NugetInstall.psd1')
    Get-EveryDependency -Verbose | Out-Host
}
foreach ($tool in $tools) {
    $file = Join-Path $tool.Folder $tool.File
    if ($tool.Sum -notmatch '^[0-9A-F]{64}$') { throw "No checksum is known for $($tool.File)" }
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file. It is fetched before the login only" }
    $sum = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    if ($sum -ne $tool.Sum) { throw "$file is not the published one: $sum" }
}
Write-Host 'ok  the tools for signing'
