# Class Exam Portal

### *a.k.a. "The Lab Exam Server Nobody Can Cheat On (Ha. Ha. Good Luck, Kid.)"*

> Hi. Yes, you, reading a README. Bold choice. Most people scroll straight to the commands and then email IT.
> I'm your narrator: red suit, healing factor, zero chill. I've been asked, *politely*, to explain how this thing
> works, and to keep it "professional." So, professional-ish. Let's go. 🗡️🗡️

This is an exam website that runs **on one computer in the lab**. No cloud, no monthly bill, no
"the server is in Virginia and Virginia is having a moment." Students on the lab's Wi-Fi or Ethernet type an
address into Chrome, enter their **roll number**, and write the test. The teacher watches results come in
live, like a hawk. A hawk with a gradebook.

---

## What it does (the trailer version)

- **Question pools of any size.** Upload 200 questions; each student gets a random 75 (or whatever you pick),
  in random order, **with the options shuffled too.** Your neighbour's answer "B" is now my answer "D."
  Copying: defeated. Friendship: also slightly defeated.
- **Lockdown mode.** The test runs **full screen**. Leaving full screen, switching tabs, switching windows,
  opening a new window, reloading or closing the page → **the test is submitted. Instantly. No take-backsies.**
  (Or, if the teacher is feeling merciful, allow a set number of warnings first. She is not obligated to be merciful.)
- **No copy, no paste, no right-click,** no text selection, no shortcuts, no PrintScreen. Left click only.
  Like a medieval peasant, but with a mouse.
- **Images and PDFs inside questions.** PDFs open in a reader *inside* the page, so nobody "needs to open a
  new tab to read the case study." Nice try.
- **Optional per-student material packs.** On a test's **Materials** tab, upload a unique `.zip` per roll
  (or a zip-of-zips). That student alone gets an in-exam **Your files** browser. Leave the tab empty and the
  exam is unchanged — so one teacher can use packs and another can ignore them.
- **Roll number sign-in.** That's it. No passwords for students to forget five minutes before the exam.
- **Many courses, many tests, shared tests.** One test can be given to Section A and Section B at once, with
  one results table and a course column so you can tell the sections apart.
- **Scores right after submit.** Instant gratification. Or instant regret. Character building either way.
- **Lab-network only.** One click restricts the student page to the lab's network. People at home on the
  sofa get a polite "no."
- **The answers never reach the browser.** Grading happens on the server, so the "inspect element" kid can
  inspect all he wants.
- **Works offline** once it's set up. The lab's internet can go down mid-exam and nobody will notice, because
  nothing here needs it.

Tested with **120 students hammering Start at the same moment** on one laptop, plus a robot army driving real
Chrome to try every cheat in the book (exit full screen, alt-tab, reload, right-click, paste…). All 224 checks
pass. The robots were very disappointed.

---

## What you need

