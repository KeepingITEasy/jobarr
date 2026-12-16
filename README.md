# Jobarr

Jobarr keeps your job application details in one place, fills in application forms for you, and can draft answers in your own voice. It is free, from [Keeping IT Easy](https://www.keepingiteasy.net/).

**It never submits an application.** You check everything and press Submit yourself.

## What it does

- **Fills the page you are on:** contact details, work history, education, skills, websites, resume, cover letter and headshot.
- **Leaves your answers alone:** a field that already has something in it is never changed.
- **Stops when you say so:** press **Stop** on the page, or Esc, while it is filling or writing. What is already filled stays.
- **Shows up by itself** as a small floating panel on application pages, and goes away when you leave.
- **Learns from you:** press Teach, select a question, and say what goes there.
- **Drafts essay answers** with your own AI key (Gemini, OpenAI or Claude, in the order you choose). This is optional.
- **Is careful:** refilling does not add things twice. An agreement box is only ticked if you taught Jobarr that exact wording on that site.

## Supported application sites

The Jobarr panel shows up by itself on these:

- Ashby
- Avature
- BambooHR
- Breezy HR
- Dayforce
- Eightfold
- Greenhouse
- iCIMS
- Indeed
- JazzHR
- Jobvite
- Lever
- LinkedIn Easy Apply
- Oracle Recruiting Cloud
- Paycom
- Paylocity
- Recruitee
- Rippling
- SAP SuccessFactors
- SmartRecruiters
- Taleo
- UKG Pro (UltiPro)
- Workable
- Workday

More are added all the time. You can also let Jobarr work on every site, which covers company career pages that are not listed here. Forms vary a lot, so always check the result.

## Install it from here

1. Download this repository (Code > Download ZIP) and unzip it.
2. In Chrome, Brave or Edge, open the Extensions page and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

## The Android app

Share a job link to Jobarr, or type its address. Add your details and pick your resume, cover letter and headshot from your phone, then tap **Fill**. It needs Android 13 or newer.

- Job sites stay signed in. Menu > **Sign out of all sites** clears that.
- It works with password managers that support Android autofill. Some, including 1Password, only fill in browsers on their own list, so Jobarr may need to be added by them.
- Android does not let any app read another browser's sign-ins, so you sign in to each job site once.
- Google Drive backup is not in the app yet. Use Details > More > **Back up to a file**.

To build it, open `android` in Android Studio, or run `./gradlew :app:assembleDebug` there.

## Where your details go

They stay in your browser. Nothing goes to Keeping IT Easy. Read the [privacy policy](PRIVACY.md) for what is sent if you turn on AI or the Google Drive backup.

## In this repository

- `extension`: the browser extension. Plain JavaScript, with no build step and no outside libraries.
- `android`: the Android app. It is a small browser (Mozilla's GeckoView) with the same extension built in.
- `store`: the Chrome Web Store listing text and upload file.

## Help

Open an issue on this repository. Please leave out personal details and AI keys.

Jobarr is not affiliated with the job sites or AI companies named here.
