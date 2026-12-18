# XYZ-simulator

**Kør dit PLC-program uden maskinen.** En 3D-model af skolens XYZ-maskine (portal-plotter med tusch). Dit eget TIA-program kører i PLCSIM Advanced, og simulatoren viser, hvad maskinen gør, og tegner med rødt på pladen.

![Simulatoren med 3D-maskinen og pladen](docs/img/hero.jpg)

**Guide med billeder:** https://folmannsolutions.github.io/xyz-simulator/

## Hent den

1. [**Hent ZIP-filen**](https://github.com/folmannsolutions/xyz-simulator/archive/refs/heads/main.zip) (eller den grønne knap **Code → Download ZIP**).
2. Højreklik på ZIP-filen → **Udpak alle…** → **Udpak**. Start den ikke inde fra ZIP-filen.
3. Åbn mappen `xyz-simulator-main`, og dobbeltklik på **`start.bat`**.
4. Browseren åbner selv, og guiden **Kom i gang** starter første gang.

Kommer "Windows beskyttede din pc", så tryk **Flere oplysninger → Kør alligevel**. Det kommer, fordi filen er hentet fra nettet. Programmet bygges på din egen PC ud fra kildekoden i `bro/`.

Den har to tilstande (vælg øverst til venstre):
- **PLCSIM** (starter her): jeres eget program kører i **S7-PLCSIM Advanced**, og simulatoren viser, hvad maskinen ville gøre. Den er lavet til programmer, der flytter pennen med grundprogrammets lineære bevægelse (Go). Se [Virker det med mit program?](#virker-det-med-mit-program)
- **Demo**: uden PLC. En indbygget model kører maskinen og tegner juletræer på samme måde som FB1.

## Virker det med mit program?

Simulatoren kan ikke se akserne direkte. Den regner pennens position ud fra grundprogrammets bevægelsesblokke.

**Virker:** bevægelser med grundprogrammets `MC_MoveLinearAbsolute` (mål + **Go**), jog og homing (skøn). Alle navne på dine egne variabler.

**Virker ikke (endnu):** egne bevægelsesblokke direkte på akserne (`MC_MoveAbsolute`, `MC_MoveRelative`, `MC_MoveVelocity`), cirkelbevægelser, en ekstra egen kopi af `MC_MoveLinearAbsolute`, og endestop-kontakterne.

Indtil videre er den kun testet med ét elevprogram. Virker den ikke med dit, så sig til.

## Det skal du have

Til demo: ingenting ekstra. Simulatoren bruger kun det, der allerede er i Windows 10/11:
- C#-compileren fra .NET Framework 4 (følger med Windows).
- En browser (Edge eller Chrome).

Til PLCSIM-tilstand også:
- **S7-PLCSIM Advanced V8**. De fleste har den allerede fra undervisningen. Ellers ligger installationsfilen på klassens Teams (se trin 1 i guiden).
- TIA Portal V21 med jeres projekt.

Almindelig PLCSIM (den der starter inde fra TIA) virker **ikke**. Den kan ikke ses udefra.

## Sådan starter du

1. Åbn den udpakkede mappe (`xyz-simulator-main`).
2. Dobbeltklik på **`start.bat`**.
3. Der åbner et sort vindue. Lad det være åbent. Det er "broen".
4. Browseren åbner selv på `http://localhost:8765/`.
   Sker det ikke, så skriv adressen i browseren selv.
5. Luk det sorte vindue, når du er færdig.

## Sådan bruger du den

**3D-visning**
- Venstre mus: drej. Højre mus: flyt. Hjul: zoom.
- Knapperne **Forfra / Ovenfra / Iso / Siden** hopper til faste visninger.
- **Plade** viser pladen lige ovenfra. **Begge** viser 3D og plade side om side.

**Demo-styring**
- **Start** starter juletræerne. **Stop** løfter pennen og stopper. **Reset** kører hjem.
- **Pause** holder pause mellem to punkter (tryk igen for at fortsætte).
- **Vinkel** og **Skala** virker som skyderne på HMI'en.
- **Hastighed** og **Accel.** styrer demo-bevægelsen.
- **Sim-tid** kører simuleringen hurtigere (×1 er ægte tid).
- **Visk ud** fjerner stregerne.

## Kør jeres eget program (PLCSIM)

Gør det én gang pr. projekt. Arbejd altid i en **kopi** af projektet, så originalen ikke ændres.

**1. Lav en kopi af projektet**
Luk TIA. Kopiér projektmappen, og giv kopien et nyt navn, fx `MitProjekt_SIM`. Åbn kopien.

**2. Sæt akserne i simulering** (ellers leder PLC'en efter servodrevene og går i fejl)
For hver af `PositioningAxis_X`, `PositioningAxis_Y` og `PositioningAxis_Z`:
1. Technology objects → aksen → **Configuration**.
2. Vælg fanen **Parameter view** øverst til højre.
3. Klik **Basic parameters** til venstre.
4. Sæt **Activate simulation** til **true**. (Rør ikke "Virtual axis".)

Gem projektet.

**3. Start PLCSIM Advanced**
1. Start **S7-PLCSIM Advanced V8** fra startmenuen. Der kommer et lille panel.
2. Sæt **Online Access** til **PLCSIM**.
3. Skriv **XYZ** som Instance name, og tryk **Start**. Vent til den står i listen (gul = STOP).

**4. Load programmet**
1. I TIA: højreklik på **PLC_1** → **Download to device** → **Hardware and software (only changes)**.
2. Vælg **PN/IE** og interface **PLCSIM**. Klik **Start search**, vælg CPU'en, og klik **Load**.
3. Vælg **Start all** og **Finish**. Lampen i PLCSIM-panelet bliver grøn (RUN).

**5. Kør i simulatoren**
1. Start `start.bat`. Den starter i **PLCSIM** (øverst til venstre). **Demo** er til at prøve uden PLC.
2. Kig i feltet **Tjek**. Står der et problem, så følg teksten under det.
3. Under **Grundprogram**: tryk **Enable alle**, så akserne bliver grønne.
4. Under **Mit program**: tryk **+ Tilføj**, og vælg dine egne knapper og visninger fra listen (se nedenfor).
5. Tryk på din egen startknap.

**Mit program: dine egne knapper**
Alle har kaldt deres variabler noget forskelligt. Derfor vælger du dem selv:
1. Tryk **+ Tilføj**. Du får en liste over alle variabler i dit program.
2. Søg, fx `start`, `skala` eller `trin`, og klik på variablen.
3. Vælg typen: **Trykknap** (kort puls, som en HMI-knap), **Tænd/sluk-knap**, **Tal (skyder)** med min og max, eller **Kun visning**.
4. Tryk **Tilføj**.

Felterne huskes i `mitprogram.json`. Næste gang genkender simulatoren dit program af sig selv. Klik på navnet øverst i feltet for at give programmet et andet navn. Med **Rediger** kan du fjerne felter igen (✕).

**Tjek: hvad er galt?**
Feltet viser fx, at CPU'en står i STOP, at akserne er slukket, at en akse står i fejl, eller at en akse ikke vil tænde. Det sidste betyder næsten altid, at **Activate simulation** mangler på aksen (trin 2).

**Hvad simulatoren læser:** Kun ting fra grundprogrammet: `MC_MOVELINEARABSOLUTE_DB` (mål og resterende afstand), `MC_MOVEJOG_DB*`, `MC_HOME_DB*`, `MC_POWER_DB*` og `HMI_Servo_Data`. Pennens position regnes ud fra dem. Hedder bevægelsesblokken noget andet, finder simulatoren den selv.

## Indstillinger

Alt står i **`settings.json`**. Gem filen og tryk **F5** i browseren.
- `maskine`: arbejdsfelt, offset, pen-højder og hvornår der tegnes (`tegnFraZ`).
- `demo`: hastighed, vinkel, skala og juletræets punkter (`figur`). Sæt gerne jeres egne `#Punkt`-værdier ind.
- `forbindelse`: hvilken tilstand den starter i (`type`), navnet på PLCSIM-instansen og grundprogrammets variabler og knapper. Det er ens for alle og skal normalt ikke rettes.

Dine egne knapper står i **`mitprogram.json`**, men dem vælger du nemmest i vinduet under **Mit program**.
- `server.port`: skift den, hvis port 8765 er optaget.

## Hvis noget går galt

- **PLCSIM Advanced-setup bliver ved med at sige "genstart"**: prøv i denne rækkefølge.
  1. Lav en rigtig genstart (Start → Tænd/sluk → **Genstart**), og kør setup igen.
  2. Kør Windows Update færdig, og genstart.
  3. Åbn `regedit`, og gå til `HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Session Manager`.
  4. Slet værdien, der hedder præcis **PendingFileRenameOperations**. Findes den ikke med præcis det navn, så slet ingenting.
  5. Kør `setup.exe` som administrator, og lav en rigtig genstart, når den er færdig.
- **PLCSIM Advanced siger "Virtual switch not running"**: lav en rigtig genstart. Hjælper det ikke, så skriv `ncpa.cpl` i Windows-søgningen, åbn netkortets **Egenskaber**, og sæt flueben i **S7-PLCSIM Advanced Virtual Switch**. Står den ikke på listen, så geninstallér PLCSIM Advanced og genstart.

- **"Kunne ikke starte på port 8765"**: simulatoren kører nok allerede. Luk det andet sorte vindue.
- **Siden er tom eller grå**: tryk F5. Hjælper det ikke, så tag et screenshot af siden og det sorte vindue.
- **PLC-panelet siger "PLCSIM Advanced kører ikke"**: start S7-PLCSIM Advanced og instansen `XYZ`.
- **"Fandt ikke instansen"**: instansen hedder noget andet. Omdøb den, eller ret `plcsimInstans` i `settings.json`.
- **Akserne lyser rødt**: tryk **Reset fejl**. Skete det ude ved kanten, har pennen nok ramt aksens software-endestop. Se også feltet **Tjek**.
- **"X-aksen vil ikke tænde"**: "Activate simulation" er ikke sat på aksen (trin 2).
- **Pennen bevæger sig ikke**: er akserne tændt (grønne)? Tryk **Enable alle**.
- **Positionen står forkert efter jog**: jog-position er kun et skøn. Kør en bevægelse (Start) eller homing, så retter den sig.

## Mapper

| Mappe/fil | Indhold |
|---|---|
| `start.bat` | Bygger og starter simulatoren |
| `settings.json` | Alle indstillinger |
| `mitprogram.json` | Dine egne knapper (laves af simulatoren) |
| `app/` | Selve simulatoren (HTML, JavaScript, Three.js) |
| `app/guide/` | Billederne til "Kom i gang"-guiden |
| `docs/` | GitHub-siden med guiden |
| `bro/` | C#-broen (webserver og forbindelsen til PLCSIM Advanced) |
| `bin/` | Det byggede program (laves af `start.bat`) |
