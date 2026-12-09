# Transport Bilty Maker

A React app for offline transport bilties. Open **Chrome Preview.html** in Chrome for the desktop preview. The Android build packages the same React interface in a Kotlin app and saves records in an on-device SQLite database.

## Install the APK

1. Copy **Transport-Bilty-Maker.apk** to the Android phone.
2. Open it from Files and tap **Install**. If Android asks, allow that Files app or browser to install apps from this source.
3. Open **Transport Bilty Maker**. The APK installs on Android 8.0 and later and uses the phone’s Android System WebView to display the app. Keep WebView up to date.

The delivered APK is a debug build. To update an existing installation without losing records, keep the same package name and signing key. Export a JSON backup before reinstalling or changing phones.

## Use the app

1. In **Company Settings**, enter your company details and up to three mobile numbers. Upload your logo and a signature photo or PNG, then tap **Save settings**. The image appears in the booking staff signature box on PDFs. Bilties keep previously saved signatures, and older unsigned bilties use the current signature when exported again.
2. Tap **New Bilty** for **Quick Entry**. Enter the route, sender and receiver together. Tap any field for an example. Saved party, route, package and truck suggestions work offline. Open **Truck, goods & freight** for common optional fields or **All fields** for the complete bilty. **Repeat last bilty** on the dashboard fills empty fields from the most recent shipment. Edits are saved as a local draft, docket numbers increment on save, and duplicate numbers are rejected.
3. Tap **Preview PDF** to check the one-page A4 landscape bilty. Filled values appear in blue handwriting and printed labels in black. Tap **Zoom in** to read small fields. **Save Bilty** stores the record. **Save PDF** or **Share PDF** also saves a new record and then opens the file picker or share sheet. **WhatsApp Share** opens WhatsApp when installed and otherwise shows the Android share sheet.
4. In **Bilty Records**, search by docket, party, date, route or truck. Open or edit a record to regenerate its PDF.
5. Use **Backup & Restore** to export a JSON file with company settings, the signature image and records. Existing bilties with matching dockets are kept during restore. The app recreates PDFs from the saved data.

The Chrome preview stores its own data in that browser profile. Use JSON export and restore to move records between Chrome and the APK. Sharing a PDF sends only that document.

## Google Drive backup on Android

From the dashboard, open **Drive backup**. Tap **Create Drive backup**, then pick **Drive**, your Google account and the save location in Android's file picker. The file is called **Bilty_Backup.json** by default. If the account is missing, add it in the Google Drive app first. This method uses Android's document access and needs no Google Cloud setup.

If the storage provider grants lasting write access, the app updates the selected file after saved changes and also tries daily while online. **Back up now** updates it on demand. The file update time and optional Android notification refer to the selected file. Google Drive handles upload, so check that the file is visible in the intended account before changing phones. Storage providers that only allow one-time saves can still save individual copies from this screen.

On a new phone, open **Drive backup → Open existing backup**. Choose **Drive**, use the same account, and select **Bilty_Backup.json**. Review the number of bilties and tap **Restore backup**. Android asks for access to one file at a time, so you choose the existing backup in the picker. An email address alone does not grant file access. [Android document picker guide](https://developer.android.com/training/data-storage/shared/documents-files)

If you previously connected using the older **Gmail and Google Drive** integration, that backup is still accessible on the connected installation. Use its **Restore from Drive** option to retrieve an older in-app snapshot, then create a backup file for the new flow.

Open **Bilty Records → Export bilties**. Choose a preset or enter custom start and end dates. Tap **Prepare PDF**, then **Download PDF** or **Share PDF**. Both dates are included and each matching bilty has its own page.

## Build from source

On Windows, run **npm.cmd install** and **npm.cmd run dev** from the project folder. Open **http://127.0.0.1:5173/** in Chrome. The dev server rebuilds when source files change. Refresh the browser to see changes. The dev URL has its own browser storage.

The first build downloads free dependencies. Once installed, the app runs entirely offline and requires no account.

Install Node.js (22 or later), a JDK (17 or later) and Android SDK Platform 36 with Build Tools 35.0.0 or newer. Set JAVA_HOME and ANDROID_HOME, or select the SDK and Gradle JDK in Android Studio. Run **npm ci** once from this folder, then open the folder as a project in Android Studio or run **gradlew.bat clean assembleDebug** on Windows. Gradle builds the embedded React page and writes **app/build/outputs/apk/debug/app-debug.apk**.

To rebuild only the standalone Chrome preview, run **npm run build**. Open the resulting **Chrome Preview.html** directly in Chrome.
