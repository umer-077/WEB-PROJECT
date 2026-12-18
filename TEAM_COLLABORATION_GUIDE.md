# Brew House Cafe — Team Collaboration, GitHub & Antigravity Guide

**Repository:** `https://github.com/umer-077/WEB-PROJECT`  
**Main Protected Branch:** `main` (Reviewed & merged by the Team Lead only)

This guide is written for **complete beginners**. Follow the steps in order so every group member can access the project files, make edits using **Antigravity**, and submit changes for review without breaking the live website or leaking secrets.

---

## Part 1: For the Team Lead (How to Share Access & Protect `main`)

### Step 1: Invite Your Group Members to the GitHub Repo
1. Open **`https://github.com/umer-077/WEB-PROJECT`** in your browser.
2. Click **Settings** (top tab).
3. In the left sidebar, click **Collaborators** (under *Access*).
4. Click the green **Add people** button.
5. Type your teammate's **GitHub username** or **email address** → select them → click **Add to this repository**.
6. Repeat for every group member.
7. Tell each member to check their email (or GitHub bell icon) and click **Accept invitation**.

### Step 2: Lock `main` So Changes Always Come to You First *(Recommended)*
- If your repository is **Public**:
  1. Go to **Settings** → **Branches** → **Add branch protection rule** (or **Rules → Rulesets**).
  2. Branch name pattern: `main`
  3. Check **Require a pull request before merging** and set **Required approvals** to `1`.
  4. Click **Create / Save**.
- If your repository is **Private** (on a free GitHub plan, branch locks require Pro):
  - Simply enforce the team rule: **Nobody pushes directly to `main`. Everyone creates a branch and opens a Pull Request.**

### Step 3: Send This Ready-Made Invite Message to Your Group (WhatsApp / Discord)
Copy and send this message to your group chat:

> **Brew House Cafe — Project Access & Setup**
>
> 1. Accept the GitHub collaborator invite I just sent to your email / GitHub notifications.
> 2. Repository link: `https://github.com/umer-077/WEB-PROJECT`
> 3. Make sure **Git** (`git-scm.com`) and **Node.js 20+** (`nodejs.org`) are installed on your laptop.
> 4. Open Antigravity in an empty folder and paste the **"First-Time Setup Prompt"** from `TEAM_COLLABORATION_GUIDE.md` (or run `git clone https://github.com/umer-077/WEB-PROJECT.git`).
> 5. **Important Rules:**
>    - NEVER push directly to `main`. Always create your own branch (`yourname-task`).
>    - NEVER paste or commit API keys, passwords, or `.env.local` files to GitHub.
>    - When done with a task, open a **Pull Request** on GitHub so I can review and merge it into `main`.

---

## Part 2: Divide the Project So Nobody Overwrites Each Other

Before starting, assign each teammate their own folder/files so two AI agents don't edit the same file at once:

| Area | Files Owned |
| --- | --- |
| **Public Website (Home, Visit, Layout)** | `client/src/honeybun/HomePage.jsx`, `Pages.jsx`, `Layout.jsx`, `data.js` |
| **Customer NFC Menu & Basket** | `client/src/Customer.jsx`, `client/src/components/CartContext.jsx`, `CustomerExtras.jsx` |
| **3D Voice AI Barista (Hasan)** | `client/src/components/Barista3DCanvas.jsx`, `BaristaVoiceAgent.jsx`, `client/api/barista-chat.js`, `client/api/tts.js` |
| **Staff POS & CRM Terminal** | `client/src/Staff.jsx`, `client/src/honeybun/staff-theme.css`, `client/lib/posReducer.js` |
| **Optional Express Backend** | `server/` |

> **Shared Styling Rule:** If two people need to edit `client/src/honeybun/honeybun.css` or `client/src/App.jsx`, coordinate in group chat first so only one person edits that file at a time.

---

## Part 3: Copy-Paste Antigravity Prompts for Group Members

Group members don't need to memorize Git commands — they can paste these exact prompts straight into **Antigravity**.

### Prompt 1 — First-Time Project Setup (Run Once on a Teammate's Laptop)
```text
I am joining a team project on GitHub: https://github.com/umer-077/WEB-PROJECT.git
Please help me set it up cleanly:
1. Clone the repository into this folder (if not already cloned).
2. Run `npm run install:all` to install dependencies.
3. Verify the client builds cleanly (`npm run build` inside `client/`).
4. Start the local preview (`npm run dev:client`) or tell me the exact command to open it in my browser.
Do NOT modify any code files yet.
```

*(Note: If a teammate needs AI voice chat or Staff POS login locally, the Team Lead sends them the needed keys privately via WhatsApp — never on GitHub — and they paste them into a new local file `client/.env.local` following `client/.env.example`.)*

---

### Prompt 2 — Starting a New Task / Making Edits (Use Every Time!)
Teammates replace `[YOUR-NAME]`, `[SHORT-TASK]`, and `[DESCRIBE TASK]` before pasting:

