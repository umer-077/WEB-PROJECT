# Brew House Cafe — Team Lead Playbook (GitHub + Antigravity + PowerShell)

**Repository:** `https://github.com/umer-077/WEB-PROJECT`  
**Local Project Folder:** `D:\zed projects\web project`  
**Team Guide (for Teammates):** [TEAM_COLLABORATION_GUIDE.md](TEAM_COLLABORATION_GUIDE.md)

This playbook is written **specifically for you as the Team Lead**. Every task below gives you **two ways** to do it:
- **Option A — Antigravity Prompt** *(easiest: copy-paste into Antigravity and let it run everything for you)*
- **Option B — PowerShell Commands** *(fast direct commands you can run yourself in Windows PowerShell)*

---

## 1. Your 5 Jobs as Team Lead (Big Picture)

| # | Your Job | How Often |
| --- | --- | --- |
| **1** | **Invite teammates & turn on notifications** | Once per teammate |
| **2** | **Review Pull Requests** (check files, test build, inspect live preview) | Whenever a teammate submits work |
| **3** | **Approve & Merge (or Request Changes)** one PR at a time | After each review |
| **4** | **Sync your own laptop (`git pull`)** & make your own edits cleanly | Daily / after each merge |
| **5** | **Keep secrets safe & Vercel live site updated** | Before production deploys |

---

## 2. One-Time Setup Checklist (Do Once)

![Inviting Team Members and Cloning Setup](docs/images/01-invite-and-setup.jpg)

1. **Add each teammate on GitHub:**
   - Open `https://github.com/umer-077/WEB-PROJECT` → **Settings** → **Collaborators** → **Add people**.
   - Click **`Copy invite link`** next to each pending teammate and send it to them on WhatsApp.
2. **Turn on instant PR notifications:**
   - On your repo homepage, click **`Watch`** (top right) → select **`All Activity`**.
3. **Lock `main` *(if your repo is Public)*:**
   - Go to **Settings → Branches → Add branch protection rule** → Branch: `main` → check **Require a pull request before merging** (`1` approval) → **Save**.
4. **Configure Vercel Environment Variables *(before next live deploy)*:**
   - Open **Vercel Dashboard → `brew-house-cafe` → Settings → Environment Variables** and ensure these are set (check your local-only backup file `CONFIDENTIAL_DATA_DO_NOT_UPLOAD.md`):
     - `GROQ_API_KEY`
     - `FISH_AUDIO_API_KEY`
     - `BLOB_READ_WRITE_TOKEN`
     - `STAFF_AUTH_SECRET` *(32+ random characters)*
     - `STAFF_OWNER_PASSWORD`, `STAFF_MANAGER_PASSWORD`, `STAFF_CASHIER_PASSWORD`

---

## 3. Reviewing a Teammate's Pull Request (Step-by-Step)

![How Pull Requests and Reviews Work on GitHub](docs/images/03-pull-request-review.jpg)

When a teammate opens a Pull Request, you'll see an **Email**, a **Blue Dot on GitHub's Bell 🔔**, or a number on the **`Pull requests`** tab at `https://github.com/umer-077/WEB-PROJECT/pulls`.

### Step A: Audit Their Code (Check for Bugs, Build Errors & Leaked Secrets)

#### Option A — Using Antigravity *(Lead Prompt 1 — Recommended!)*
Replace `[BRANCH-NAME]` with the teammate's branch name shown on the Pull Request (e.g. `ali-home-ui`):
```text
A teammate opened a Pull Request from branch `[BRANCH-NAME]`.
Before I approve and merge it on GitHub, please run a full audit:
1. Run `git fetch origin` (do NOT merge into `main` locally).
2. Show me `git diff --stat origin/main...origin/[BRANCH-NAME]` so I can see every file they touched.
3. Inspect their changes carefully for:
   - Any leaked API keys, tokens, passwords, personal emails, or `.env*` files
   - Broken imports, syntax bugs, or deleted features
   - CSS bleeding between customer pages and staff POS pages
4. Temporarily check out `origin/[BRANCH-NAME]`, run `npm.cmd run build` inside `client/` to verify zero build errors, then switch me cleanly back to `main`.
5. Give me a clear verdict: **SAFE TO MERGE** (with a short summary) OR **NEEDS FIXES** (with exact bullet points I can paste to my teammate).
```

