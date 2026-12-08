package app.focusmint.timebank;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.util.List;
import java.util.Set;

/**
 * Lightweight foreground service polling the active foreground app every 1.5 seconds
 * and launching the FocusMint lock overlay when a blocked app is opened with 0m balance.
 */
public class AppBlockerService extends Service {

    public static final String ACTION_START = "app.focusmint.timebank.action.START_MONITORING";
    public static final String ACTION_REFRESH_STATE = "app.focusmint.timebank.action.REFRESH_STATE";

    private static final String CHANNEL_ID = "focusmint_blocker_channel";
    private static final int NOTIFICATION_ID = 4107;
    private static final long POLL_INTERVAL_MS = 1500L;
    private static final long EVENT_LOOKBACK_MS = 10_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private LockOverlayManager overlayManager;
    private String lastForegroundPackage;
    private boolean polling;

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            if (!polling) return;
            evaluateForegroundApp();
            handler.postDelayed(this, POLL_INTERVAL_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        overlayManager = new LockOverlayManager(this);
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        if (!BlockerPrefs.isMonitoringEnabled(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && ACTION_REFRESH_STATE.equals(intent.getAction())) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, buildNotification());
            }
            evaluateForegroundApp();
        }

        if (!polling) {
            polling = true;
            handler.post(pollRunnable);
        }

        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        polling = false;
        handler.removeCallbacks(pollRunnable);
        if (overlayManager != null) {
            overlayManager.dismiss();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void evaluateForegroundApp() {
        if (!BlockerPrefs.isMonitoringEnabled(this)) {
            overlayManager.dismiss();
            return;
        }

        int balanceMins = BlockerPrefs.getAvailableMinutes(this);
        if (balanceMins > 0) {
            overlayManager.dismiss();
            return;
        }

        if (!BlockerPrefs.hasUsageStatsPermission(this) || !BlockerPrefs.hasOverlayPermission(this)) {
            overlayManager.dismiss();
            return;
        }

        String foregroundPkg = detectForegroundPackage();
        if (foregroundPkg == null) {
            return;
        }

        if (isExemptPackage(foregroundPkg)) {
            overlayManager.dismiss();
            return;
        }

        Set<String> blocked = BlockerPrefs.getBlockedPackages(this);
        if (blocked.contains(foregroundPkg)) {
            overlayManager.show(foregroundPkg);
        } else {
            overlayManager.dismiss();
        }
    }

    @SuppressWarnings("deprecation")
    private String detectForegroundPackage() {
        UsageStatsManager usm = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
        if (usm == null) return lastForegroundPackage;

        long now = System.currentTimeMillis();
        UsageEvents events = usm.queryEvents(now - EVENT_LOOKBACK_MS, now);
        if (events != null) {
            UsageEvents.Event event = new UsageEvents.Event();
            long latestTs = 0L;
            String latestPkg = null;
            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                int type = event.getEventType();
                boolean isForeground = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? (type == UsageEvents.Event.ACTIVITY_RESUMED)
                    : (type == UsageEvents.Event.MOVE_TO_FOREGROUND);
                if (isForeground && event.getTimeStamp() >= latestTs && event.getPackageName() != null) {
                    latestTs = event.getTimeStamp();
                    latestPkg = event.getPackageName();
                }
            }
            if (latestPkg != null) {
                lastForegroundPackage = latestPkg;
                return lastForegroundPackage;
            }
        }

        // Initial cold-start fallback if no foreground transition happened in the last 10 seconds
        if (lastForegroundPackage == null) {
            List<UsageStats> stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 60_000L, now);
            if (stats != null) {
                long latestUsed = 0L;
                for (UsageStats s : stats) {
                    if (s.getLastTimeUsed() > latestUsed && s.getPackageName() != null) {
                        latestUsed = s.getLastTimeUsed();
                        lastForegroundPackage = s.getPackageName();
                    }
                }
            }
        }

        return lastForegroundPackage;
    }

    private boolean isExemptPackage(String pkg) {
        return (
            getPackageName().equals(pkg) ||
            "com.android.systemui".equals(pkg) ||
            "com.android.settings".equals(pkg)
        );
    }

    private void ensureNotificationChannel() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "FocusMint App Guard",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Keeps distracting apps locked when your FocusMint balance reaches 0 minutes.");
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        int balanceMins = BlockerPrefs.getAvailableMinutes(this);
        int blockedCount = BlockerPrefs.getBlockedPackages(this).size();

        Intent openApp = new Intent(this, MainActivity.class);
        openApp.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            this,
            0,
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String contentText = balanceMins <= 0
            ? "0m available • Locking " + blockedCount + " distracting app(s)"
            : balanceMins + "m available • Guarding " + blockedCount + " app(s)";

        int iconRes = getApplicationInfo().icon != 0 ? getApplicationInfo().icon : android.R.drawable.ic_lock_idle_lock;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle("FocusMint App Guard Active")
            .setContentText(contentText)
            .setContentIntent(pi)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }
}
