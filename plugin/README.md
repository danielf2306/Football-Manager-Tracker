# FM Tracker Bridge — פלאגין BepInEx ל-FM26

פלאגין שרץ **בתוך** Football Manager 26 (דרך BepInEx), אוסף את נתוני המשחקים
ישירות מהמשחק ושולח אותם אוטומטית לאפליקציה ב-Render — בלי צילומי מסך ובלי OCR.

```
FM26 ──(BepInEx plugin)──► outbox/ בדיסק ──HTTPS + Token──► /api/plugin/* ──► אותו pipeline של העלאת צילום מסך
```

- הנתונים נכתבים קודם לתיקייה בדיסק, ונמחקים רק אחרי שהשרת אישר — אין איבוד
  כשאין אינטרנט, כשהמשחק קורס, או כשה-Render "מתעורר" (~50 שניות).
- משחק כפול לא נשמר פעמיים (השרת מזהה לפי `eventId` ולפי תאריך+תוצאה+יריב).
- כששמות שחקנים דומים לשמות קיימים, המשחק מחכה ב-**Inbox** עד שתאשר את השם —
  בדיוק כמו בהעלאת צילום מסך.

## מצב נוכחי

| שלב | מה | סטטוס |
|---|---|---|
| 1 | שרת: `/api/plugin/*` + טוקן + inbox | ✅ מוכן ונבדק |
| 1 | פלאגין: חיבור, תור שליחה, מיפוי מחלקות של המשחק (Discovery) | ✅ מוכן |
| 1.5 | Discovery v2: שדות של structs, שכבת ה-binding במלואה, סכמות ה-`*Reference` (אילו סטטיסטיקות קיימות), וצילום מצב בשריקת הסיום | ✅ גרסה 0.2.0 |
| 2a | **Match recorder** (0.3.0): בשריקת הסיום כותב ל-`matches/` את התוצאה, השחקנים (מזהה FM, מספר, שם) ואת כל ~1500 אירועי הפרשנות; וגם את עץ ה-binding של הממשק (שם הציונים והסטטיסטיקות). לא שולח עדיין | ✅ |
| 2b | מיפוי ציונים/סטטיסטיקות מעץ ה-binding + שליחה אוטומטית | ⏳ אחרי קבצי 0.3 |
| 2c | **0.5.0**: מזהי FM (שחקן + משחק), דקות משחק וחילופים נשלחים בכל משחק; מקש ההעתקה = **Scroll Lock** | ✅ |
| 3 | **0.7.0**: אחרי כל משחק — כשה-Full-Time Report נפתח, המשחק נשלח יחד עם הציונים וסטטיסטיקות הקבוצות. מקש ההעתקה (ברירת מחדל Scroll Lock, אפשר `DumpKey = 45` ל-INS) שולח גם מסכים מוכרים: דו"ח משחק (גם ישן — משלים חסרים), טבלת ליגה / שלב הליגה של UEFA, סבב נוקאאוט. בכל שליחה נקראים גם **המשחקים הקרובים** מאריח הלו"ז → כרטיס "Next matches" בבית + פוש | ✅ |
| 3.1 | **0.7.1**: מקש ההעתקה במסך **Squad → First Team** מעדכן מספרי חולצה, עמדות, מזהי FM ושם מלא (ומוסיף שחקנים חדשים); במסך **Transfers → Transfer History** — ההעברות של העונה המוצגת נכנסות להיסטוריית ההעברות (פעם אחת כל אחת) + פוש. תאריך לידה לא מופיע במסך הסגל — שחקנים בלי תאריך לידה מקבלים התראה מרוכזת אחת בפעמון, עד שמוסיפים להם תאריך ידנית | ✅ |

שלב 2 תלוי במבנה הפנימי של FM26 — שמות המחלקות שמחזיקות משחק שהסתיים,
ציונים, טבלה וכו'. את זה אפשר לדעת רק מהמשחק עצמו, ולכן הפלאגין כרגע
**ממפה** את המחלקות ושומר את המפה לקובץ.

## התקנה

### 1. בשרת (Render)

Render → השירות → **Environment** → הוסף:

```
PLUGIN_TOKEN = <מחרוזת אקראית ארוכה>
```

