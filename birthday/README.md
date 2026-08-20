# ארץ לעולם לא — אתר יום ההולדת

אתר סטטי, עצמאי לחלוטין. אין תלות ב-FM Stats Tracker, אין build, אין node_modules.

## איך רואים אותו

```bash
# פשוט לפתוח את הקובץ בדפדפן
open birthday/index.html

# או עם שרת מקומי (מומלץ — בשביל תמונות)
npx serve birthday
```

## איך עורכים

**כל התוכן נמצא ב-`birthday/content.js`.** זה הקובץ היחיד שצריך לגעת בו:

| שדה | מה זה |
|---|---|
| `her.name` / `her.age` | השם והגיל (הגיל קובע כמה פתקים יש בסקשן "27 דברים") |
| `event.startsAt` | תאריך ושעה בפורמט ISO — הטיימר סופר עד לשם |
| `hero` | מסך הפתיחה. `hero.subtitle` הוא אובייקט — השורה נבחרת לפי כמה ימי לוח נשארו עד `event.startsAt` (`soon`/`dayAfter`/`tomorrow`/`today`/`after`). מחרוזת רגילה במקומו = טקסט קבוע |
| `invite.rows` | השורות בכרטיס ההזמנה |
| `timeline.items` | לוח הזמנים של היום |
| `story.items` | ציר הזמן של הזוגיות — `{ date, title, text, photo? }` |
| `reasons.items` | ה-27 כרטיסים — `{ q: 'השאלה', a: 'התשובה' }`. `a` ריק = כרטיס שעוד לא מולא |
| `gallery.items` | תמונות — `{ src, caption }` |
| `greeting.paragraphs` | הברכה |
| `quotes` | שלושה ציטוטים שמופיעים בין הסקשנים |

תמונות: לשים ב-`birthday/photos/` ולהפנות אליהן כ-`photos/01.jpg`.

## מבנה

```
birthday/
├── index.html    # שלד HTML (RTL, טעינת פונטים)
├── content.js    # ← כל התוכן
├── app.js        # מנוע רינדור: בונה את הסקשנים מתוך content.js
├── styles.css    # טוקנים של עיצוב + סטיילינג
└── photos/       # תמונות לגלריה
```

`app.js` מרנדר את הסקשנים בסדר הזה: פתיחה → ספירה לאחור → הזמנה → ציטוט →
סדר היום → הסיפור שלנו → ציטוט → 27 דברים → גלריה → ברכה → ציטוט → סיום.
לשינוי הסדר או להוספת סקשן — הפונקציה `build()` בתחתית `app.js`.

## אריזה לקובץ אחד

```bash
node scripts/build-birthday.mjs
```

מייצר `birthday/dist/index.html` — קובץ HTML יחיד עם ה-CSS, ה-JS והתמונות בפנים.
נוח לשליחה בוואטסאפ, לפרסום, או להעלאה לכל אחסון סטטי.
