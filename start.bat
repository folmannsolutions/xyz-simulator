@echo off
rem XYZ-simulator: bygger broen (C#) og starter den. Browseren aabner af sig selv.
cd /d "%~dp0"
title XYZ-simulator

set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if exist "%CSC%" goto findapi
echo Fandt ikke C#-compileren fra .NET Framework 4.
echo Den foelger normalt med Windows 10 og 11.
pause
exit /b 1

:findapi
rem Find PLCSIM Advanced Runtime API (nyeste version). Uden den virker kun demo-tilstand.
rem (Ingen if-blokke med parenteser her: stien indeholder "(x86)".)
set "API="
for /d %%D in ("%CommonProgramFiles(x86)%\Siemens\PLCSIMADV\API\*") do if exist "%%~D\Siemens.Simatic.Simulation.Runtime.Api.x64.dll" set "API=%%~D\Siemens.Simatic.Simulation.Runtime.Api.x64.dll"

if not exist bin mkdir bin
if not defined API goto noapi
echo PLCSIM Advanced fundet: "%API%"
"%CSC%" /nologo /optimize+ /target:exe /platform:x64 /define:PLCSIM "/reference:%API%" /reference:System.Web.Extensions.dll /out:bin\XYZSimulator.exe bro\*.cs
goto built

:noapi
echo PLCSIM Advanced ikke fundet. Kun demo-tilstand.
"%CSC%" /nologo /optimize+ /target:exe /reference:System.Web.Extensions.dll /out:bin\XYZSimulator.exe bro\*.cs

:built
if not errorlevel 1 goto run
echo.
echo Broen kunne ikke bygges. Se fejlen ovenfor.
pause
exit /b 1

:run
bin\XYZSimulator.exe %*
