# Brew House Cafe — Complete Visual Guide for Team Collaboration (GitHub + Antigravity)

**Repository:** `https://github.com/umer-077/WEB-PROJECT`  
**Protected Main Branch:** `main` *(Only merged after Team Lead review)*

This guide is designed for **complete beginners**. Every teammate can use **Antigravity** to handle Git automatically — downloading the project, creating safe draft branches, verifying builds, and opening Pull Requests for the Team Lead to review — with **zero manual Git guesswork**.

---

## 1. Inviting Group Members & Getting Them Into the Repo

![Step 1: Inviting Team Members to GitHub and Cloning with Antigravity](docs/images/01-invite-and-setup.jpg)

### What the Team Lead Does (Once per Teammate)
1. Open **`https://github.com/umer-077/WEB-PROJECT`** in your browser.
2. Click **Settings** (top bar) → **Collaborators** (left sidebar) → green **Add people** button.
3. Type your teammate's **GitHub username** or **email address** → click **Add to this repository**.
4. Next to their pending invite, click the **`Copy invite link`** button (clipboard icon) and send **that invite link** to them on WhatsApp/Discord.
   - *(GitHub also emails them automatically and sends a notification to their GitHub Bell icon 🔔.)*
5. **Turn on notifications for yourself (1 click):** On your repo homepage, click **`Watch`** (top right) → choose **`All Activity`** so GitHub notifies you every time someone opens a Pull Request.
6. **Lock `main` (if your repo is Public):** Go to **Settings → Branches → Add branch protection rule** → Branch name: `main` → check **Require a pull request before merging** (`1` approval) → **Save**. *(If Private on a free plan, simply enforce the team rule: never push to `main`.)*

### How Teammates Get Directed Straight to the Project
- When a teammate clicks the **invite link** you sent (or the button in their email), GitHub shows a green **`Accept invitation`** button.
- The moment they click **`Accept invitation`**, GitHub **automatically redirects them inside `https://github.com/umer-077/WEB-PROJECT`** with full collaborator access.
- *(Note: If the repo is Private, opening the plain URL before clicking Accept will show a `404` error — always accept the invite first!)*

### Ready-to-Copy WhatsApp / Discord Message to Send Your Team
> **Brew House Cafe — Team Setup & Project Access**
>
> 1. Click your GitHub invite link (or check your email / GitHub 🔔) and click **Accept invitation**.
> 2. Once accepted, open `TEAM_COLLABORATION_GUIDE.md` inside `https://github.com/umer-077/WEB-PROJECT`.
> 3. Make sure **Git** (`git-scm.com`) and **Node.js 20+** (`nodejs.org`) are installed on your laptop.
> 4. Open **Antigravity** in an empty folder and paste **Prompt 1 (First-Time Setup)** from the guide — it downloads and runs everything automatically!
> 5. **Team Rules:** Never push directly to `main`, never drag-and-drop folders onto GitHub, and never commit `.env.local` or API keys. Always open a **Pull Request** so I can review and merge it.

---

## 2. How Our Team Works Together With Antigravity

![How Our Team Uses Git and Antigravity Together](docs/images/02-antigravity-workflow.jpg)

Instead of everyone editing `main` at the same time (which causes overwrites and conflicts), every teammate works on their **own separate feature branch** (like a personal draft copy). When finished, they submit a **Pull Request**, and the Team Lead reviews and merges it safely into `main`.

### Project File Map *(Full Flexibility — Edit Any Part of the Website!)*
Every team member has **full flexibility** to edit or improve **any page or feature** of the website (regardless of role). Use this quick map just to know where each feature lives — and drop a quick message in group chat if two people plan to edit the exact same file at the same time:

| Website Section | Where the Files Live | Example Branch Name |
| --- | --- | --- |
| **Public Café Website (Home / Visit / Layout)** | `client/src/honeybun/HomePage.jsx`, `Pages.jsx`, `Layout.jsx`, `data.js` | `ali-home-ui` |
| **Customer NFC Table Menu & Basket** | `client/src/Customer.jsx`, `client/src/components/CartContext.jsx`, `CustomerExtras.jsx` | `sara-nfc-menu` |
| **3D Voice AI Barista (Hasan)** | `client/src/components/Barista3DCanvas.jsx`, `BaristaVoiceAgent.jsx`, `client/api/barista-chat.js`, `client/api/tts.js` | `bilal-voice-ai` |
| **Staff POS & CRM Terminal** | `client/src/Staff.jsx`, `client/src/honeybun/staff-theme.css`, `client/lib/posReducer.js` | `hamza-pos` |
| **Optional Express Backend** | `server/` | `zain-backend` |

> **Shared files (`client/src/honeybun/honeybun.css`, `client/src/App.jsx`):** You are free to edit these too — just let the group chat know when you're working on them so two people don't edit the same lines simultaneously.

---

## 3. Automatic Antigravity Prompts for Group Members

Group members don't need to learn Git commands — just **copy, fill in the brackets, and paste into Antigravity**.

