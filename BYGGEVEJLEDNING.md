# Lishan Skriv: sådan bygger du appen

Appen er bygget med Tauri 2 (Rust) og en SvelteKit-frontend i TypeScript. Koden ligger i `app/`. Scraperen i `scraper/` er valgfri, fordi appen selv henter lektioner, når du indsætter et link.

## Hent appen uden at bygge selv

Hvis projektet ligger på GitHub, bygger GitHub Actions installationsfilerne automatisk (se nedenfor). Under **Releases** kan man så hente:

| System | Fil |
|---|---|
| Windows | `Lishan Skriv_x.y.z_x64-setup.exe` eller `.msi` |
| Mac (Intel og Apple Silicon) | `Lishan Skriv_x.y.z_universal.dmg` |
| Linux | `.AppImage` eller `.deb` |

Appen er ikke signeret, så første gang skal man godkende den:

- **Mac:** Højreklik på appen, vælg *Åbn* og derefter *Åbn* igen. Hvis macOS siger, at appen er "beskadiget", skal du køre denne kommando i Terminal:

  ```bash
  xattr -dr com.apple.quarantine "/Applications/Lishan Skriv.app"
  ```

- **Windows:** SmartScreen viser "Windows beskyttede din pc". Klik *Flere oplysninger* og derefter *Kør alligevel*.

## Byg automatisk med GitHub Actions

Workflowet ligger i `.github/workflows/build.yml`. Det bygger appen til Windows, Mac (universal) og Linux, og det kører testene først.

1. Læg projektet på GitHub:

   ```bash
   git init && git add . && git commit -m "Lishan Skriv"
   ```

   Opret derefter et tomt repo på github.com og skub koden op med `git remote add origin …` og `git push -u origin main`.
2. Sæt versionen i `app/src-tauri/tauri.conf.json` og `app/package.json`, for eksempel `0.1.0`.
3. Lav et tag og skub det:

   ```bash
   git tag v0.1.0 && git push origin v0.1.0
   ```

4. Vent cirka 15 minutter. Under *Releases* ligger der så en **kladde** med alle filerne. Tjek den, og klik *Publish*.

Du kan også starte workflowet med hånden under fanen *Actions* ved at vælge *Byg* og derefter *Run workflow*.

## Byg selv på din egen computer

### Krav

- **Node.js 22.12 eller nyere.** Node 22.10 er for gammel til byggeværktøjet (rolldown). Opgradér med `brew upgrade node`.
- **Rust (stable):** Installér fra https://rustup.rs.
- **Mac:** Xcode Command Line Tools (`xcode-select --install`).
- **Windows:** Du skal bruge [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) med *Desktop development with C++* og WebView2, som allerede findes i Windows 10 og 11.
- **Linux:** Du skal installere `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev` og `patchelf`.

### Udvikling

```bash
cd app
npm install
npm run tauri dev
```

`npm run tauri dev` åbner appen med live-genindlæsning. Testene kører du med `npm test`, og typetjekket med `npm run check`.

### Installationsfiler

```bash
cd app
npm run tauri build
```

Filerne havner i `app/src-tauri/target/release/bundle/`:

- **Mac:** `dmg/Lishan Skriv_0.1.0_aarch64.dmg`. Det er kun til Apple Silicon. Til både Intel og Apple Silicon skal du først køre `rustup target add x86_64-apple-darwin` og derefter `npm run tauri build -- --target universal-apple-darwin`.
- **Windows:** `nsis/…-setup.exe` og `msi/….msi`.
- **Linux:** `appimage/` og `deb/`.

En Windows-installationsfil kan ikke bygges på en Mac. Byg den med GitHub Actions eller på en Windows-maskine.

## Dine data

Appen gemmer alt lokalt. Opdateringer af appen rører ikke dine data.

| System | Mappe |
|---|---|
| Mac | `~/Library/Application Support/dk.lishanskriv.app/` |
| Windows | `%APPDATA%\dk.lishanskriv.app\` |
| Linux | `~/.local/share/dk.lishanskriv.app/` |

Mappen indeholder tre ting:

- `progress.json`: din fremgang, dine indstillinger og dine rettelser.
- `lessons.json`: de hentede lektioner.
- `audio/`: lydfilerne.

Brug **Indstillinger → Sikkerhedskopi → Eksportér** for at gemme alt i én fil. *Importér* gemmer først en kopi af den nuværende fremgang (`progress.backup-<tid>.json`) og overskriver først derefter.

## Scraperen (valgfri)

`scraper/scrape.py` henter lektioner fra kommandolinjen, med højst én forespørgsel i sekundet. Den bruger kun Pythons standardbibliotek.

```bash
python3 scraper/scrape.py https://lishan.fak.dk/f/83/1_10 https://lishan.fak.dk/f/83/1_20
cd scraper && python3 -m unittest test_scrape
```

Resultatet skrives til `data/` (`lessons.json`, `audio/` og `report.json`). Appen bruger ikke `data/`, fordi den henter selv.
