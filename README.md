# OSH Performance Hub — setup guide

OSH Performance Hub is one web link that works on phones and computers:

- **Safety officers** log observations (with photo, GPS and a 5 × 5 risk rating), incidents, daily person-hours, permits, toolbox talks and training, inspections and audits, enforcement notices, drills and meetings.
- **Directors** open the same link and see a **live** dashboard: it updates the moment an officer submits, with date, project, zone and contractor filters.
- The dashboard shows where to focus: a satellite map of projects and zones coloured by priority, a zone ranking, the PRO-005 risk matrix, a zone × hazard hotspot table, risk-band trends and a contractor risk index.
- It follows the **NEOM OSH Management System**: PRO-003 incident classes, PRO-004 rates (LTIFR, LTISR, TRCF per 1,000,000 hours; LTIR per 1,000 employees) and the FOR-001 monthly statistics table, PRO-005 risk rating, PRO-033 notices, and observation categories mapped to the PRO procedures.
- All entries go into **one central database** (Supabase, free plan), so every officer's data is combined.

It needs no Microsoft 365. Hosting is free on **GitHub Pages**; the database is free on **Supabase**.

Until step 2 is done the app runs in **DEMO mode** with sample data that stays only on the device.

---

## Step 1 — Put the app on GitHub Pages (about 10 minutes)

1. Create a free account at https://github.com (skip if you have one).
2. Click **New repository**. Name it, for example, `hse-live`. Choose **Public** (GitHub Pages is free for public repositories; the data is not in the repository, it stays in the database behind a login). Click **Create repository**.
3. On the new repository page click **uploading an existing file**. Drag in **everything inside this `hse-app` folder** (index.html, css, js, supabase, icons, manifest, sw.js, README.md). Click **Commit changes**.
4. Go to **Settings > Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch **main**, folder **/ (root)**. Click **Save**.
5. After 1–2 minutes the link appears at the top of that page, like `https://YOUR-NAME.github.io/hse-live/`. Open it: you should see OSH Performance Hub in DEMO mode.

## Step 2 — Create the central database on Supabase (about 15 minutes)

1. Create a free account at https://supabase.com and click **New project**. Pick a name (e.g. `hse-live`), a strong database password (keep it safe), and the region closest to the sites (e.g. *Middle East* or *Central EU*).
2. When the project is ready, open **SQL Editor > New query**, paste the whole of `supabase/schema.sql`, and click **Run**. It creates the tables, the security rules, a private photo store, and switches on **Realtime** for the record tables (this is what makes the dashboard update live).
   - If you ran an older version of the file before, run the new one again: it adds the zones table, the notices table and the new columns without deleting data. Then check **Database > Publications > supabase_realtime** lists the record tables.
3. Open **Authentication > Sign In / Providers > Email** and turn **off** "Allow new users to sign up". Only you will create accounts.
4. Open **Project Settings > API** (or *Data API*). Copy the **Project URL** and the **anon public** key.
5. In GitHub, open `js/config.js`, click the pencil (edit), paste the two values:

   ```js
   SUPABASE_URL: 'https://xxxxxxxx.supabase.co',
   SUPABASE_ANON_KEY: 'eyJhbGciOi...',
   COMPANY: 'Your Company Name',
   ```

   Click **Commit changes**. In 1–2 minutes the link switches from DEMO to live. (The anon key is meant to be public; the security rules in the database protect the data.)
6. Open **Authentication > URL Configuration** and set **Site URL** to your GitHub Pages link, so password-reset emails open the app.

## Step 3 — Add users

1. Supabase > **Authentication > Users > Add user > Create new user**. Enter the person's email and a temporary password, tick **Auto confirm user**.
2. Supabase > **Table Editor > profiles**. Each new user appears with role `officer`. Change the role where needed:
   - `officer` — logs data; can close their own observations and incidents
   - `director` — views dashboard and records only
   - `admin` — everything, including adding projects and contractors in the app's Settings page
