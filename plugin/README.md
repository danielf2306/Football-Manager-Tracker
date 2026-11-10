# FM Tracker Bridge — פלאגין BepInEx ל-Football Manager (FM26, FM27)

פלאגין שרץ **בתוך** Football Manager (דרך BepInEx), אוסף את נתוני המשחקים
ישירות מהמשחק ושולח אותם אוטומטית לאפליקציה ב-Render — בלי צילומי מסך ובלי OCR.

```
FM ──(BepInEx plugin)──► outbox/ בדיסק ──HTTPS + Token──► /api/plugin/* ──► אותו pipeline של העלאת צילום מסך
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

## FM27 (מגרסה 0.9.0)

אותו DLL רץ ב-FM26 וב-FM27, ומזהה לבד באיזה משחק הוא נמצא (שם המוצר מ-`<Game>_Data\app.info`, אחרת שם התיקייה). בלוג מופיע:

```
[Info :FM Tracker Bridge] Game: FM27 (Football Manager 27, build …)
```

המשחק נשלח עם כל בקשה (`User-Agent: FMTrackerBridge/0.9.0 (FM27; …)`), ולכן:

- **בחירת סייב:** כש-`Save` ריק ויש כמה סייבים, השרת בוחר את הסייב היחיד שמסומן לגרסה הזו (My Saves → גרסת המשחק). עדיף בכל זאת למלא את `Save`.
- **אזהרה:** אם הסייב שהנתונים נשלחים אליו מסומן כגרסה אחרת (FM27 ששולח לסייב FM26), מופיעה אזהרה בלוג ובמסך הפלאגין באפליקציה.
- **Discovery רץ מחדש** בהפעלה הראשונה במשחק חדש, גם עם cfg שהועתק מ-FM26. הקבצים ב-`discovery\` הם מה שצריך אם ה-hooks לא נמצאו.

**נבדק על FM27 (build 27.0.0.2486716, Unity 6000.3, BepInEx be.791):** שני ה-hooks נמצאים (`FM.Match.FullTimeState`, `SI.Bindable.Bindings.Update`), וכל השדות שה-recorder והמסכים קוראים קיימים — חוץ מ-`MatchState.Period`, שנכתב רק לקובץ הדיבאג. מ-0.9.1 הפלאגין מוצא את מחלקות המשחק בלי לסרוק את כל ה-assemblies, ולכן בלוג כבר אין את אזהרות ה-HarmonyX על `UnityEngine.CoreModule`.

**מקש ההעתקה = INS (0.9.2):** ברירת המחדל היא עכשיו INS, בהגדרה חדשה `Recorder.SendKey` (במקום `DumpKey`, שנשאר בקובץ ולא נקרא יותר). מי שרוצה מקש אחר משנה את `SendKey` (‏`0x91` = Scroll Lock, ‏`0` = כבוי).

**דו"ח המשחק של FM27 (0.9.3):** ב-FM27 הדו"ח בנוי אחרת, ו-0.9.3 קורא אותו: התוצאה, הכותרת (שחקן המשחק, אצטדיון, מאמנים, תחרות), הסטטיסטיקות של שתי הקבוצות, אריח האירועים וטבלת השחקנים (ציון, שערים, בישולים). הטבלה של FM27 מציגה קבוצה אחת ובלי כרטיסים / חילופים — אלה מגיעים מהמשחק שנקלט בשריקת הסיום. INS על **View Stats** בדו"ח מוסיף גם את הסטטיסטיקות המתקדמות.

**מעבר ל-FM27, בקצרה:**

1. באפליקציה: סייב חדש, מסומן **FM27**.
2. BepInEx 6 IL2CPP (bleeding edge) בתיקייה של FM27. אחרי הפעלה ראשונה צריכה להיות התיקייה `BepInEx\interop\`.
3. `FMTrackerBridge.dll` אל `<FM27>\BepInEx\plugins\`, ובקובץ ה-cfg: `Url`, `Token` ו-`Save` = שם הסייב של FM27.
4. ב-`LogOutput.log`: `Game: FM27`, `Sending to save #… "<הסייב החדש>"`, ו-`Screen capture armed`.
   אזהרה כמו `… not found — an FM update (or a new FM) changed it?` אומרת שהמחלקות שהפלאגין נתלה עליהן השתנו ב-FM27.
