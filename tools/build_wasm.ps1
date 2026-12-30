# Compila el paquete Blood `blood/` a WebAssembly (`wasm/core.wasm`).
#
# Requisitos:
#   - Blood >= 0.0.28 en el PATH (https://github.com/anomalyco/blood)
#   - LLVM/Clang con wasm-ld (para wasm32-unknown-unknown)
#
# Uso:
#   .\tools\build_wasm.ps1
#   .\tools\build_wasm.ps1 -Clang "C:\ruta\a\clang.exe" -WasmLd "C:\ruta\a\wasm-ld.exe"
param(
    [string]$Clang = "",
    [string]$WasmLd = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "wasm\core.wasm"
New-Item -ItemType Directory -Force -Path (Join-Path $root "wasm") | Out-Null

if ($Clang) { $env:BLOOD_CC = $Clang }
if ($WasmLd) { $env:BLOOD_WASM_LD = $WasmLd }

Push-Location (Join-Path $root "blood")
try {
    blood build scriptdeck.root --target wasm32-unknown-unknown --emit cdylib -o "..\wasm\core.wasm"
} finally {
    Pop-Location
}

if (Test-Path $out) {
    "OK: $out (" + (Get-Item $out).Length + " bytes)"
} else {
    throw "No se generó wasm/core.wasm"
}
