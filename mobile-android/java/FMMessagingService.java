/*
 * Native FCM handler for FM Stats Tracker.
 *
 * Extends the Capacitor push-notifications plugin's own MessagingService so
 * the JS bridge still fires `pushNotificationReceived` (in-app pop-up + bell
 * refresh) — then, additionally, builds a NotificationCompat.MessagingStyle
 * notification with setColorized(true). Samsung One UI 7+ only paints the
 * notification background in the app's colour when the notification is a
 * conversation-shaped MessagingStyle one, so this is the only way to get a
 * visibly-green tray on those devices.
 *
 * The extra <service> tag in AndroidManifest carries an <intent-filter> with
 * a higher priority than the plugin's default so FCM routes the message here
 * instead of the plugin's built-in service. The super call keeps the JS
 * event stream intact.
 *
 * Placed in the workflow at
 *   mobile/android/app/src/main/java/com/footballmanagertracker/app/FMMessagingService.java
 */
package com.footballmanagertracker.app;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Color;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class FMMessagingService extends MessagingService {

    private static final String CHANNEL_ID = "fm-stats-default";
    private static final String FALLBACK_COLOR = "#2563EB";

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        // Let the Capacitor plugin fire `pushNotificationReceived` to JS so
        // the in-app pop-up + push history bell still refresh whenever the
        // app is running. Everything below is additive — the plugin never
        // built a system-tray notification of its own, only the JS event.
        super.onMessageReceived(remoteMessage);

        RemoteMessage.Notification notif = remoteMessage.getNotification();
        String title = (notif != null ? notif.getTitle() : null);
        if (title == null || title.isEmpty()) title = remoteMessage.getData().get("pushTitle");
        if (title == null || title.isEmpty()) title = "FM Stats Tracker";

        String body = (notif != null ? notif.getBody() : null);
        if (body == null || body.isEmpty()) body = remoteMessage.getData().get("pushBody");
        if (body == null) body = "";

        String teamColor = remoteMessage.getData().get("teamColor");
        if (teamColor == null || teamColor.isEmpty()) {
            teamColor = (notif != null ? notif.getColor() : null);
        }
        if (teamColor == null || teamColor.isEmpty()) teamColor = FALLBACK_COLOR;

        int color;
        try {
            color = Color.parseColor(teamColor);
        } catch (IllegalArgumentException e) {
            color = Color.parseColor(FALLBACK_COLOR);
        }

        // MessagingStyle needs a "sender" Person. Reusing the same identity
        // key across pushes lets Samsung group them under one conversation
        // in Edge Lighting instead of firing an animation per event.
        Person sender = new Person.Builder()
                .setName("FM Stats Tracker")
                .setKey("fm-stats-tracker-self")
                .setImportant(true)
                .build();

        NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(sender)
                .setConversationTitle(title)
                .addMessage(body, System.currentTimeMillis(), sender);

        int iconRes = getResources().getIdentifier(
                "ic_push_notification", "drawable", getPackageName());
        if (iconRes == 0) iconRes = getApplicationInfo().icon;

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent contentIntent = null;
        if (launchIntent != null) {
            // Copy every FCM data field into the intent extras so the
            // Capacitor push plugin picks them up on tap and fires the
            // pushNotificationActionPerformed event with the same data
            // map. pushClient.ts listens for that event and dispatches an
            // in-app `fm-push-tap` window event that AppV2 turns into a
            // real navigation.
            launchIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            for (java.util.Map.Entry<String, String> entry : remoteMessage.getData().entrySet()) {
                launchIntent.putExtra(entry.getKey(), entry.getValue());
            }
            // The Capacitor push-notifications plugin only recognises a
            // launch intent as a "push tap" when it carries the standard
            // FCM message-id extra (or `from`). Without them the plugin
            // treats it as a plain app launch and never fires
            // pushNotificationActionPerformed. Copy both so the tap
            // handler in pushClient.ts fires reliably.
            if (remoteMessage.getMessageId() != null) {
                launchIntent.putExtra("google.message_id", remoteMessage.getMessageId());
            }
            if (remoteMessage.getFrom() != null) {
                launchIntent.putExtra("from", remoteMessage.getFrom());
            }
            launchIntent.putExtra("google.sent_time", remoteMessage.getSentTime());
            // A per-notification request code keeps the intent unique so
            // FLAG_UPDATE_CURRENT actually refreshes extras when two
            // pushes fire in quick succession.
            int requestCode = (int) (System.currentTimeMillis() & 0x7fffffff);
            contentIntent = PendingIntent.getActivity(
                    this,
                    requestCode,
                    launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setColor(color)
                // The crucial call: Samsung tints the whole notification
                // background with `color` only when this flag is on AND the
                // style is MessagingStyle (or the notification is a
                // foreground-service one).
                .setColorized(true)
                .setStyle(style)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setContentTitle(title)
                .setContentText(body)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true);

        if (contentIntent != null) builder.setContentIntent(contentIntent);

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            int id = (int) (System.currentTimeMillis() % Integer.MAX_VALUE);
            nm.notify(id, builder.build());
        }
    }
}