5. משחק אחד + INS על כל מסך (דו"ח, Advanced Stats, Player Stats, טבלה, סגל, היסטוריית העברות, סבב גביע).
   מה שלא נקלט: שולחים את `bindings-hotkey-*.txt` שלו + קבצי `discovery\` + `LogOutput.log`, והקריאה שלו מתעדכנת ב-`src/pluginScreens.ts`.

## האפליקציה בתוך המשחק (מגרסה 0.10.0)

עד עכשיו הפלאגין רק **קרא** מהמשחק. מ-0.10.0 הוא גם **מציג** בתוך FM את מה שהאפליקציה יודעת. שום דבר במשחק לא משתנה.

- **כפתור "Match Data" במסך ההרכבים** (Team Selection לפני משחק, בשורת הכותרת ליד Instant Result, וליד Kit Picker אם הוא מותקן). הכפתור (או **F8**) פותח חלון מעל FM עם:
  - **תחזית**: אחוזי ניצחון/תיקו/הפסד, התוצאה הסבירה ביותר ו-xG צפוי. התחזית מחושבת מהעונה שלך, השורה של היריבה בטבלה, יתרון הביתיות וההיסטוריה ביניכם.
  - **ראש בראש**: המאזן, המאזן במגרש הזה, והמפגשים האחרונים.
  - **הכובשים שלהם נגדך**, **הטבלה** (והפער ממך), **המאמן והמערכים** שלהם מולך, **השחקנים הכי טובים שלך** נגדם.
  - **אבני דרך קרובות**: שחקן שחסרים לו 1–2 שערים או בישולים למספר עגול, או שהמשחק הבא הוא ההופעה ה-50 / ה-100 שלו.
  - **"All saves"** (מ-0.10.2): כפתור בכותרת החלון שעובר לסיכום של הקבוצה שלך (למשל מכבי חיפה) מול אותה יריבה **בכל השמירות**, FM26 ו-FM27 יחד: המאזן הכולל, פירוט לפי גרסה ולפי שמירה, הניצחון הגדול וההפסד הכבד, הכובשים שלך והכובשים שלהם, והמפגשים האחרונים. "This save" חוזר לתצוגה הרגילה.
  
  החלון באנגלית כי ממשק FM מצייר עברית הפוך. הנתונים נטענים ברגע שמסך ההרכבים נפתח, כך שבדרך כלל הם כבר מוכנים כשלוחצים.
- **הודעות קופצות בתוך המשחק**: כשהאפליקציה מזהה משהו ששווה פוש (אבן דרך, שיא מועדון, רצף, שלושער), ההודעה מופיעה גם בפינה הימנית העליונה של FM לכמה שניות. היא לא חוסמת לחיצות. הודעות שגרתיות (טבלה עודכנה, סגל) לא קופצות.

הגדרות חדשות ב-cfg, בקטע `[InGame]`:

| הגדרה | ברירת מחדל | |
|---|---|---|
| `MatchDataButton` | `true` | הכפתור במסך ההרכבים |
| `MatchDataKey` | `0x77` (F8) | מקש שפותח/סוגר את החלון (`0` = כבוי) |
| `MatchDataOpensItself` | `false` | לפתוח את החלון לבד כשמגיעים למסך ההרכבים של משחק חדש |
| `PopUps` | `true` | הודעות קופצות בתוך המשחק |
| `PopUpSeconds` | `8` | כמה זמן כל הודעה נשארת |

נבנה על אותו מנגנון ש-FMKitPicker משתמש בו כדי להוסיף כפתור לממשק של FM27. ב-FM26 הכפתור אולי לא יופיע; ההודעות הקופצות לא תלויות בזה. אם משהו לא עובד, בלוג יופיע `[match data]` או `[toast]` עם הסיבה.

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

GitHub → **Actions** → **Build FM plugin** → הריצה האחרונה → **Artifacts** →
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
Url = https://fm-tracker.onrender.com
Token = <אותו PLUGIN_TOKEN מ-Render>
Save = Maccabi Haifa      # שם הסייב באפליקציה (ריק = אם יש רק סייב אחד)
```

**דו"ח עם הכרעה בפנדלים ומשחקים עם הרבה אירועים (0.8.4):** תוצאה כמו `1 - 1 p` נקראת כ-1-1, ובעיטות הפנדלים (קוד 4 = הבקיע, 5 = החטיא) לא נספרות כשערים — זה עובד כבר בשרת, גם עם גרסה קודמת של הפלאגין.
הגרסה החדשה של ה-DLL שולחת גם את שורות 11–16 של אריח ה-Match Events (FM ממספר אותן בהקסה: A–F), כך שניצחון גדול נקלט עם כל השערים,
והשליחה האוטומטית אחרי משחק שהוכרע בפנדלים מזהה את הדו"ח שלו.

**מעבר כתובת (0.8.3):** האפליקציה עברה ל-`https://fm-tracker.onrender.com`
(Render באזור Virginia, ליד מסד הנתונים). ברירת המחדל החדשה חלה רק על התקנה
חדשה — בקובץ cfg קיים צריך לשנות את שורת `Url` ידנית.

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

**מדידת זמנים (0.8.2):** כל שליחה מסומנת ברגע הלחיצה; בלוג מופיע כמה זמן לקחה (`(2.4 s)`), ובמסך הפלאגין באפליקציה כל שורה מראה כמה זמן השרת עבד, מתוכו מסד הנתונים והפושים, וכמה זמן עבר מהלחיצה עד שהגיע.

**שמירה על השרת ער (0.8.1):** כל עוד המשחק פתוח, הפלאגין "מעיר" את האפליקציה כל 5 דקות (`KeepAwakeMinutes` בהגדרות, 0 = כבוי), כדי ש-Render החינמי לא יירדם — אחרת משחק שנשלח אחרי הפסקה מחכה יותר מדקה שהשרת יעלה.

**משחק שחסר באפליקציה (0.8.0):** INS על דו"ח של משחק שלא קיים באפליקציה יוצר אותו — תוצאה, שערים עם דקות ומבשלים (מאריח ה-Match Events של הדו"ח), ציונים, דקות משחק וסטטיסטיקות. מחליף את העלאת צילומי המסך. אם השערים באריח לא מסתכמים לתוצאה — המשחק לא נוצר. פנדל לא נשמר כשער רגיל: עד שהקוד שלו באריח יאומת מול משחק אמיתי, משחק עם פנדל לא נוצר מהדו"ח (הלוג מבקש את ה-dump שלו).