3. Make yourself `admin` first.
4. Send each person the link and their email/password on WhatsApp. They can change the password with **Forgot password?** on the sign-in page.

## Step 4 — Set up projects, zones and contractors

Sign in as admin, open **Settings**, and add your real projects, zones and contractors (the database starts with samples; deactivate them once yours are in).

- **Projects:** give each one a latitude and longitude so it appears on the map. In Google Maps, long-press the site and copy the two numbers shown.
- **Zones:** the areas officers pick on each form (for example *Zone B - Steel erection*, *Laydown area*). Standing in the zone, tap **Use my location** to fill its position. Zones without a position are placed from the GPS points officers capture there.
- Officers tap **Add my location** on observations and incidents; those points show on the map as high-risk findings and incidents.

## Branding

The NEOM logo and name are NEOM's trademarks. Use them only with NEOM's approval, especially on a public link. To switch branding off, set `LOGO: ''` and `CLIENT` to your company, and replace the icons.

## Using it on a phone

Open the link in Chrome (Android) or Safari (iPhone) and choose **Add to Home screen**. It then opens like an app. If there is no signal on site, entries are kept on the phone and sent automatically when signal returns; the top bar shows how many are waiting.

## Settings you can change (`js/config.js`)

| Setting | Meaning |
| --- | --- |
| `CLIENT`, `LOGO` | Client name and logo shown in the header, sign-in page and footer. Set `LOGO: ''` to hide it. |
| `RATE_BASIS` | 1000000 = NEOM PRO-004 rates per million person-hours. `LTIR_BASIS` 1000 = LTIR per 1,000 employees. |
| `WEEK_START` | 0 Sunday, 1 Monday, 6 Saturday — first day of the week in weekly charts |
| `TARGETS` | LTIFR, TRCF, LTISR, close-out, high-risk coverage and audit score targets that turn tiles green or red. NEOM defines the formulas, not the targets: agree these with the client. |
| `RISK_BANDS` | Score limits for Low / Medium / High / Critical on the 5 × 5 matrix. PRO-005 names the four colour bands; check the split matches your matrix. |
| `CLOSE_DAYS` | Default days to close an observation by band; the form fills the due date from it. |

The zone ranking weights (how many points an LTI, near miss or overdue action adds) are at the top of `js/dashboard.js` under `INC_POINTS`.

Drop-down lists (observation categories, NEOM incident classes, permit types and others) are in `js/forms.js` under `LISTS`.

## Free-plan limits worth knowing

- Supabase free plan: 500 MB database, 1 GB photo storage, 50,000 monthly active users. Photos are shrunk to about 150–250 KB each, so 1 GB holds roughly 5,000 photos. Upgrade to Pro (USD 25 a month) when that fills.
- A free Supabase project **pauses after 7 days with no activity**. Daily use keeps it awake; if it pauses, open the Supabase dashboard and click Restore.
- The map uses free Esri satellite imagery and OpenStreetMap tiles. They are fine for a team dashboard; for heavy public use, get a map key from a commercial provider.
- Back up monthly: Supabase > Table Editor > each table > **Export to CSV**, or use **Download CSV** on the app's Records page.

## Connecting Power BI later (optional)

Power BI Desktop can read the same data: **Get Data > PostgreSQL database**, using the connection details in Supabase > **Project Settings > Database** (use the *Session pooler* host). The measures in `HSE_DAX_Measures.txt` match these tables.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `css/app.css` | Page and styles |
| `js/app.js` | Sign-in, forms, records, settings |
| `js/dashboard.js` | Live director dashboard, map, focus ranking, charts and NEOM rate calculations |
| `js/forms.js` | Form fields and drop-down lists |
| `js/db.js` | Database connection, offline queue, demo data |
| `js/config.js` | Your settings (database keys, targets) |
| `supabase/schema.sql` | Database tables and security rules — run once in Supabase |
| `assets/neom-logo.png` | Client logo (from the NEOM PRO-004 FOR-001 form) |
| `sw.js`, `manifest.webmanifest`, icons | Lets the app install on a phone and open without signal |
