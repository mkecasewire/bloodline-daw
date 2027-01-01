# The two bitmap sizes used by the assisted NSIS installer, and the C++ runtime. Keep them out of the site.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$folder = New-Item -Type Directory -Force "$PSScriptRoot/../out/wizard"
Copy-Item "$PSScriptRoot/../LICENSE" "$folder/license.txt" -Force
$icon = [Drawing.Image]::FromFile("$PSScriptRoot/../web/icons/bloodline-512.png")
function Write-WizardImage($name, $width, $height, $size) {
    $bitmap = [Drawing.Bitmap]::new($width, $height, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $canvas = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $canvas.Clear([Drawing.Color]::White)
        $canvas.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $canvas.DrawImage($icon, [int](($width - $size) / 2), [int](($height - $size) / 2), $size, $size)
        $bitmap.Save("$folder/$name.bmp", [Drawing.Imaging.ImageFormat]::Bmp)
    } finally {
        $canvas.Dispose()
        $bitmap.Dispose()
    }
}
try {
    Write-WizardImage installerSidebar 164 314 128
    Write-WizardImage installerHeader 150 57 48
} finally {
    $icon.Dispose()
}

# ONNX Runtime needs these files of the C++ runtime, and a fresh Windows does not have them. Visual Studio has the copies to pass on.
$studio = & "${env:ProgramFiles(x86)}/Microsoft Visual Studio/Installer/vswhere.exe" -latest -products * -property installationPath
$runtime = Get-ChildItem "$studio/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT" -Directory | Sort-Object FullName | Select-Object -Last 1
if (!$runtime) { throw 'The C++ runtime of Visual Studio is missing' }
$folder = New-Item -Type Directory -Force "$PSScriptRoot/../out/vcruntime"
foreach ($file in 'msvcp140', 'msvcp140_1', 'msvcp140_atomic_wait', 'vcruntime140', 'vcruntime140_1') {
    Copy-Item "$($runtime.FullName)/$file.dll" $folder -Force
}
