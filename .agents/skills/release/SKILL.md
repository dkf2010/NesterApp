---
name: release
description: >-
  Guides the preparation, verification, tagging, and publication of a new
  NesterApp release (GitHub Release and automated Production FTP deployment).
  Use this skill when the user asks how to release a new version, what is left
  before a release, or wants to publish a new NesterApp release.
---

# NesterApp Release-Prozess

> [!CAUTION]
> Das Pushen eines Tags im Format `v*.*.*` startet automatisch den Workflow
> `.github/workflows/release.yml`, der **sowohl ein GitHub Release erstellt als
> auch direkt per FTP auf Produktion deployt**. Führe `git push origin vX.Y.Z`
> niemals ohne ausdrückliche Bestätigung des Nutzers aus.

## 1. Release-Umfang & Branch-Stand prüfen

1. Aktuelles Release und offene Änderungen vergleichen:
   ```bash
   gh release list --limit 5
   git fetch --all --tags
   git log --oneline $(git describe --tags --abbrev=0)..origin/main
   git log --oneline origin/main..origin/dev
   ```
2. Mit dem Nutzer klären:
   - Soll nur `main` released werden oder soll `dev` vorher (per PR) in `main` gemergt werden?
   - Sind noch offene PRs zu mergen (`gh pr list --state open`)?
   - Welche SemVer-Version soll vergeben werden?
     - **Patch (`vX.Y.Z+1`)**: Bugfixes ohne neue Features
     - **Minor (`vX.Y+1.0`)**: Neue abwärtskompatible Features (z. B. Suche, Indoor-Karten, Einstellungen)
     - **Major (`vX+1.0.0`)**: Breaking Changes

## 2. Vorab-Prüfungen auf dem Release-Stand (`main`)

1. Abhängigkeiten installieren, Linter und Produktions-Build prüfen:
   ```bash
   npm ci
   npm run lint
   npm run build
   ```
2. Konfigurations- und Backend-Änderungen prüfen:
   - Neue Umgebungsvariablen in `.env.example` dokumentiert (z. B. `VITE_PLACE_SEARCH_URL`)?
   - Gibt es Datenbank-/Backend-Änderungen (neue Tabellen, Spalten, PHP-Skripte, `.htaccess`), die auf dem Produktionsserver vorbereitet oder geprüft werden müssen?
   - Wurden die Änderungen vorab auf der Demo-Instanz (`nester-demo.philip.ps`) getestet?

## 3. Version anheben (`package.json`)

1. Version auf `main` erhöhen (ohne sofortigen Tag):
   ```bash
   npm version <patch|minor|major|X.Y.Z> --no-git-tag-version
   ```
2. Änderungen prüfen (`package.json` und `package-lock.json`) und committen:
   ```bash
   git add package.json package-lock.json
   git commit -m "chore: bump version to <X.Y.Z>"
   ```
3. Commit nach `main` bringen (per PR oder, falls erlaubt und gewünscht, direkt auf `origin/main`).

## 4. Tag erstellen & Release auslösen

Erst nach ausdrücklicher Freigabe durch den Nutzer:

```bash
git checkout main
git pull --ff-only origin main
git tag -a v<X.Y.Z> -m "Release v<X.Y.Z>"
git push origin v<X.Y.Z>
```

## 5. Verifikation nach dem Push

1. GitHub Actions Workflow **„Build and Release“** prüfen:
   ```bash
   gh run list --workflow release.yml --limit 5
   ```
   Bei Fehlern Logs der fehlgeschlagenen Steps prüfen (`gh run view <run-id> --log-failed`).
2. GitHub Release prüfen und ggf. Release Notes ergänzen:
   ```bash
   gh release view v<X.Y.Z>
   ```
   Optional automatisch generierte Release Notes hinzufügen:
   ```bash
   gh release edit v<X.Y.Z> --notes "<Zusammenfassung der Änderungen>"
   ```
3. **Produktion testen** (Smoke-Test nach dem FTP-Deploy):
   - Login, Kartenanzeige, Nest-Erstellung/-Bearbeitung und die neuen Release-Features prüfen.
   - Sicherstellen, dass `backend/uploads/` erhalten blieb und `backend/create_admin.php` nicht veröffentlicht wurde (wird durch `release.yml` ausgeschlossen).