ליצירת מחרוזת (PowerShell):
```powershell
-join ((48..57)+(97..122) | Get-Random -Count 40 | % {[char]$_})
```

### 2. בדיקה שה-BepInEx שלך הוא גרסת IL2CPP

בתיקיית המשחק צריכה להיות תיקייה `BepInEx\interop\` (נוצרת אחרי הפעלה ראשונה
של המשחק עם BepInEx). אם היא קיימת — זה BepInEx 6 IL2CPP, וזה מה שהפלאגין צריך.

### 3. הורדת ה-DLL

GitHub → **Actions** → **Build FM26 plugin** → הריצה האחרונה → **Artifacts** →
`FMTrackerBridge` → חלץ את `FMTrackerBridge.dll` אל:

```
<FM26>\BepInEx\plugins\FMTrackerBridge.dll
```

(או לבנות לבד: `dotnet build plugin/FMTrackerBridge -c Release`)

### 4. הגדרות

הפעל את המשחק פעם אחת, סגור, ופתח את
`<FM26>\BepInEx\config\com.fmstats.trackerbridge.cfg`:

```ini
[Server]
Url = https://football-manager-tracker.onrender.com
Token = <אותו PLUGIN_TOKEN מ-Render>
Save = Maccabi Haifa      # שם הסייב באפליקציה (ריק = אם יש רק סייב אחד)
```

מגרסה 0.7.0 (שניהם פעילים רק כשיש `Token`):

```ini
[Sender]
AutoSendMatches = true   # אחרי כל משחק: מחכה ל-Full-Time Report ושולח עם הציונים (דורש Recorder.Enabled)
SendOnKey = true         # מקש ההעתקה שולח גם את המסך הנוכחי אם הוא מוכר
```

אם הדו"ח לא נפתח תוך 30 דקות (או שמשחק חדש מתחיל) — המשחק נשלח בלי ציונים,
ואפשר להשלים אחר כך: לפתוח את הדו"ח שלו וללחוץ על מקש ההעתקה.

### 5. הפעלה

פתח את המשחק וטען סייב. ב-`BepInEx\LogOutput.log` אמור להופיע:

```
[Info :FM Tracker Bridge] Connected. Save #1 "Maccabi Haifa" — active season 2026/27
[Info :FM Tracker Bridge] Type discovery: 1234 types from 12 game assemblies → ...\discovery\types-....txt
```

מגרסה 0.2.0, אחרי משחק שמסתיים (שריקת סיום) יופיע גם:

```
[Info   :FM Tracker Bridge] Full-time snapshot → ...\discovery\fulltime-....txt
```

**שלח לי את שלושת הקבצים מ-`discovery\`** — `types-*.txt`, `references-*.txt`, `fulltime-*.txt` — ממנו נכתוב את ה-hooks של שלב 2.

## סטטיסטיקות מתקדמות

כל דו"ח משחק שנשלח שומר גם את הנתונים של **שתי הקבוצות** (שלנו ושל היריבה) — הם מוצגים בדף המשחק תחת **Match stats**.
ה-Full-Time Report (נשלח אוטומטית) נותן את הבסיס; כדי לקבל גם מסירות שנוסו, מסירות מתקדמות, מסירות לשליש האחרון, בעיטות מרחוק, חסימות, קורות ונבדלים —
פותחים בדו"ח את הלשונית **Advanced Stats** ולוחצים INS. מה שכבר שמור לא נדרס.

**שליטה מרחוק (0.7.3–0.7.4):** לחיצה על המקש דרך TeamViewer / Remote Desktop קצרה מדי ולא נקלטה — עכשיו נקלטת; TeamViewer חוזר על המקש, אז רק הלחיצה הראשונה אחרי שנייה של שקט נספרת.

**מסך Player Stats בדו"ח (0.7.2):** INS עליו מוסיף לכל שחקן xG, xA, אחוז מסירות ומרחק ריצה, מזהה FM גם למחליפים, ואת **דקות הכרטיסים** (צהוב/אדום, ליד הכרטיס בדף המשחק). שחקן שהורחק מקבל גם דקות משחק לפי דקת האדום. כשחילוף מסתיר צהוב בעמודת Time — דקת הצהוב לא ידועה.

**סטטיסטיקות לכל שחקן:** אם בדו"ח המשחק יש לשונית עם סטטיסטיקות שחקנים — פותחים אותה ולוחצים INS. כל מספר שמופיע לשחקן נשמר
(בלי לדרוס) ומוצג בטבלת **Player stats** בדף המשחק. אם לא מופיעה טבלה — שולחים את קובץ ה-`bindings-hotkey-*.txt` של אותה לחיצה.

**סיכום עונתי:** Stats ← Playing Style ← **Match stats · us vs them** — ממוצע למשחק שלנו ושל היריבות, מכל המשחקים שיש להם דו"ח מהפלאגין.

**משחקים קודמים:** במסך הפלאגין באפליקציה, **Missing in-game data** מראה אילו משחקים בעונה חסרים נתונים (ציונים, דקות, סטטיסטיקות קבוצה, Advanced Stats, סטטיסטיקות שחקנים)
ולאיזה מסך ב-FM להיכנס. פותחים את המשחק ב-FM (לוח המשחקים ← התוצאה) ולוחצים INS על כל מסך — גם הדקות נקראות מהדו"ח (דקות החילוף).

## מסך הפלאגין באפליקציה

הגדרות ← **In-game plugin** ← Open (או לחיצה על פוש "An in-game match is waiting for you"):
מתי הפלאגין התחבר לאחרונה ובאיזו גרסה, משחקים שמחכים לאישור שם שחקן (בוחרים ולוחצים Confirm & save),
משחקים שנכשלו (Try again / Dismiss), ורשימה של כל מה שהגיע.

## API (לעיון)

כל הבקשות עם `Authorization: Bearer <PLUGIN_TOKEN>`.

| Route | מה |
|---|---|
| `GET /api/plugin/ping` | בדיקת חיבור + רשימת סייבים ועונה פעילה |
| `POST /api/plugin/screens` | `{ eventId, save?, trigger, match?, lines: ["path = value", ...] }` — שורות מעץ ה-binding; השרת מזהה ומפענח (`src/pluginScreens.ts`): דו"ח משחק, טבלה, סבב נוקאאוט, משחקים קרובים, סגל, היסטוריית העברות |
| `POST /api/plugin/matches` | `{ eventId, save?, seasonId?, matches: [...] }` — אותו מבנה כמו `extract_match_stats` |
| `POST /api/plugin/events/:kind` | `league_table` / `squad` / `transfers` / `discovery` / `raw` — נשמר גולמי ב-inbox עד שיהיה לו importer |
| `GET /api/plugin/activity` | סטטוס הפלאגין + מה מחכה + שורה קריאה לכל פריט (`?saveId=`) — מה שמסך הפלאגין באפליקציה מציג |
| `POST /api/plugin/inbox/:id/dismiss` | הנחת פריט תקוע בצד |
| `GET /api/plugin/inbox` | מה הגיע ומה הסטטוס (`done` / `needs_resolution` / `failed` / `rejected` / `stored`) — נפתח גם מהדפדפן כשמחוברים לאפליקציה |
| `GET /api/plugin/inbox/:id` | פריט מלא כולל ה-payload |
| `POST /api/plugin/inbox/:id/retry` | הרצה מחדש, אפשר עם `{ playerNameResolutions: { "Khalaily": "Khalaili" } }` |

## קבצים

| קובץ | תפקיד |
|---|---|
| `Plugin.cs` | נקודת כניסה, קונפיג, בדיקת חיבור |
| `TrackerClient.cs` | תור בדיסק (`outbox/` → `sent/` / `rejected/`) + שליחה עם retry |
| `Models.cs` | מבנה ה-JSON — זהה ל-schema של השרת |
| `TypeDiscovery.cs` | מיפוי מחלקות FM26 לקובץ טקסט |
| `ScreenCapture.cs` | מחכה ל-Full-Time Report אחרי משחק ושולח את המסך; שליחת מסך במקש ההעתקה. ה-`LineFilter` חייב להיות זהה ל-`SCREEN_LINE_FILTER` בשרת |
| `MatchCapture.cs` | `Report(match)` — לכאן ה-hooks של שלב 2 ישלחו |