| Thing | Why |
| --- | --- |
| **One computer in the lab** (Windows, Linux or Mac) | It *is* the server. A normal laptop is plenty. |
| **[Node.js](https://nodejs.org) 20.11 or newer** (pick the LTS button) | It runs the server. Install it like any app; "Next, Next, Finish." |
| **[Git](https://git-scm.com/downloads)** | To download this repository. (Or click **Code → Download ZIP** on GitHub and unzip it. I won't tell.) |
| **Internet, once** | Only for the first setup, to download packages. After that: not needed. |
| **Chrome** on the student computers | The lockdown is built and tested for Chrome on Windows and Linux. |
| **Your passphrase** | If you want your class list loaded for you (see below). |

---

## Setup (once per computer, about 5 minutes)

Open a terminal (Windows: **Command Prompt** or **PowerShell**; Linux/Mac: **Terminal**) and run:

```bash
git clone https://github.com/being-cheema/class-exam-portal.git
```

```bash
cd class-exam-portal
```

```bash
npm run setup
```

Setup walks you through four steps, and it's chattier than I am, which is saying something:

1. **Installs packages.** Go make tea. ☕
2. **Asks for an admin password.** This guards the teacher pages. Pick a good one. "password123" is not a good
   one. I've seen your Wi-Fi password. I know your tendencies.
3. **Builds the app.** More tea.
4. **Loads your class list.** Pick your name from the list and type the **passphrase** you were sent
   privately. Your courses and students appear by themselves. Don't have a passphrase? Choose `0`, and add
   students later on the admin page by pasting a list.

> **Rather double-click than type?** Open the folder and double-click **`start-windows.bat`** (Windows),
> **`start-linux.sh`** (Linux) or **`start-mac.command`** (Mac). The first time, it runs setup for you.
> (You still need the `git clone` above, or the ZIP.)

---

## Exam day (the main event 🍿)

**1. Start the server** on the lab computer:

```bash
npm start
```

or double-click the start file. You'll see something like this:

```
────────────────────────────────────────────────────────────────
  Exam server is running.

  Students open:   http://192.168.1.20:3000
  Teacher (admin): http://192.168.1.20:3000/admin   or   http://localhost:3000/admin

  Keep this window open during the exam. Press Ctrl+C to stop.
────────────────────────────────────────────────────────────────
```

**2. Write the "Students open" address on the board.** Students type it into Chrome. Yes, the whole thing,
`http://` and the `:3000` included. Somebody will forget the `:3000`. It's always somebody.

**3. Open the admin page** (`http://localhost:3000/admin`) and sign in with your admin password.

**4. Lock it to the lab** (first time only): on the **Courses** page, in **Lab network**, click
**Allow only this lab network**. Now only computers on this network can open the student page.

**5. Open the test** when everyone is seated: go to the test and flip **Test is open**. Students press
**Start**, go full screen, and suffer. I mean *learn*.

**6. Watch the Results tab.** Live status, scores, and a list of who got flagged and why ("left full screen,"
"switched window"). If a student's test was submitted by accident (a power cut, a crashed computer, a cat),
press **Allow re-entry** and they continue with the same paper, same answers, same deadline.

**7. When it's over,** close the test and press **Export CSV** for the spreadsheet.

**8. Stop the server** with **Ctrl+C** in its window, or just close the window. Everything is already saved.

> ⚠️ **Don't let the lab computer sleep during an exam.** Turn sleep off, plug it in. A server that naps is
> called "a laptop."

---

## "Students can't connect!" (Don't panic. Panic later.)

Work down this list:

1. **Same network?** The students' computers must be on the same Wi-Fi or Ethernet as the server computer.
2. **Firewall.**
   - **Windows:** the first time you start, Windows asks whether to let **Node.js** through the firewall.
     Click **Allow**. If the lab network is marked *Public*, tick **Public** too. Missed it? Search Start for
     "Allow an app through Windows Firewall" and tick **Node.js** for both columns.
   - **Linux (Ubuntu):** `sudo ufw allow 3000/tcp`
   - **Mac:** click **Allow** when macOS asks about incoming connections.
3. **Several addresses printed?** The computer is on more than one network (VPNs count). Try the other
   addresses it lists.
4. **Guest Wi-Fi?** Many college Wi-Fi networks stop devices from talking to each other ("client
   isolation"). Use the lab's **Ethernet**, or ask IT to allow it. No code can fix this one, and believe me,
   I asked.
5. **Port already in use?** Something else is on 3000. Start on another port:
   `PORT=3001 npm start` (Windows: `set PORT=3001 && npm start`) and give students the new address.

---

## The class lists (encrypted, because I'm a professional)

This repository is **public**, but the student lists in it are **encrypted**. The files in `roster/` are
locked with AES-256-GCM, and the key comes from a passphrase via scrypt, which makes each password guess
slow and memory-hungry. Without the passphrase they are noise. Expensive noise.

- Each teacher has **her own file** and **her own passphrase**. Avisha's passphrase opens Avisha's list
  only. Srijanee's opens Srijanee's only.
- Only **roll numbers and names** are stored. Nothing else from the original spreadsheets ever made it in.
- Passphrases are **never** in this repository. They're sent to each teacher privately.
- Setup decrypts the list **in memory** and loads it into the local database. No plain-text copy is written.

**Adding a new teacher** (for whoever maintains this):

```bash
npm run seal-roster -- <short-id> "<Teacher name>" <students.csv> --code <COURSE-CODE>
```

The CSV needs `roll_number`, `name` and `course_name` columns (anything else is ignored); there's one course
per `course_name`. The new passphrase is printed and saved to `ROSTER_PASSPHRASES.txt`, which is git-ignored.
Send it to the teacher privately. Not on the class WhatsApp group. I can't believe I have to say that.

---

## Where everything lives

| What | Where | Notes |
| --- | --- | --- |
| All courses, students, questions, results | `data/` folder | A full Postgres database, built in. No install. |
| Admin password | `.env.local` | Private to this computer. Never committed. |
| Encrypted class lists | `roster/*.enc` | Safe to be public. That's the whole point. |

- **Back up (easy):** on the admin **Courses** page, press **Download backup**. Or **Save backup on this
  computer**. A backup is also written under `data/backups/` automatically when you stop the server.
- **Restore:** same page → **Restore from file…**, or pick a saved backup from the list. Instant. No terminal.
- **Back up (old-school):** stop the server and copy the `data/` folder somewhere. Done. You're a sysadmin now. 🎉
- **Start completely fresh:** stop the server and delete `data/`. (Export your results first. I'm serious.
  I've died less painfully than losing a semester of marks.)
- **Change the admin password:** run `npm run setup` again and say yes when it asks. Or read the hint on the
  admin sign-in page. Your courses stay.
- **Get updates:** `git pull`, then `npm run setup` again. Your data stays where it is.
- **Student address without squinting at the terminal:** it's also on the admin Courses page under **Exam day**.

Each teacher runs her **own copy** on her **own lab computer**, with her own password and her own class
list, so nobody sees anybody else's courses. Separate kingdoms. Peace in our time.

---

## Fine print (the honest bit)

- **A browser can't block everything.** It can't stop a phone camera, a second laptop, or a friend whispering.
  It *can* end the test the instant someone leaves it, and it logs exactly what happened. Walk around the room.
  Invigilators remain undefeated.
- **The admin pages are reachable from the lab network** (they're password-protected). Use a strong password
  and sign out when you're done.
- **Never start the server with `ALLOW_TEST_HOOKS=1` for a real exam.** That switch exists only for the
  automated tests, and the server shouts about it in capital letters if it's on.

---

## For developers (the post-credits scene)

Stack: Next.js 16 (App Router) behind a small Node server (`server.mjs`) that listens on the network, takes
each student's IP from the connection itself (so the lab restriction can't be faked with headers), and prints
the addresses. The database is [PGlite](https://pglite.dev), real Postgres compiled to WebAssembly, running
inside the same process and writing to `data/db`.

```bash
npm run dev          # development server on :3000
```

```bash
npm run typecheck
```

Run the end-to-end tests against a server started with test hooks on and its own data folder:

```bash
PORT=3100 ALLOW_TEST_HOOKS=1 DATA_DIR=./test-data npm start
```

```bash
npm run test:api       # 166 checks: courses, sharing, grading, deadlines, re-entry, lab network, 120-student burst
```

```bash
npm run test:browser   # 58 checks in real headless Chrome: every lockdown rule, autosave, PDF reader, timer
```

The tests need `ADMIN_PASSWORD` in `.env.local` and Google Chrome installed. They create their own `E2E…`
courses and students and clean up after themselves, which is more than I can say for most roommates.

### Screenshots

| Student: their tests | Student: before starting |
| --- | --- |
| ![Student tests](docs/screens/s1-student-tests.png) | ![Confirm](docs/screens/s2-student-confirm.png) |
| **Admin: a course** | **Admin: live results** |
| ![Course](docs/screens/a2-course.png) | ![Results](docs/screens/a3-test-results.png) |
| **Sharing a test** | **Shared results** |
| ![Share](docs/screens/a4-share-dialog.png) | ![Shared results](docs/screens/a5-shared-results.png) |

---

> That's it. You read a whole README. Statistically, you're a legend. Now go give an exam that nobody can
> cheat on, and if somebody somehow does, they've earned a job in cybersecurity. Which, coincidentally, is one
> of the courses. *Maximum effort.* ✌️
