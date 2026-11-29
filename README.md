# Sudarshana

**A local-first safety companion for trusted contacts, location sharing, and support resources.**

Sudarshana is a student-built web and Android project focused on one clear flow: keep trusted people easy to reach, request location only when needed, and make relevant support links quick to find.

> **Prototype:** Sudarshana is not an emergency response service. It cannot confirm that a message was delivered or that help is on the way. For immediate danger in India, call **112**.

## What it includes

| Capability | Web app | Android app |
| --- | --- | --- |
| Save up to four trusted contacts | Browser storage or optional local API | Browser storage in the bundled WebView |
| Request current location | Browser geolocation prompt | Android location permission when requested |
| Start an SOS flow | Opens the device's SMS app with a prepared message | Requests SMS permission and submits a message through Android |
| Find help | India emergency and support directory | Same web interface bundled in the APK |
| Work offline | Cached app shell; local browser storage | Bundled local web assets |

The web app can run as a static PWA. The optional PowerShell server adds local JSON persistence for a Windows demo. The Android wrapper loads the same `public/` source, so the interface has one canonical copy.

## Stack

- **Web:** semantic HTML, responsive CSS, vanilla JavaScript, service worker, browser local storage
- **Local API:** PowerShell and JSON file persistence
- **Android:** Kotlin, Android WebView, AndroidX WebKit asset loader
- **Build:** Android Gradle Plugin 8.13.2, Gradle 8.13, Kotlin 2.4.21, JDK 17, Android API 36

## Preview

The repository includes a [prebuilt Android package](Sudarshana.apk) for convenience. The source code is the reference implementation; rebuild the APK after making changes.

## Run locally on Windows

Requirements: Windows 10/11 and PowerShell.

1. Clone the repository and open its folder in PowerShell.
2. Start the local demo:

   ```powershell
   .\start.bat
   ```

3. Open <http://127.0.0.1:8080> if the browser does not open automatically.

The server listens on loopback by default. To use the web demo from a phone on a trusted private Wi-Fi network, opt in to LAN access:

```powershell
powershell -ExecutionPolicy Bypass -File .\server.ps1 -Port 8080 -ListenOnLan
```

LAN mode has no authentication. Use it only on a network you trust, and stop the server when finished.

## Run as a PWA

Serve `public/` from `localhost` or an HTTPS host, then open `index.html`. On supported browsers, use the browser menu to install the app. A static-hosted version saves contacts, locations, and alert history in that browser's local storage; it does not sync them to an account.

## Build the Android app

1. Open the `android/` folder in Android Studio.
2. Let Gradle sync and install the Android SDK components requested by the project.
3. Run the `app` configuration on a device, or use **Build → Build APK(s)**.

Gradle reads the web interface directly from `../public`; there is no second checked-in copy of the HTML, CSS, or JavaScript. The Android app asks for location access when location is requested and asks for SMS access when an SOS message is submitted.

## Data and privacy

- Static-hosted web data stays in that browser's local storage.
- The local server stores its data in `data/app-data.json`; that file is ignored by Git. A clean example is provided at `data/app-data.example.json`.
- The local server binds to `127.0.0.1` unless `-ListenOnLan` is explicitly passed.
- LAN mode has no authentication. Anyone who can reach the port may access the demo API and its saved data.
- The service worker caches static app files only. It does not cache `/api/` responses.

## Architecture

```mermaid
flowchart LR
    Web[Browser / PWA] --> UI[public/ HTML, CSS, JavaScript]
    UI -->|static mode| Store[Browser local storage]
    UI -->|optional local mode| API[PowerShell API]
    API --> Json[data/app-data.json]
    Android[Android WebView] -->|Gradle assets source| UI
    UI -->|Android bridge| Native[Location and SMS permissions]
```

## Local API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Local server status |
| `GET` | `/api/config` | Read saved contacts, location, and alert history |
| `PUT` | `/api/contact` | Add a trusted contact |
| `DELETE` | `/api/contact` | Remove a trusted contact |
| `POST` | `/api/location` | Save a location requested by the user |
| `POST` | `/api/sos` | Record an SOS event |

## Support resources

The default directory links to India's [Emergency Response Support System (112)](https://www.mha.gov.in/emergency-response-support-system-erss) and the [Women Helpline (181)](https://wcd.gov.in/women/help). Service availability can vary by location; the app links to the relevant government pages so users can confirm current details.

## Project team

Team Gen Next:

- Amit Mistry — Team Leader
- Soumyadipta Dey — Back-end Developer
- Arpan Das — Front-end Developer
- Sohini Mukherjee — Poster Designer

## Current limitations

- This is a prototype, not a monitored service or a replacement for emergency numbers.
- Browser SMS links open the device's messaging app; the user must review and send the message.
- The Android bridge can submit an SMS request after permission is granted, but it does not receive a delivery confirmation.
- The local API is intended for a personal demo and has no authentication or multi-user support.
- The repository does not yet declare a software license.
