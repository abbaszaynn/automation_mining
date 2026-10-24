# Stops the platform started by start-demo.ps1 (web app, worker and database).
Get-NetTCPConnection -State Listen -LocalPort 9100,54329 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*worker*index.ts*" -or $_.CommandLine -like "*scripts*dev.ts*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host "Stopped."
