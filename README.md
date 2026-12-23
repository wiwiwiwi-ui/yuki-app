# Yuki's rota

A cozy little web app for sharing Yuki's care: whose turn it is to feed her, scoop the litter and do the deep clean, shared expenses, a photo album, and phone notifications on your turn.

- Website: GitHub Pages (this repository).
- Shared data and notifications: Firebase (free plan): Firestore, anonymous sign-in and Cloud Messaging.
- Daily reminders: the "Yuki reminders" GitHub Actions workflow runs every hour and sends at each home's reminder hour.

## Setup
1. Create a Firebase project, turn on Firestore and Anonymous sign-in, and paste `firestore.rules` into Firestore's Rules tab.
2. Put the web app settings and Web Push key in `config.js`.
3. Add a Firebase service account key as the repository secret `FIREBASE_SERVICE_ACCOUNT`.
4. Turn on GitHub Pages for the `main` branch.

To test notifications: Actions > Yuki reminders > Run workflow > tick "Send a test notification".

## Publishing an update
Change the version number in `version.json` and the matching `V=` / `?v=` values in `index.html` and `firebase-messaging-sw.js`, so phones load the new version right away.
