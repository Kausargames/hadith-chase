# Hadith Chase online: putting it on the internet (for complete beginners)

This guide takes you from "files on my computer" to "friends can join my game with a code".
You do not need to know how to code. Take it one step at a time. It takes about 30 to 45 minutes the first time.

**What you will end up with:** a web address like `https://hadith-chase.onrender.com`. Anyone who opens it can press
*Play online*, create a game, share a 5-letter code, and play together.

---

## What is in the folder

| File | What it is |
|---|---|
| `public/index.html` | The game page that players open (with the new "Play online" button). |
| `server.js` | The server. It keeps the rooms and connects the players. |
| `game.js` | The game rules. The server uses this to deal cards, check every move, keep each hand private and run the computer players. |
| `package.json`, `package-lock.json` | A list of the one extra tool the server needs. Render reads this automatically. |
| `public/manifest.webmanifest`, `public/icon-*.png` | Lets the game be "installed" on a phone and is needed for the Play Store later. |
| `.gitignore` | Tells GitHub which files to leave out. You can ignore it. |

---

## Part A: put the files on GitHub

GitHub is a free website that stores your files. Render will read your game from there.

1. Go to **github.com** and press **Sign up**. Create a free account and confirm your email.
2. Press the **+** at the top right, then **New repository**.
3. In **Repository name** type `hadith-chase`. Leave it on **Public** (or choose Private, both work). Do not tick any other boxes. Press **Create repository**.
4. **Unzip** the downloaded `hadith-chase-online.zip` on your computer so you can see the files.
5. On the new empty repository page, press the link **uploading an existing file**.
6. Open the unzipped folder, select **everything inside it** (the `public` folder, `game.js`, `server.js`, `package.json`, `package-lock.json`, and so on) and **drag it all into the GitHub page**. Dragging the whole `public` folder keeps its structure.
   - Do not upload a folder called `node_modules` if you see one.
7. Wait until all the files show a green tick. Scroll down and press **Commit changes**.
8. **Check:** your repository page should now list `public`, `game.js`, `package.json` and `server.js`. Open `public` and make sure `index.html` is inside it.

---

## Part B: connect it to Render

Render is the company that runs your server for free.

1. Go to **render.com** and press **Get Started**. Choose **Sign up with GitHub** (easiest) and allow it.
2. On the Render dashboard press **New +**, then **Web Service**.
3. Choose **Build and deploy from a Git repository** (it may be called "Public Git Repository" or "GitHub"). Connect your GitHub account if asked, and select the `hadith-chase` repository. Press **Connect**.
4. Fill in the settings:
   - **Name:** `hadith-chase` (this becomes part of your web address; if it is taken, add some letters)
   - **Region:** the one closest to your players
   - **Branch:** `main`
   - **Runtime / Language:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** **Free**
5. Press **Create Web Service** (or **Deploy Web Service**).
6. Render now builds your server. You will see scrolling text called the *logs*. After a few minutes it says **Live** near the top, and the logs say `Hadith Chase server listening on port ...`.
7. At the top of the page is your web address, like `https://hadith-chase.onrender.com`. Click it.
8. **Check the server is awake:** add `/ping` to the end of the address, like `https://hadith-chase.onrender.com/ping`. You should see `{"ok":true,"rooms":0}`.

---

## Part C: play with friends

1. Everyone opens your web address on their phone or computer.
2. On the home screen, pick your picture and name, then press **Play online**.
3. One person presses **Create game**. A 5-letter room code appears (for example `7KQ2M`).
4. That person presses **Share** or **Copy code** and sends it to the others.
5. The others press **Play online**, type the code, and press **Join**.
6. When everyone is in, the host (the person who created the game) chooses the options and presses **Start**:
   - **Fill empty seats with computers:** on by default. With it on, a game with 2 people and 4 seats gets 2 computer players.
   - **Players at the table:** 2, 3 or 4.
   - **Card pack:** Starter pack or Pack 2.