### Prompt 1 — Automatic First-Time Setup *(ONLY Enter This ONCE at First Glance — Day 1 Only!)*
> **IMPORTANT:** Paste **Prompt 1 ONLY ONCE** when you first set up the project on your laptop. Once the project is downloaded and set up, **you never need to paste Prompt 1 again** — on every future session, jump straight to **Prompt 2**!

```text
I am a team member setting up our GitHub project for the first time:
Repository: https://github.com/umer-077/WEB-PROJECT.git

Please do all of the following automatically and prevent common beginner errors:
1. Check if Git (`git --version`) and Node.js v20+ (`node --version`) are installed.
   - If Git is missing, install it automatically for me (on Windows: `winget install --id Git.Git -e --source winget`; on macOS: `brew install git`).
   - If Node.js is missing or older than v20, install Node.js LTS automatically for me (on Windows: `winget install --id OpenJS.NodeJS.LTS -e --source winget`; on macOS: `brew install node`).
   - Refresh PATH (or tell me if I need to restart Antigravity once so the newly installed `git`/`node` commands are recognized) before continuing to Step 2.
2. Check if `git config --global user.name` and `git config --global user.email` are already configured. If either is missing, ask me for my Name and GitHub username (or email) and set them automatically (using `<github-username>@users.noreply.github.com` if I prefer privacy) so Git never fails with "Committer identity unknown".
3. Clone https://github.com/umer-077/WEB-PROJECT.git into this workspace (if not already cloned), and add the folder to Git `safe.directory` if Windows reports an ownership warning.
4. Run `npm run install:all` inside the project root (on Windows PowerShell, use `npm.cmd` if `npm.ps1` is blocked by execution policy).
5. Run `npm run build` (or `npm.cmd run build`) inside `client/` to verify everything compiles cleanly.
6. Tell me the exact command to start the local website preview (`npm run dev:client`) and what URL to open.
Do NOT modify any code files yet.
```

> **Local Secrets Note:** Because `.env.local` is hidden from GitHub for security, basic pages work out-of-the-box. If a teammate needs AI Voice Barista or Staff POS login locally, the Team Lead shares only those keys privately (WhatsApp) and the teammate places them in `client/.env.local` using `client/.env.example` as a guide.

---

### Prompt 2 — Automatic End-to-End Task Prompt *(Use Every Time You Want to Make ANY Change)*
> **Full Flexibility:** You are **not** restricted to a single role or page — you can use Prompt 2 to edit, redesign, or add features **anywhere in the website** (frontend, styling, menu, voice AI, POS, or backend). Just describe what you want to change!

Replace `[YOUR-NAME]`, `[SHORT-TASK]`, and `[DESCRIBE YOUR TASK]`, then paste into Antigravity:

```text
Follow our team workflow in TEAM_COLLABORATION_GUIDE.md automatically and strictly:

STEP 1 — Sync & Create My Draft Branch:
- Verify `git config user.name` and `git config user.email` are set (if missing, ask me and configure them first so commits/rebases never fail).
- Run `git status` to make sure there are no leftover uncommitted files.
- Switch to `main` (`git checkout main`) and pull the latest approved code (`git pull origin main --rebase`).
- Create and switch to a new branch named `[YOUR-NAME]-[SHORT-TASK]` (example: `ali-menu-fix`).
- NEVER commit or push directly to `main`.

STEP 2 — Do My Task (Full Flexibility Across the Website):
[DESCRIBE WHATEVER CHANGES YOU WANT TO MAKE ANYWHERE ON THE WEBSITE]
- I have full flexibility to edit any page, component, CSS, or feature needed for the task above (no role restrictions).
- Keep edits clean and focused on what I requested — avoid breaking existing features or changing unrelated files unintentionally.
- NEVER hardcode API keys, tokens, passwords, or personal emails in any file, and NEVER touch `.env*` files.

STEP 3 — Verify & Check Safety:
- Run `npm run build` inside `client/` and fix any errors until the build succeeds cleanly.
- Check `git status` and `git diff --stat` to confirm ZERO `.env*` files or secrets are staged.
- Show me a short summary of every file changed and wait for me to say "push" (or let me preview it locally first).
```

---

### Prompt 3 — Automatically Commit, Push & Generate Pull Request Link
After checking the changes in your browser (`http://localhost:5173`), paste this into Antigravity:

