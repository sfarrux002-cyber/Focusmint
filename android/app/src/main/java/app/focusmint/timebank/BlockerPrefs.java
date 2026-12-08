package app.focusmint.timebank;

import android.Manifest;
import android.app.AppOpsManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * SharedPreferences-backed state and permission checks for the FocusMint Android App Blocker.
 */
public final class BlockerPrefs {

    private static final String PREFS_NAME = "focusmint_blocker_prefs";
    private static final String KEY_AVAILABLE_MINUTES = "available_minutes";
    private static final String KEY_BLOCKED_PACKAGES = "blocked_packages";
    private static final String KEY_MONITORING_ENABLED = "monitoring_enabled";

    public static final Set<String> DEFAULT_BLOCKED_PACKAGES = Collections.unmodifiableSet(
        new HashSet<>(
            Arrays.asList(
                "com.instagram.android",
                "com.google.android.youtube",
                "com.zhiliaoapp.musically",
                "com.ss.android.ugc.trill"
            )
        )
    );

    private BlockerPrefs() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static int getAvailableMinutes(Context context) {
        return Math.max(0, prefs(context).getInt(KEY_AVAILABLE_MINUTES, 0));
    }

    public static void setAvailableMinutes(Context context, int minutes) {
        prefs(context).edit().putInt(KEY_AVAILABLE_MINUTES, Math.max(0, minutes)).apply();
    }

    public static Set<String> getBlockedPackages(Context context) {
        Set<String> stored = prefs(context).getStringSet(KEY_BLOCKED_PACKAGES, null);
        if (stored == null) {
            return new HashSet<>(DEFAULT_BLOCKED_PACKAGES);
        }
        return new HashSet<>(stored);
    }

    public static void setBlockedPackages(Context context, Set<String> packages) {
        Set<String> cleaned = new HashSet<>();
        if (packages != null) {
            for (String pkg : packages) {
                if (pkg != null) {
                    String trimmed = pkg.trim();
                    if (!trimmed.isEmpty()) {
                        cleaned.add(trimmed);
                    }
                }
            }
        }
        prefs(context).edit().putStringSet(KEY_BLOCKED_PACKAGES, cleaned).apply();
    }

    public static boolean isMonitoringEnabled(Context context) {
        return prefs(context).getBoolean(KEY_MONITORING_ENABLED, false);
    }

    public static void setMonitoringEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_MONITORING_ENABLED, enabled).apply();
    }

    @SuppressWarnings("deprecation")
    public static boolean hasUsageStatsPermission(Context context) {
        AppOpsManager appOps = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
        if (appOps == null) return false;
        int mode;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            mode = appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        } else {
            mode = appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    public static boolean hasOverlayPermission(Context context) {
        return Settings.canDrawOverlays(context);
    }

    public static boolean hasCameraPermission(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    public static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return (
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        );
    }
}
