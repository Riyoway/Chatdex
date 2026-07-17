$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "Cleaning the incomplete Electron installation..."
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force apps/desktop/node_modules -ErrorAction SilentlyContinue

npm config set registry https://registry.npmjs.org/
npm config set ignore-scripts false
Remove-Item Env:ELECTRON_SKIP_BINARY_DOWNLOAD -ErrorAction SilentlyContinue
Remove-Item Env:NPM_CONFIG_IGNORE_SCRIPTS -ErrorAction SilentlyContinue
Remove-Item Env:npm_config_ignore_scripts -ErrorAction SilentlyContinue

npm cache verify
npm install --include=dev

if (-not (Test-Path .\node_modules\electron\dist\electron.exe)) {
  Write-Host "Electron binary was not found after npm install. Running its installer directly..."
  node .\node_modules\electron\install.js
}

Write-Host "Verifying Electron..."
npx electron --version
Write-Host "Electron is ready. Run: npm run dev"