```text
Follow our team workflow strictly before editing any code:
1. Check `git status` to make sure there are no leftover unsaved changes.
2. Switch to `main` (`git checkout main`) and pull the latest team code (`git pull origin main`).
3. Create a brand new branch named `[YOUR-NAME]-[SHORT-TASK]` (example: `ali-home-banner`).
4. NEVER push or commit directly to `main`. NEVER touch or commit `.env`, `.env.local`, or API keys.
5. Only edit the files strictly needed for this task — do not refactor unrelated files.

My task is:
[DESCRIBE EXACTLY WHAT YOU WANT BUILT OR FIXED]

After making the edits:
6. Run `npm run build` inside `client/` to make sure there are zero build errors.
7. Show me `git status` and a short summary of every file you changed.
8. Wait for my confirmation before committing and pushing my branch.
```

---

### Prompt 3 — Uploading Changes for Review (After Testing Locally)
Once the teammate tests their work on `http://localhost:5173` and likes it:

```text
Everything looks good in my browser. Please:
1. Verify we are on my feature branch (NOT `main`).
2. Verify `git status` has ZERO `.env*` files, secrets, or unintended files.
3. Stage my changes (`git add .`), commit with a clear message describing what we changed, and push my branch (`git push -u origin HEAD`).
4. Give me the direct GitHub Pull Request link so I can submit it for the Team Lead to review.
```

Then the teammate opens that GitHub link and clicks the green **"Create pull request"** button.

---

### Prompt 4 — Making Fixes After the Team Lead Leaves Review Comments
If the Team Lead asks for a change on the Pull Request:

```text
The Team Lead reviewed my Pull Request on branch `[MY-BRANCH-NAME]` and requested these changes:
[PASTE THE TEAM LEAD'S FEEDBACK HERE]

Please:
1. Make sure we are on branch `[MY-BRANCH-NAME]`.
2. Apply only the requested fixes.
3. Verify `npm run build` inside `client/` passes.
4. Commit and push the update to `[MY-BRANCH-NAME]` (the existing Pull Request will update automatically).
```

---

### Prompt 5 — If a Teammate Hits a Merge Conflict
If GitHub says *"This branch has conflicts that must be resolved"*:

```text
My branch `[MY-BRANCH-NAME]` has a merge conflict with `main`.
Please:
1. Fetch the latest `main` (`git fetch origin main`).
2. Merge `origin/main` into my current branch (`git merge origin/main`).
3. Inspect every conflicted file carefully — keep both the latest `main` work AND my new changes without deleting anyone's features.
4. Run `npm run build` in `client/` to verify everything builds cleanly.
5. Show me what you resolved, then commit and push my branch.
```

---

## Part 4: Copy-Paste Antigravity Prompts for the Team Lead (Reviewing & Merging)

### Lead Prompt A — Automated AI Review Before Clicking Merge
When a teammate submits a Pull Request (for example from branch `ali-home-banner`), paste this into **your** Antigravity:

```text
A teammate submitted a Pull Request from branch `[BRANCH-NAME]` (example: `ali-home-banner`).
Before I approve and merge it on GitHub, please audit it thoroughly:
1. Run `git fetch origin` (do not merge into `main` yet).
2. Show me the full list of files changed between `origin/main` and `origin/[BRANCH-NAME]` (`git diff --stat origin/main...origin/[BRANCH-NAME]`).
3. Scan their diff for:
   - Any leaked API keys, passwords, tokens, personal emails, or `.env` files
   - Accidental edits to unrelated files or deleted features
   - Bugs, broken imports, or CSS leaking outside its scope
4. Temporarily check out `origin/[BRANCH-NAME]` and run `npm run build` inside `client/` to verify it compiles with zero errors, then switch me back to `main`.
5. Give me a clear verdict: SAFE TO MERGE or NEEDS FIXES (with exact feedback I can paste to my teammate).
```

### Lead Prompt B — Testing a Teammate's Branch Live in Your Browser
```text
Switch my local workspace to teammate branch `[BRANCH-NAME]` (`git fetch origin` then `git checkout [BRANCH-NAME]`) so I can preview their changes in my browser. Tell me when it's ready, and when I'm done I'll ask you to switch back to `main`.
```

### How to Finish Approving on GitHub (3 Clicks)
1. Open **`https://github.com/umer-077/WEB-PROJECT/pulls`** and click the teammate's Pull Request.
2. Glance at the **Files changed** tab (green `+` = added, red `-` = removed).
3. Click the green **Merge pull request** → **Confirm merge** → (optional) click **Delete branch** to keep things tidy.
4. On your laptop, update your local `main` branch:
   ```powershell
   git checkout main
   git pull origin main
   ```

---

## Part 5: Golden Security Rules (Never Break These!)
1. **Never upload folders using GitHub's website "Upload files" button** — always push via Git/Antigravity so `.gitignore` protects secret files.
2. **Never put real API keys or passwords inside `.js`, `.jsx`, `.md`, or `.html` files** — put them only in `.env.local` (for local testing) and **Vercel → Settings → Environment Variables** (for the live site).
3. **Always run `git pull` before starting new work** and always work on your own branch, never directly on `main`.
4. **Never commit `CONFIDENTIAL_DATA_DO_NOT_UPLOAD.md` or `.env.local`** — both are ignored by `.gitignore`.