**שליטה מרחוק (0.7.3):** לחיצה על המקש דרך TeamViewer / Remote Desktop קצרה מדי ולא נקלטה — עכשיו נקלטת.

**מסך Player Stats בדו"ח (0.7.2):** INS עליו מוסיף לכל שחקן xG, xA, אחוז מסירות ומרחק ריצה, מזהה FM גם למחליפים, ואת **דקות הכרטיסים** (צהוב/אדום, ליד הכרטיס בדף המשחק). שחקן שהורחק מקבל גם דקות משחק לפי דקת האדום. כשחילוף מסתיר צהוב בעמודת Time — דקת הצהוב לא ידועה.

**סטטיסטיקות לכל שחקן:** אם בדו"ח המשחק יש לשונית עם סטטיסטיקות שחקנים — פותחים אותה ולוחצים INS. כל מספר שמופיע לשחקן נשמר
(בלי לדרוס) ומוצג בטבלת **Player stats** בדף המשחק. אם לא מופיעה טבלה — שולחים את קובץ ה-`bindings-hotkey-*.txt` של אותה לחיצה.

**סיכום עונתי:** Stats ← Playing Style ← **Match stats · us vs them** — ממוצע למשחק שלנו ושל היריבות, מכל המשחקים שיש להם דו"ח מהפלאגין.

**משחקים קודמים:** במסך הפלאגין באפליקציה, **Missing in-game data** מראה אילו משחקים בעונה חסרים נתונים (ציונים, דקות, סטטיסטיקות קבוצה, Advanced Stats, סטטיסטיקות שחקנים)
ולאיזה מסך ב-FM להיכנס. פותחים את המשחק ב-FM (לוח המשחקים ← התוצאה) ולוחצים INS על כל מסך — גם הדקות נקראות מהדו"ח (דקות החילוף).
הרשימה מכסה את כל העונות בשמירה — צ'יפ לכל עונה עם מספר המשחקים שחסרים בה.
משחק מעונה קודמת שכבר קיים באפליקציה מושלם במקומו (לפי תאריך + תוצאה + יריבה). משחק שלא קיים נוצר **בעונה שהתאריך שלו נופל בה** —
לפי טווח המשחקים של כל עונה, ואחר כך לפי שם העונה ("2025/26" = 1 ביולי 2025 עד 30 ביוני 2026). תאריך שלא ברור לאיזו עונה הוא שייך — המשחק לא נוצר והלוג מסביר למה.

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
| `GameInfo.cs` | באיזה FM הפלאגין רץ (FM26 / FM27 …) — נשלח ב-User-Agent |
| `TrackerClient.cs` | תור בדיסק (`outbox/` → `sent/` / `rejected/`) + שליחה עם retry |
| `Models.cs` | מבנה ה-JSON — זהה ל-schema של השרת |
| `TypeDiscovery.cs` | מיפוי מחלקות המשחק לקובץ טקסט |
| `ScreenCapture.cs` | מחכה ל-Full-Time Report אחרי משחק ושולח את המסך; שליחת מסך במקש ההעתקה. ה-`LineFilter` חייב להיות זהה ל-`SCREEN_LINE_FILTER` בשרת |
| `MatchCapture.cs` | `Report(match)` — לכאן ה-hooks של שלב 2 ישלחו |

## FMStadiumCamera (FM27)

`plugin/FMStadiumCamera` — a small, separate plugin for custom stadium models
(FM27 Heb Stadiums). FM places its high cameras (Tactical …) for its own
stadium, so a bigger custom model can stand between the camera and the pitch
(Ramat Gan: the near stand's roof filled the screen). Each frame, after
Cinemachine has placed the camera, a camera that is high and outside the pitch
gets an oblique near plane: a vertical plane along the nearest touchline / goal
line, just short of it (`StadiumAPI.FieldBounds`) — what lies on the camera's
side of that line isn't drawn, the end stands and their fans are. (0.2 moved
the plain near plane out instead; facing the way the camera looked, it also cut
away the near half of an end stand — Sammy Ofer's away block. `[Camera] Mode =
near` brings that back.)
It also fixes FM27 Heb Stadiums' premium crowd vanishing from the second match of
a session (its draw buckets kept fan meshes Unity had unloaded): patched from
outside ([CrowdFix]), the stadium plugin's DLL untouched.
Settings in `BepInEx/config/com.fmstats.stadiumcamera.cfg` ([Camera], [CrowdFix]). Built by
`.github/workflows/build-plugin.yml` (artifact `FMStadiumCamera`).
