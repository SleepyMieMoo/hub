@echo off
rem Stops the Hub helper that "Start Hub.bat" left running in the background.
rem (The Setup page inside Hub has a "Quit Hub" button that does the same thing.)
powershell -NoProfile -Command "try { Invoke-RestMethod -Method Post -Uri 'http://localhost:4747/api/quit' -Headers @{ 'x-hub' = '1' } -ContentType 'application/json' -Body '{}' | Out-Null; 'Hub stopped.' } catch { 'Hub was not running.' }"
timeout /t 2 >nul
