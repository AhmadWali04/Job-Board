# Job Hunt Dashboard: Setup Guide

## 1. Create the new sheet

1. Create a blank sheet at sheets.new.
2. Open **Extensions → Apps Script** and delete the starter code.
3. Paste in all of `Code.gs` and click **Save**.
4. In the function dropdown, choose `setup` and click **Run**. Approve the permission prompt: Advanced → Go to (project) → Allow.
5. Reload the sheet. A **Job Hunt** menu appears in the menu bar.

## 2. Add your keys (all optional)

Open **Project Settings (gear icon) → Script Properties** and add any of these:

| Key | Used for |
| --- | --- |
| `JEV_API_KEY` | Tier A/B labels |
| `SERPER_API_KEY` | Automatic contact search (API mode) |
| `HUNTER_API_KEY` | Contact emails |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`, `ALERT_PHONE` | Text alerts |
| `ALERT_EMAIL` | Where email alerts go. Defaults to your Gmail |

## 3. Templates, then turn it on

1. Paste your messages into the **Templates** tab. The placeholders are `[NAME]`, `[COMPANY]`, `[ROLE]`, and `[LOCATION]`.
2. Click **Job Hunt → Install automatic triggers**.
3. Click **Job Hunt → Scrape postings now**.
4. Click **Job Hunt → Send test alert** to check that email and texts work.

## What keeps the sheet fast

- **At most 1,000 postings.** Each scrape keeps the 1,000 most recently posted open roles. Closed postings are removed first, then the oldest ones. Postings with **Applied** checked are never removed.
- **No per-row formulas.** Every cell is a plain value, and the script refreshes "Days Since Added" each morning.
- **Contacts are cleaned up with their postings.** When a posting is removed, its contacts go too, but only if you never reached out to them.

## Settings tab

| Setting | What it does |
| --- | --- |
| Max postings (up to 1000) | Lower it if you want the sheet even lighter |
| Include countries | USA + Canada (default), Canada only, USA only, or All countries. This decides which postings get into the 1,000 slots |
| Contact search mode | API keys (Serper + Hunter), or Google links (no keys) |
| Find contacts for | Applied, or Applied + Tier A |
| Recruiters / Alumni per company | 0 works. For example, set Alumni to 0 for recruiter-only outreach |
| Follow-up business days, Quiet hours, Jev threshold, School | Same as before |

## Watchlist tab

Checks company career sites directly, with no keys needed. It starts with 20 companies, mostly Canadian.

- **To add one:** type the company name, paste its careers link and set **On** to TRUE. Workday, Greenhouse, Lever and Ashby links work.
- **To stop checking one:** untick **On**.
- If a site can't be read, the **Status** column says why. Its postings stay open until it can be checked again.
- Only internships with a tech word in the title are added. Edit `TECH_TITLE` in the code to change that.

## Filtering by country

- The **Country** column labels each posting USA, Canada, USA + Canada, or Other.
- The **Country** slicer at the top of the sheet has checkboxes. Tick **Canada** and **USA + Canada** to see Canadian roles only.
- To fill all 1,000 slots with Canadian roles, set **Include countries** to **Canada only** instead.

## Google links mode (no keys)

1. Checking Applied adds placeholder rows whose LinkedIn cell is a **🔎 Search Google** link.
2. Click the link, then paste a `linkedin.com/in/…` profile URL over it. Anything else is cleared.
3. The script fills in the name and both messages.
4. If you have a Hunter key, it also finds the email and creates the Gmail draft. Otherwise, type the email yourself and the draft appears.

## Troubleshooting

- Errors arrive by email with the subject "Job Hunt error". You can also check **Executions** in Apps Script.
- After changing the code, run **Set up sheets** (it's safe and keeps your data), then **Install automatic triggers**.

## Pauing:

1. Open the sheet, then Extensions → Apps Script.
2. Click Triggers (the clock icon) in the left sidebar.
3. Delete all three triggers: scrapeJob, morningJob, and onEditInstalled. Use the ⋮ menu on each row.

Once those are gone, there are no more scrapes, texts, emails, Gmail drafts, or contact searches. Your postings, Applied checkmarks, contacts, and outreach history all stay put.

**To Resume:** click Job Hunt → Install automatic triggers. It picks up where it left off. The first scrape after a long pause will probably add a big batch of new postings, but the 1,000-row cap still applies.
