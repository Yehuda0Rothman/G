@echo off
setlocal
copy /b "%~dp0Project-Racer\Project-Racer.zip.part-00"+"%~dp0Project-Racer\Project-Racer.zip.part-01" "%~dp0Project-Racer.zip"
copy /b "%~dp0Purffle-City-Racing\Purffle-City-Racing.zip.part-00"+"%~dp0Purffle-City-Racing\Purffle-City-Racing.zip.part-01" "%~dp0Purffle-City-Racing.zip"
copy /b "%~dp0Copper-Rally\Copper-Rally.zip.part-00"+"%~dp0Copper-Rally\Copper-Rally.zip.part-01" "%~dp0Copper-Rally.zip"
copy /b "%~dp0Copper-Rally-Low-End\Copper-Rally-Low-End.zip.part-00"+"%~dp0Copper-Rally-Low-End\Copper-Rally-Low-End.zip.part-01" "%~dp0Copper-Rally-Low-End.zip"
echo Done
pause
