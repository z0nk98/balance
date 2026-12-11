# Tracking App

Track your own spending, and keep track of money you've lent to other people.
Borrowers get a private access code to see what they owe each month and when it's due.

It runs entirely on **GitHub Pages**. There's no server to pay for or maintain.

- **This repo (`Tracking-App`, private)** holds the app's code.
- **The site repo (`balance`, public)** holds a copy of the pages plus your data, **encrypted**. GitHub Pages publishes it.

## How privacy works

Pages sites are public, so nothing readable is stored there:

- **Your records** (borrowers, loans, payments, contact details, codes) are in `data/owner.json`, encrypted with **your passphrase**.
- **Expenses and bills**, once you turn on sync, are in `data/money.json`, encrypted with the same passphrase.
- **Each borrower's view** is in its own file under `data/b/`, encrypted with **their access code**. The file name comes from the code too, so you can't even tell which file is whose without it.
- Encryption is AES-256-GCM, with keys stretched using PBKDF2-SHA256 at 600,000 rounds. Access codes are 12 random characters (about 59 bits).
- Commit messages and reminder logs never include names, amounts or addresses.

What someone without a code *can* see: roughly how many borrowers you have, and when you made changes.

**If you forget your passphrase, the data can't be recovered.** Write it down, and use *Download backup* now and then.

## Always the newest version

GitHub Pages lets browsers reuse a page for up to 10 minutes, so right after an update you could see the old one. Each page checks `version.json` when it opens and whenever you come back to it; if a newer version is out, it reloads itself once. If you're in the middle of typing, it shows **New version available · Reload** instead, so nothing is lost.

## Light or dark

