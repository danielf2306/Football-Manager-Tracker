@echo off
rem Looks through your newest FM save for how it keeps retirements and regens:
rem Eli Dasa (retired last season), plus the squad list's unnamed players and young ones.
"%~dp0FmSaveSlim.exe" --name=retire --people=42017841,2000232394,2000308968,2000360197,2000515602,2000515603 %*