```text
The changes look great. Please finish submitting my work automatically:
1. Confirm we are on my feature branch (NOT `main`).
2. Confirm `git status` contains ZERO `.env*` files, secrets, or unintended files.
3. Stage my files (`git add .`), create a clear commit describing what changed, and push my branch (`git push -u origin HEAD`).
4. Give me the exact clickable GitHub Pull Request URL (`https://github.com/umer-077/WEB-PROJECT/compare/main...<my-branch>?expand=1`) so I can open my Pull Request in one click.
```

---

### Prompt 4 — Applying Fixes After Team Lead Review
If the Team Lead requests edits on your Pull Request:

```text
The Team Lead reviewed my Pull Request on branch `[MY-BRANCH-NAME]` and asked for these fixes:
[PASTE THE TEAM LEAD'S FEEDBACK HERE]

Please:
1. Ensure we are on branch `[MY-BRANCH-NAME]` (NOT `main`).
2. Make only the requested changes.
3. Run `npm run build` inside `client/` to verify it passes.
4. Commit and push the update to `[MY-BRANCH-NAME]` (this updates my existing Pull Request automatically).
```

---

### Prompt 5 — Automatic Merge Conflict Fix
If GitHub says *"This branch has conflicts that must be resolved"*:

```text
My branch `[MY-BRANCH-NAME]` has a merge conflict with `main`.
Please fix it automatically without losing anyone's work:
1. Run `git fetch origin main` and `git merge origin/main` while on `[MY-BRANCH-NAME]`.
2. Inspect every conflict marker carefully and keep BOTH the latest `main` changes AND my new changes.
3. Run `npm run build` inside `client/` to verify zero syntax or build errors.
4. Show me a summary of what you resolved, then commit and push my branch.
```

---

## 4. How Pull Requests, Notifications & Team Lead Review Work

![How Pull Requests and Reviews Work on GitHub](docs/images/03-pull-request-review.jpg)

### How a Teammate Opens a Pull Request (2 Clicks)
1. Click the Pull Request link Antigravity prints after **Prompt 3** (or open `https://github.com/umer-077/WEB-PROJECT` and click the green **`Compare & pull request`** button in the yellow banner).
2. Add a clear title (e.g. `"Updated cafe hero banner"`) and click the green **`Create pull request`** button.
3. Paste the Pull Request link into the group chat so the Team Lead sees it immediately.

### How the Team Lead Knows a Pull Request Arrived
- **GitHub Email** sent automatically to your inbox.
- **GitHub Bell Icon 🔔** (top right) lights up with a blue dot.
- **`Pull requests` tab** on `https://github.com/umer-077/WEB-PROJECT` shows a counter badge (e.g., `Pull requests 1`).

---

### Team Lead Prompt A — Automatic AI Audit Before Merging *(Paste Into Your Antigravity!)*
Replace `[BRANCH-NAME]` with the teammate's branch shown on the Pull Request (e.g. `ali-home-ui`):

```text
A teammate opened a Pull Request from branch `[BRANCH-NAME]`.
Before I click Merge on GitHub, please run a full automatic audit:
1. Run `git fetch origin` (do NOT merge into `main` locally).
2. Show the exact list of files changed compared to `origin/main` (`git diff --stat origin/main...origin/[BRANCH-NAME]`).
3. Inspect the diff carefully for:
   - Any leaked API keys, tokens, passwords, personal emails, or `.env*` files
   - Accidental edits or deletions in unrelated files
   - Bugs, broken routes, or CSS bleeding across customer/staff pages
4. Check out `origin/[BRANCH-NAME]` temporarily, run `npm run build` inside `client/` to verify it builds with zero errors, and switch me cleanly back to `main`.
5. Give me a clear verdict:
   - **SAFE TO MERGE** (short summary of what they built), OR
   - **NEEDS FIXES** (exact bullet list I can copy-paste back to my teammate).
```

### Team Lead Prompt B — Preview Teammate's Branch Live in Your Browser *(Optional)*
```text
Fetch and switch my local folder to teammate branch `[BRANCH-NAME]` (`git fetch origin` and `git checkout [BRANCH-NAME]`) so I can preview it live in my browser. Tell me when it's ready, and when I finish testing I'll ask you to switch back to `main`.
```

### Merging Approved Changes (3 Clicks on GitHub)
1. Open **`https://github.com/umer-077/WEB-PROJECT/pulls`** and open the teammate's Pull Request.
2. Check the **Files changed** tab (green `+` = added, red `-` = removed).
3. Click the green **`Merge pull request`** → **`Confirm merge`** → *(optional)* click **`Delete branch`**.
4. Sync your own laptop with the newly merged `main`:
   ```powershell
   Set-Location "D:\zed projects\web project"
   git checkout main
   git pull origin main
   ```

---

## 5. Golden GitHub & Secret Safety Rules (Read Once, Never Break!)

![Team GitHub Safety Rules: DO vs DON'T](docs/images/04-security-do-and-dont.jpg)

1. **NEVER drag-and-drop folders onto GitHub's website ("Upload files")** — it ignores `.gitignore` and tries to upload `.env.local` and `node_modules`. Always push via **Antigravity** or **Git CLI**.
2. **NEVER push directly to `main`** — always work on your own branch and open a Pull Request.
3. **NEVER paste API keys, database secrets, or real passwords into code or markdown files** — store them only in local `.env.local` (ignored by Git) and **Vercel → Project Settings → Environment Variables**.
4. **NEVER click `"Allow Secret"`** if GitHub ever shows a Secret Scanning popup — click **`Cancel`**, remove the secret file, and tell the Team Lead immediately.