Every page has a theme switch in the header: sun for **Light**, moon for **Dark**, half-circle for **Auto** (follow the device's setting, the default). The choice is remembered on that device for all pages.

## Privacy

Every page opens private: amounts show as ₱••••• and the detail sections (lists, Insights, Coming up, Transactions, a borrower's loans and payments) are collapsed, showing only their name and count.

- Each section's **Show** / **Hide** opens or closes just that section.
- The **eye** in the header shows or hides amounts. Hiding them again also folds every section shut, so one tap makes the page private.
- Once amounts are shown, moving between your pages keeps them shown for 15 minutes after your last tap; after that, and in any new tab, pages open private again. The borrower page has its own eye and setting.

## Using it on a phone

On phone screens the page links sit in a tab bar along the bottom, the header scrolls away instead of covering the page (once it's out of view, a slim bar pins to the top with its controls as icons: month arrows where the page has them, theme, the eye, and Lock or Sign out), Lending payment rows show as small labelled cards, and *Saved* / *Not saved* pops up at the bottom wherever you are.

## Pages

| Page | Who it's for |
| --- | --- |
| `index.html` | You: **Overview**, money in minus what you paid on Spending, plus Insights (on this device; synced if you turn it on) |
| `tracker.html` | You: **Spending**, your expenses: bills, loans and others (on this device; synced if you turn it on) |
| `household.html` | You: **Vlad**, Vlad's monthly bills, fixed and variable (on this device; synced if you turn it on) |
| `budget.html` | You: **Budget**, your 2027 budget goal: needs, wants and savings from your salary (on this device; synced if you turn it on) |
| `inventory.html` | You: **Shop**, inventory for your small business: photos, cost, price and profit (on this device; synced if you turn it on) |
| `lend.html` | You: **Lending**, money you lent to others. Needs your GitHub access key and passphrase |
| `borrow.html` | Borrowers: enter their code to see what they owe |

## Setup (one time)

1. **Create the site repo.** On GitHub: **New repository**, named `balance`, **Public**, with "Add a README" ticked.
2. **Copy the app into it.** Copy all files from this repo into `balance` (Claude can do this for you).
3. **Turn on Pages.** In `balance`: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**. A minute later the site is at `https://<your-username>.github.io/balance/`.
4. **Make an access key for the owner page.** GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
   - Repository access: **Only select repositories → `balance`**
   - Permissions: **Contents → Read and write**
   - Pick an expiration you're comfortable with. You'll make a new key when it expires.
5. **Open `lend.html`** on the site, paste the key, and choose your passphrase. Done.

If you named the site repo something other than `balance`, change `repo` in `config.json` to match.

## Using it

- **The toolbar** at the top of Lending holds **+ Add borrower** (opens the name field), the status chips (All, Unpaid, Overdue, Due soon, Paid) and **Filter**, which opens Borrower, Loan, Month and Sort. Each active filter shows as a small tag; tap its ✕ to remove it. While filtering, a line shows how many payments match and their totals.
- **Borrower cards** show the name, what's left and a status (Overdue with the amount, Due soon, Up to date or Paid off), the next payment, how many loans and how many payments are paid, and reminders (phone numbers partly hidden). Borrowers with something overdue come first, with a red edge. **Record payment** opens a window that shows which payment it's for (starting with their earliest unpaid one; pick any other of their unpaid dues from the list), with its loan, provider, due date, status, amount, what's paid and what's left, and the amount received filled in with what's left. After saving, the message at the bottom says exactly what was recorded; the **⋯** menu has *Show code & invite*, *Change code*, *Rename* and *Delete borrower*. A borrower's access code and invite link open inside their own card (after adding them, changing their code, or *Show code & invite*), with **Copy invite** and **Done**.
- **Loans & payments** (tap to open) lists each loan as a row: total, number of payments, next due date, what's left, how many are paid and a progress bar. Tap a loan for its payments; its **⋯** has *Edit loan*, *Rename loan* and *Delete loan*. Each loan can have a **Provider** (where the money came from, e.g. GCash, BPI, Shopee), set when adding the loan or with *Edit loan*; it shows under the loan's name, earlier ones are suggested as you type, and the borrower sees it too (on their loan and on each payment, e.g. *via GCash*). For money you lent yourself, tap **My money** next to the box (or pick your name from the suggestions): it uses *Your name* from Settings, or "Me" if that's blank. **Late fees**: give a loan a *Late fee per month* (when adding it, or with *Edit loan*). If a payment isn't fully paid by its due date, a fee is added the day after, then another each month it stays unpaid; each fee is a payment of its own (e.g. *[GL] 10.5k – 7/9 late fee*), in the same loan, shown to the borrower and counted in their totals. Mark it paid like any payment, or delete it to waive it (it won't be charged again). Fees are added when you open Lending; a borrower's page also works out any fee that has come due since, so they always see it. Their summary names late fees separately (e.g. *₱1,500 overdue + ₱150 late fee*) and explains the monthly fee. Paid-off loans fold into *Paid off loans*. With a filter on, the matching payments are listed instead.
- **Add a borrower.** You get a code like `K7QM-3XRP-T8WD` and a *Copy invite* button with the link. *Show code* shows it again anytime. *Change code* replaces it and the old one stops working. To pick a code yourself, tick *I'll choose the code* when adding a borrower (or use *Change code*). Chosen codes are **exact**: small letters, capitals and symbols all count (e.g. `lang.88!Blue`), so borrowers must type them exactly. They need 8–40 characters with at least one letter and one number, no spaces, and must differ from other borrowers' codes; you're warned if one is short, contains the borrower's name, or uses only capitals and numbers. Generated codes, and custom codes made before this change, ignore case, spaces and dashes. The site is public, so a guessable code lets others see that borrower's balance; leave it blank for a strong random code.
- **Add a loan.** Enter the amount, number of months and first due date; it's split into monthly payments. Or add single payments.
- **Record payments** with *Mark paid* or *Record payment* (partial).
- **Paid-off loans** move into a collapsed *Paid off loans* section in each borrower's card (it opens by itself under the *Paid* filter). Borrowers see theirs under a collapsed *Paid off* in *My loans*.
- **Payments & reminders** under each borrower starts collapsed every time you open the page, even with a filter remembered. Tap it to expand. Changing a filter yourself expands the borrowers that match.
- **Every change is saved straight to the site repo.** Borrowers see it within about a minute.

## Overview: money in minus expenses paid

**Overview** (`index.html`) works month by month (arrows in the header):

- **Left this month** is the big number at the top: money in minus everything paid, in whole pesos, with a one-line summary under it. Beside it: **Money in**, **Expenses paid**, and **Budget**, a progress bar of regular spending against your monthly budget (tap it to set or change the amount; it suggests your average).
- **Coming up** lists anything overdue and everything due in the next 14 days, with a total.

- **Money in**: what you add here (salary, business, freelance, gifts, refunds, interest…).
- **Expenses paid**: every payment you log in your **Spending page**, at the full amount you entered, in the month you logged it under (for a fixed-amount bill or loan, the *Month paid*; for a bill that varies, its bill month). One payment covering four terms counts all four that month. They're added automatically; change them on Spending.
- **Paid ahead**: when a payment covers more than was due by its month (terms paid in advance, paying a loan off early, paying extra), that part counts as *paid ahead* and the rest as *regular*. Catching up on overdue terms is regular. Expenses that vary are always regular. The Expenses paid box shows both, a line under the boxes sums up the month (e.g. *Spent ₱18,450 more than came in, but ₱42,000 of it was paid ahead*), and Insights use regular spending for the savings rate, loan share and average, so paying ahead doesn't make a month look bad. Net and Expenses paid always include everything.
- **+ Add money in** opens the form, and it closes again after you save.
- *Where it went* and *Where it came from* (expenses paid by expense, money in by category) are inside Insights.
- **Net** = money in − expenses paid. The **Budget** compares expenses paid with a monthly amount you set.
- **Expenses this month** starts collapsed every time you open the page (only how many items it holds shows); tap **Show** to expand it. It shows Spending's dashboard for the month (due, paid, left to pay, overdue) with each bill or loan and its status: the same numbers as Spending's *By month* view, where *Paid* is also what you logged that month.
- *Expenses paid* breaks them down by expense, *Money in by category* by category, and *Transactions* lists both (each expense paid shows its category tag: Bill, Loan or Other).
- Money-out entries typed in before this change, and payments from the old Bills page, are kept but not counted; a note under Transactions says when a month has some. CSV export still includes every saved entry; it doesn't include Spending payments.

### Insights

An **Insights** section on the Overview (collapsed until you tap **Show**, like the other sections) helps you see your spending habits for the month you're viewing:

- **Average regular spending** over the three months before, and how this month compares (▲ more / ▼ less).
- **Savings rate**: how much of your money in you kept.
- **Loan payments vs income**, marked *Healthy* (under 30%), *Worth watching* (30–40%) or *High* (over 40%).
- **Fixed vs varying**: how much of what you paid was fixed amounts, and how much varied.
- **Money in vs expenses paid** for the last 6 months as a bar chart, with regular spending and paid ahead stacked (tap or hover a month for its numbers; **Table** shows them as a table).
- **Bills that vary**: each one's last 6 months as a small trend line, with its average, lowest and highest month. A month more than 20% above its usual amount is flagged.
- **Paying on time**: the share of payments logged on or before their due day, your current on-time streak, and how early or late you pay on average. It goes by the day you logged each payment on Spending.

The eye button hides every amount here too.

## Spending: your bills, loans and other expenses

`tracker.html` (**Spending** in the menu) follows each bill or loan month by month. Each expense shows as one line: its icon, name, what's due next, its status, a **Pay** button and a **⋯** menu (Edit, Delete). Tap a line for its full card (term boxes, payment history); the round **⌃** button next to **⋯** folds it back. Tap **+ Add expense** at the top of the page to add one. Everything you add is an expense. Its **Category** (in the form, next to the name) is **Bill**, **Loan** or **Other**; it shows as a small tag after the name on cards and rows, and is what the *Category* sort and filter use. A new expense starts with the category you used last. Every expense has an **Icon**, shown on its card, in the month view and on the Overview. Leave it on **Auto** to pick one from the name and provider (Meralco gets electricity, Shopee shopping, an allowance the family icon, loans the loan icon), or choose one from the list; the form shows a preview. Ones added before categories existed count as a loan if they have a fixed amount and a bill if the amount varies; edit one to change it. Then pick how the amount works:

- **Fixed amount**: the same amount every month for a set number of months (an installment, a loan, a bill split over a few months). Enter the amount per month, the number of months (e.g. 6) and the first month due. Optionally add the lender, the due day, the amount you borrowed (to show the interest) and a note.
  - **Paid earlier, logging now?** When the terms you're recording were due in past months, the form asks **When did you pay?**: *each term in its own month* (so each counts in the month it was paid, not the month you logged it) or *all in one month* (you pick which). The month view's buttons for past months do the same.
  - **Fixing a payment logged in the wrong month:** in *Payment history*, tap ✎ on it to change its month or amount. A payment that covered several terms can be split into one per term, each in its own month.
  - **Record payment** asks for the month you paid, how many months (terms) it covers and the amount (filled in as terms × amount; change it if you paid something different). Paying three terms in one month counts as three terms.
  - Each one shows terms paid out of the total, a box per term (green paid, red overdue, blue next), what's paid and left, and whether you're **behind**, **on track**, **ahead** or **paid off**.
- **Varies each month**: a bill whose amount changes, like electricity or water. Enter the first month due, and optionally the provider, a usual amount (used as an estimate), the due day, and a number of months (leave blank if it never ends).
  - **Record payment** asks for the bill month and the actual amount.
  - Each one shows a chip per month with the amount paid (green) or unpaid (red), the total paid, the average and last amounts, and whether it's **up to date**, **due this month**, **N months unpaid** or **paid off**.
- **By month** (the default): use the arrows in the header to pick a month. The totals show what's due that month, what's paid, what's left and what's overdue, and the list shows every bill and loan due that month with its status (Paid, Overdue, Due this month, Upcoming). Amounts for bills that vary show with `~` until paid. **Mark paid** asks for the amount: for a bill that varies, the actual amount for that month; for a fixed-amount one, it records that term, plus any earlier unpaid terms, since terms are paid in order (the button then says *Pay 3 terms*, for example). **Undo** on a paid bill that varies removes that month's payment. *Also logged in (month)* lists any payment logged that month that isn't for one of its own bills (a term for an earlier month you caught up on, a term paid ahead, or a partial payment), so the month's Paid total and its list always add up. On the current month, *Still unpaid from earlier months* lists anything you missed, with a button to pay it. *All*, *Unpaid* and *Paid* filter the month's list.
- **Undo**: after any change (a payment, *Mark paid*, adding, editing or deleting a bill or loan), a message pops up at the bottom with an **Undo** button for about 8 seconds; it puts things back exactly as they were. In the month view, every paid row also has an **Undo** button: for a bill that varies it removes that month's payment; for a fixed-amount one it removes the payment that covered that term (it tells you which terms first, since one payment can cover several).
- **Upcoming schedule** (near the bottom of Spending) shows your bills, loans and other expenses month by month, as dated tiles like the borrower page: overdue ones first, then this month and the next five, each with its day, how many days until it's due, the amount (~ for estimates) and a status. Each month shows what's left to pay. *Unpaid* / *All* switches between only what's still owed and everything; **Show 6 more months** looks further ahead; **Mark paid** works on this month's and overdue tiles.
- **Collapsed lists**: *My expenses* and the month view's list start collapsed every time you open the page, showing only their name and how many items they hold. Tap **Show** to expand one and **Hide** to collapse it again; it stays open while you work and collapses again next time you open the page. The totals at the top stay visible (use the eye button to hide their amounts).
- **All bills & loans** shows the full cards described above, with filters and sorting. The page remembers which view you used last on that device.
- **Filter** above the list: **All**, **Needs paying** (something due by this month isn't paid), **Up to date** or **Paid off**; **Category** (all expenses, bills, loans, other, fixed amount, or varies each month); **Providers**; and **Search** (name, provider or note). Filters combine, and a line shows how many match with what's left and due on just those. *Clear filters* resets them. The status, type and provider are remembered on that device; the top totals always cover everything.
- **Sort by**: **Due first** (the default: anything unpaid on top, then by the next month due), **Category** (grouped under *Bills*, *Loans* and *Other* headings), **Provider** (grouped A–Z, with ones that have none at the end), or **Name**. The choice is remembered on that device and applies to the *Paid off* list too.
- **Paying a loan off in advance**: in *Record payment*, tap **Pay off the rest** to fill in every remaining term and the balance left (change the amount if you got a discount). A fixed-amount bill or loan counts as paid off as soon as what you've paid covers its total, even if you recorded fewer terms, and moves to *Paid off* marked **Paid off early**. It no longer shows as due or overdue in the months after.
- *Payment history* lists each payment. Things you've paid off move into a collapsed *Paid off* list.
- The totals at the top show what's left on everything, what's due by this month, and what you paid this month. For bills that vary, amounts not paid yet are estimated from the usual amount, or else the average so far, and marked *estimated*.
- The type can't be changed once a payment is recorded.

## Vlad's Bills

A separate page for Vlad's monthly bills, kept apart from your own Spending (it doesn't change Overview).

- **Fixed bills** (house, wifi, association dues) cost the same every month. **Variable bills** (water, electricity, a credit card) change each month: each month starts at ₱0 (some months have no bill). Type the amount when there is one, or add the month's charges and the total adds itself up. A variable bill at ₱0 that isn't ticked doesn't count as a bill that month.
- Tick the box on a bill to mark that month paid. The totals show the month's bills, what's paid, what's left this month, and the outstanding balance from every month so far.
- *Year at a glance* shows every bill by month; tap a box there to mark a month paid or not.
- It syncs with the rest of your expenses when sync is on.

## 2027 Budget

Your goal for 2027: split your basic salary into **needs** (50%), **wants** (20%) and **savings** (30%). The split can be changed, as long as it adds up to 100%.

- **Paycheck**: what you receive per pay period. You're paid twice a month, for the 1st–15th and the 16th–end of the month; it starts at ₱13,500 per paycheck (₱27,000 a month). When it changes, add the new amount and the pay period it starts. Earlier pay periods keep the old amount, and every goal updates. Each month shows how much of each paycheck goes to needs, wants and savings.
- **Each month**: type what went to needs, wants and savings. Each one shows its goal for the month and how much is left (or how much over).
- **The year**: each goal shows how many percent of 2027's total you've reached, with a line marking where you should be by the end of the last full month. Savings say *ahead*, *on track* or *behind*; needs and wants say *under* or *over* budget. The top shows how much of 2027 has gone by.
- **Summary**: how many percent of your salary you've spent (needs + wants) and saved so far in 2027, next to the goal split, with what's not logged yet. Each month shows the same for that month. A month that has just started counts once you log something in it.
- *Month by month* lists every month: what you logged, with the goal under it.

## Shop inventory

A small inventory for your business (the **Shop** tab).

- **Add an item** with a photo (take one or pick from your library), how many pieces you bought, the cost per piece (or the total you paid, and the cost per piece is worked out), and your selling price per piece. It shows the profit per piece and how much of the price is profit before you save.
- Each item shows its cost, price, profit per piece, and how many are left. Tap **Sold 1** when you sell one; **⋯** has *Sold several*, *Add stock* (the cost per piece becomes the average), *Edit* and *Delete*. Every change can be undone from the message that pops up.
- The totals show pieces in stock, what that stock cost you, the profit if it all sells, and the profit you've earned from sales so far. A sale keeps the price it sold at, so changing a price later doesn't change past profit.
- Photos are shrunk on your device (to about 480 pixels) so they stay small enough to save and sync.
- **On all your devices:** with sync on (Overview → Sync across devices), the Shop syncs between your devices by itself. The first device to sync makes the shop key and keeps it in your encrypted money file, so your other devices find it with your passphrase.
- **Sharing with your sister:** the shop has its own encrypted file (`data/shop.json`) locked with a random shop key, not your passphrase, so sharing it opens nothing else. Under **Share with your sister**, paste a GitHub key made for her (fine-grained, only the `balance` repo, *Contents: Read and write*) and tap the button to get a private link. On her phone the link shows only the Shop; her sales show up on yours within a minute (the page checks every minute while open). Your own devices get the shop key through your normal sync. **Stop sharing → Change the shop key** makes old links stop working; also delete her key on GitHub.

## Syncing expenses and bills across devices

Money in and your expenses on Spending are saved in each browser. To see the same ones everywhere, use the bar at the top of any of those pages: **Sync across devices**, then enter the GitHub key and passphrase from your Lending page. After that, every change is merged into an encrypted copy (`data/money.json`) and pulled in whenever the page is opened.

- Once it's working, the sync bar shrinks to a small grey line under the header (*● Synced · 1:20 AM · Sync now · Forget passphrase*). It only grows back into a box when it needs you: to enter your passphrase, or after an error.
- Entries already on a device are kept and merged with the others the first time it syncs, so nothing is lost. Adds, edits and deletes from different devices all come through; if one device edits an entry another deleted, the edit wins.
- Each browser counts as its own device. Safari, Chrome and in-app browsers (like Messenger's) each keep their own storage, so set up sync in each one you use.
- **Remember passphrase on this device** (on any of the three pages) saves it in that browser, so the pages open and sync without asking. Without it, you're asked again once you close the tab. *Lock* on Lending, or *Forget passphrase* in the sync bar, removes it. Only use it on your own devices.

## Borrower page

A borrower's page (`borrow.html`) opens with one summary card: the total due in the **current pay period** (the 15th–29th, or the 30th–14th of the next month; in months without a 30th the second period starts on the 1st) plus anything overdue, in red when something is overdue, broken down by date (e.g. *₱1,500 overdue (since Nov 8) + ₱7,861 due today*), then the next period's total, what comes after that, a **How to pay** button that opens your payment methods and QR codes, and a progress bar with what's left in total and how many payments are paid. When everything is paid it says so. Reminders are one line (*🔔 Reminders: text to •••0578*) with **Change** to open the form; if reminders are off, the form is open so they can turn them on.

## Borrower page privacy

On a borrower's page (`borrow.html`), **My loans** and **My payments** start collapsed every time it opens, showing only how many loans and payments there are. The borrower taps **Show** to expand either one. The totals at the top stay visible, and the eye button in the header hides every amount.

## Borrowers sending their contact details

Borrowers can enter their email or mobile number (local numbers like `0917 123 4567` are fine) under **Payment reminders** on their page and tap **Send**.

- The details are encrypted on their phone so that only your owner page can read them. They travel through [ntfy.sh](https://ntfy.sh), a free notification relay that needs no account and only ever sees scrambled text.
- **To get a phone notification:** install the free **ntfy** app, tap **+**, and subscribe to the topic shown under **Settings** on your owner page. Keep the topic private.
- **To apply an update:** open your owner page. New updates appear at the top under **Updates from borrowers**, with **Apply** and **Dismiss**. Nothing changes until you apply. **Check for borrower updates** (in Settings) checks right away, and the page also checks every minute while it's open.
- ntfy keeps messages for about 12 hours. If `OWNER_PASSPHRASE` is set (see below), the hourly **Save borrower updates** workflow copies new messages into `data/inbox/`, still encrypted, so you can apply them later. Applying or dismissing removes the saved copy.

## Reminders (optional)

A GitHub Action in the site repo (`.github/workflows/reminders.yml`) runs once a day. It emails or texts a borrower:

- `N` days before a payment is due (default 3, set in Settings)
- on the due date
- the day after, if it's still unpaid

Borrowers send their email or phone from their page (see above), or you can type it in under their name and tick which reminders they want.

To turn reminders on, open the `balance` repo's **Settings → Secrets and variables → Actions** and add:

| Name | Type | Value |
| --- | --- | --- |
| `OWNER_PASSPHRASE` | Secret | Your passphrase, so the jobs can read the data (also used to save borrower updates) |
| `TIMEZONE` | Variable | e.g. `America/New_York` (default UTC) |
| `RESEND_API_KEY` | Secret | For email, from [resend.com](https://resend.com) |
| `EMAIL_FROM` | Variable | e.g. `Reminders <reminders@yourdomain.com>` (domain verified in Resend) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Secrets | For texts, from [twilio.com](https://www.twilio.com) |
| `TWILIO_FROM` | Variable | Your Twilio number, e.g. `+15551234567` |

To test it, open **Actions → Payment reminders → Run workflow**. The log only shows counts.

GitHub pauses scheduled jobs in repos with no activity for 60 days. Saving a change on the owner page counts as activity.

## Motion

Pages animate gently where it helps: cards rise in one after another as a page opens; sections, panels and forms slide in when you open them; ⋯ menus pop; the card or row you tap open settles in; buttons press in; rows lift slightly on hover; progress bars grow to their new length; pop-up messages slide up; and switching the theme fades the colours. Lists redrawn for other reasons (a sync, typing in a filter) don't animate, so nothing flickers. If the device is set to reduce motion, none of it plays.

## Text sizes

All pages share one type scale, set once at the top of `style.css`: extra small (12px) for tags and badges, small (14px) for secondary text, base (16px) for body text and names, large (18px) for section titles, extra large (22px) for figures and page titles, and a hero size for Overview's big number. Form boxes stay at 16px so iPhones don't zoom in when you tap them. To change a size everywhere, change its step there.

## Development

```sh
npm test                          # unit tests
npm run stamp                     # after changing any .js/.css file, so browsers fetch the new version
python3 -m http.server 8000       # then open http://localhost:8000
```

The earlier server-based version (Node server with its own login) is in this repo's git history if you ever want to self-host instead.