#### Option B — Using PowerShell
```powershell
Set-Location "D:\zed projects\web project"
git fetch origin
git diff --stat origin/main...origin/ali-home-ui
```
*(Replace `ali-home-ui` with the teammate's actual branch name.)*

---

### Step B: Preview Their Changes Live in Your Browser *(Optional for UI/Design Changes)*

#### Option A — Using Antigravity *(Lead Prompt 2)*
```text
Fetch and switch my local project to teammate branch `[BRANCH-NAME]` so I can preview their changes live in my browser. Start `npm.cmd run dev:client` or tell me when `http://localhost:5173` is ready. When I finish checking, I will ask you to switch back to `main`.
```

#### Option B — Using PowerShell
```powershell
Set-Location "D:\zed projects\web project"
git fetch origin
git checkout ali-home-ui
npm.cmd run dev:client
```
Open **`http://localhost:5173`** in your browser and test their changes.  
When done, press **`Ctrl + C`** in PowerShell to stop the server, then **always switch back to `main`**:
```powershell
git checkout main
```

---

### Step C: Approve & Merge ✅ OR Request Changes ❌

#### If the Pull Request IS OK ✅
1. On GitHub (bottom of the Pull Request page), click green **`Merge pull request`** → **`Confirm merge`** → **`Delete branch`**.
2. Sync your laptop with the newly merged `main` in PowerShell:
   ```powershell
   Set-Location "D:\zed projects\web project"
   git checkout main
   git pull origin main
   ```
   *(Or tell Antigravity: `"Switch to main and run git pull origin main."`)*
3. Message your group chat:
   > *"Merged [Teammate]'s Pull Request into `main`! Everyone: sync with `main` before your next task."*

#### If the Pull Request is NOT OK ❌
**Do NOT click Merge** (and do **not** click Close unless you want to completely cancel their work):
1. On the Pull Request page on GitHub, write what needs fixing in the **Conversation** comment box (or **Files changed → Review changes → Request changes**). You can copy-paste the bullet points Antigravity gave you in **Lead Prompt 1**.
2. Message your teammate:
   > *"I left feedback on your Pull Request — paste **Prompt 4** from `TEAM_COLLABORATION_GUIDE.md` into Antigravity to fix it. Your same PR will update automatically!"*
3. Once they push the fix, re-run **Step A** and merge when it looks good.

---

## 4. Managing Multiple Pull Requests Without Breaking Anything

If 2 or 3 teammates send Pull Requests on the same day, **always merge them ONE BY ONE**:
1. Review & merge the **smallest/cleanest PR first** (e.g., Ali's).
2. Check the next PR (e.g., Sara's):
   - If GitHub still shows a green **Merge pull request** button → audit & merge it!
   - If GitHub says **"This branch has conflicts that must be resolved"** → tell Sara:
     > *"Ali's PR just merged into `main`, so your PR has a quick conflict. Paste **Prompt 5** into Antigravity to blend both changes and push!"*
3. After all approved PRs for the day are merged, run `git checkout main; git pull origin main` and test the full website locally once (`npm.cmd run dev:client`).

---

## 5. Making Your Own Changes as Team Lead

### Option A — Using Antigravity *(Lead Prompt 3)*
```text
I am the Team Lead making an update on `main`:
1. Switch to `main` (`git checkout main`) and pull the latest changes (`git pull origin main --rebase`).
2. Make these changes: [DESCRIBE YOUR CHANGE HERE]
3. Verify `npm.cmd run build` passes inside `client/`.
4. Verify `git status` has ZERO `.env*` files or secrets, then commit cleanly with a clear message and tell me when it's ready for `git push origin main`.
```

### Option B — Using PowerShell (After Editing Files Yourself)
```powershell
Set-Location "D:\zed projects\web project"
git checkout main
git pull origin main --rebase
npm.cmd run build
git status
git add .
git commit -m "Describe what you changed"
git push origin main
```

---

## 6. Deploying the Latest `main` Live to Vercel

### Option A — Using Antigravity *(Lead Prompt 4)*
```text
Make sure I am on `main` with the latest code (`git pull origin main`), verify `npm.cmd run build` passes inside `client/`, and check that no secrets are exposed in tracked files. Then give me the exact PowerShell command to deploy live to Vercel.
```

### Option B — Using PowerShell
```powershell
Set-Location "D:\zed projects\web project"
git checkout main
git pull origin main
Set-Location "D:\zed projects\web project\client"
npm.cmd run build
npx --yes vercel deploy --prod --yes
```
*(Note: If you connect your GitHub repo `umer-077/WEB-PROJECT` directly inside **Vercel → Project Settings → Git** with Root Directory set to `client`, Vercel will auto-deploy every time you merge a Pull Request into `main`!)*

---

## 7. Complete PowerShell Command Reference & Emergency Rescue

![Team GitHub Safety Rules: DO vs DON'T](docs/images/04-security-do-and-dont.jpg)

### Daily PowerShell Commands
```powershell
# Move into your project folder
Set-Location "D:\zed projects\web project"

# Check which branch you're on and what changed
git status

# List all local & teammate branches
git branch -a

# See last 5 commits
git log -n 5 --oneline

# Download latest team updates without losing your local commits
git pull origin main --rebase

# Upload your commits to GitHub
git push origin main

# Run the website locally (open http://localhost:5173; Ctrl+C to stop)
npm.cmd run dev:client

# Verify the production build has zero errors
npm.cmd run build

# Open any document or folder quickly
notepad "TEAM_LEAD_PLAYBOOK.md"
explorer .
```

### Emergency Rescue Table (When Something Looks Stuck)

| What Happened | Exact PowerShell Fix |
| --- | --- |
| **`! [rejected] main -> main (fetch first)`** | `git pull origin main --rebase; git push origin main` |
| **Stuck halfway in a rebase / `"uncommitted changes"`** | `git rebase --abort` *(then run `git pull origin main --rebase` again)* |
| **Need to stop the local website server** | Press **`Ctrl + C`** inside PowerShell |
| **Accidentally edited a file and want to undo it** | `git checkout -- <file-path>` |
| **PowerShell blocks `npm` (`running scripts is disabled`)** | Use **`npm.cmd`** instead of `npm` (e.g. `npm.cmd run build`) |
| **PowerShell typing multiline commands** | Press **`Shift + Enter`** for a new line, or separate with **`;`** |
| **Git asks `"Please tell me who you are"`** | `git config --global user.name "Umer Aqeel"; git config --global user.email "umer-077@users.noreply.github.com"` |
| **GitHub shows a Secret Scanning popup** | Click **`Cancel`** — NEVER click `Allow Secret`! Remove the `.env` file and push via Git CLI/Antigravity. |