**Good to know**
- Each player sees only their own cards. The server never sends anyone else's hand.
- **Turn timer:** 60 seconds to play. If someone runs out of time, a computer finishes their turn (it draws, and discards down to 5 if needed).
- **Just Say No:** if you have one when someone plays an action against you, you get 10 seconds to use it.
- **If someone loses connection or leaves:** a computer plays for them. If they come back with the same device and browser, they get control again at their next turn.
- Names are picked from the list. If two players choose the same name, the second one is given a free name.

---

## The "keep it awake" part (already built in)

Render's free servers fall asleep after 15 minutes without inbound traffic. Inbound traffic means web requests *and* WebSocket messages on an existing connection. A sleeping server wakes up the next time someone connects, but that takes **about one minute**.

To stop this happening in the middle of a game, every player's screen quietly sends a tiny "still here" message **every 4 minutes** while they are in a room. Nobody notices it. When nobody is in a room for 15 minutes the server is allowed to sleep, which saves your free hours.

Things to know about the free plan:
- Free web services get **750 free hours a month** in total. One server awake around the clock uses nearly all of them. Because the game only keeps the server awake while people are playing, you should stay well inside the limit.
- When the server sleeps or restarts, **games in progress are lost** (rooms are kept in memory only). This is normal on the free plan.
- The first person to connect after a quiet spell may see "Connecting…" for up to a minute. The page keeps trying by itself.
- Render's plans and limits can change. See **render.com/docs/free** for the latest.

---

## Settings you can change without touching the code

On Render open your service, then **Environment**, then **Add Environment Variable**. Press **Save** and Render restarts the server.

| Name | What it does | Default |
|---|---|---|
| `TURN_SECONDS` | Seconds each player has per turn | `60` |
| `JSN_SECONDS` | Seconds to decide on Just Say No | `10` |
| `BOT_DELAY_MS` | Pause (in thousandths of a second) between computer moves. Lower is faster. | `900` |
| `ALLOWED_ORIGINS` | Optional. Only let these websites connect, separated by commas. Leave empty for now. | empty |

The number of players (4) is `MAX_PLAYERS` near the top of `server.js` and the list of 9 names is `NAMES` just below it.

---

## Updating the game later

1. On GitHub open the file you want to change (for example `public/index.html`) and press the pencil icon, or press **Add file > Upload files** to replace it.
2. Press **Commit changes**.
3. Render notices and redeploys by itself (watch the **Events** tab). It takes a few minutes. Players should refresh the page.

---

## If something goes wrong

| What you see | What to try |
|---|---|
| Render says **Deploy failed** | Open the **Logs** tab. Check `package.json` and `server.js` are at the top level of the repository, not inside another folder. |
| The page says **Not found** | `index.html` must be inside the `public` folder. |
| "Connecting… " for a long time | The server is waking up. Wait a minute. |
| "No game with that code" | Check the code. Games disappear when the server sleeps or restarts. Create a new one. |
| "That game has already started" | Joining is only possible before the host presses Start. |

---

## What was tested

- The game rules, the computer players, hidden hands, rejected illegal moves, Just Say No prompts, the turn timer, a player disconnecting and coming back, and a full game from room creation to the winner screen were tested on a computer with simulated players.
- It has **not** been tested on Render itself or on real phones yet. Your first real game is the final test.

---

## Later: putting it on the Play Store

The game is already prepared for this:
- It is a normal web page with an app manifest and icons (the icons are simple placeholders; replace `public/icon-192.png` and `public/icon-512.png` with real artwork).
- It talks to the server over a secure connection automatically when the address starts with `https`.
- The server address can be set in one place (`window.HC_SERVER` in `public/index.html`) so a packaged app can point at your server.

When you are ready:
1. Wrap the website as an Android app. Two common free ways: **PWABuilder** (pwabuilder.com) or **Bubblewrap**, both create a "Trusted Web Activity". **Capacitor** is another option if you want a more traditional app.
2. Create a **Google Play Console** developer account (there is a one-time registration fee).
3. Prepare the store listing: app name, description, screenshots, a feature graphic, a content rating questionnaire, and a **privacy policy** page. The game stores no accounts or personal data on the server, only a name from the list and a picture number for the length of a game.
4. Before launch, think about moving Render from Free to a paid plan. Free servers sleep, and a one-minute wait is a poor first impression for new players.
