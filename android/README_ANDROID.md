# Android app

Sudarshana's Android app is a small native wrapper around the shared web interface in the repository's `public/` directory.

## Build

1. Open this `android/` folder in Android Studio.
2. Sync Gradle and install the Android SDK components requested by the IDE.
3. Run the `app` configuration on a device, or choose **Build → Build APK(s)**.

The Gradle source set packages `../public` directly, so Android and web builds use the same HTML, CSS, and JavaScript.

## Device permissions

- Location permission is requested when a location action is used.
- SMS permission is requested when an SOS message is submitted.
- SMS submission is not proof of delivery. Check your device's messaging and carrier behavior.

The app is a learning prototype and does not replace official emergency services.
