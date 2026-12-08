package app.focusmint.timebank;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONException;

/**
 * Capacitor plugin exposing native Android app-blocking controls to the FocusMint web dashboard:
 *  - requestPermissions()
 *  - setBlockedApps({ packages })
 *  - syncBalance({ minutes })
 *  - startMonitoring()
 *  - stopMonitoring()
 *  - getStatus()
 */
@CapacitorPlugin(
    name = "AppBlocker",
    permissions = {
        @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera"),
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class AppBlockerPlugin extends Plugin {

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "onCameraPermissionResult");
            return;
        }
        requestNotificationsOrOpenSpecialSettings(call);
    }

    @PermissionCallback
    private void onCameraPermissionResult(PluginCall call) {
        requestNotificationsOrOpenSpecialSettings(call);
    }

    private void requestNotificationsOrOpenSpecialSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationsPermissionResult");
            return;
        }
        openMissingSpecialSettingsAndResolve(getContext(), call);
    }

    @PermissionCallback
    private void onNotificationsPermissionResult(PluginCall call) {
        openMissingSpecialSettingsAndResolve(getContext(), call);
    }

    private void openMissingSpecialSettingsAndResolve(Context ctx, PluginCall call) {
        String opened = null;
        if (!BlockerPrefs.hasUsageStatsPermission(ctx)) {
            opened = "usageStats";
            openUsageAccessSettings(ctx);
        } else if (!BlockerPrefs.hasOverlayPermission(ctx)) {
            opened = "overlay";
            openOverlaySettings(ctx);
        }

        JSObject status = buildStatusObject(ctx);
        status.put("openedSettings", opened);
        call.resolve(status);
    }

    @PluginMethod
    public void setBlockedApps(PluginCall call) {
        Context ctx = getContext();
        JSArray packages = call.getArray("packages");
        Set<String> nextPackages = new HashSet<>();

        if (packages != null) {
            for (int i = 0; i < packages.length(); i++) {
                try {
                    String pkg = packages.getString(i);
                    if (pkg != null && !pkg.trim().isEmpty()) {
                        nextPackages.add(pkg.trim());
                    }
                } catch (JSONException ignored) {
                    // Skip malformed entries
                }
            }
        } else {
            nextPackages.addAll(BlockerPrefs.DEFAULT_BLOCKED_PACKAGES);
        }

        BlockerPrefs.setBlockedPackages(ctx, nextPackages);
        notifyServiceRefresh(ctx);

        JSObject res = buildStatusObject(ctx);
        call.resolve(res);
    }

    @PluginMethod
    public void syncBalance(PluginCall call) {
        Context ctx = getContext();
        Integer minsObj = call.getInt("minutes");
        int minutes = minsObj != null ? Math.max(0, minsObj) : 0;

        BlockerPrefs.setAvailableMinutes(ctx, minutes);
        notifyServiceRefresh(ctx);

        JSObject res = new JSObject();
        res.put("availableMinutes", minutes);
        res.put("monitoring", BlockerPrefs.isMonitoringEnabled(ctx));
        call.resolve(res);
    }

    @PluginMethod
    public void startMonitoring(PluginCall call) {
        Context ctx = getContext();
        if (!BlockerPrefs.hasUsageStatsPermission(ctx) || !BlockerPrefs.hasOverlayPermission(ctx)) {
            call.reject("Grant Usage Access and Display Over Other Apps permissions before starting monitoring.");
            return;
        }

        BlockerPrefs.setMonitoringEnabled(ctx, true);
        Intent intent = new Intent(ctx, AppBlockerService.class);
        intent.setAction(AppBlockerService.ACTION_START);
        ContextCompat.startForegroundService(ctx, intent);

        JSObject res = buildStatusObject(ctx);
        res.put("started", true);
        call.resolve(res);
    }

    @PluginMethod
    public void stopMonitoring(PluginCall call) {
        Context ctx = getContext();
        BlockerPrefs.setMonitoringEnabled(ctx, false);
        ctx.stopService(new Intent(ctx, AppBlockerService.class));

        JSObject res = buildStatusObject(ctx);
        res.put("started", false);
        call.resolve(res);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusObject(getContext()));
    }

    private void notifyServiceRefresh(Context ctx) {
        if (!BlockerPrefs.isMonitoringEnabled(ctx)) return;
        if (!BlockerPrefs.hasUsageStatsPermission(ctx) || !BlockerPrefs.hasOverlayPermission(ctx)) return;
        Intent intent = new Intent(ctx, AppBlockerService.class);
        intent.setAction(AppBlockerService.ACTION_REFRESH_STATE);
        ContextCompat.startForegroundService(ctx, intent);
    }

    private void openUsageAccessSettings(Context ctx) {
        Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
        } catch (RuntimeException ex) {
            Intent fallback = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(fallback);
        }
    }

    private void openOverlaySettings(Context ctx) {
        Intent intent = new Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:" + ctx.getPackageName())
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    private JSObject buildStatusObject(Context ctx) {
        boolean usageStats = BlockerPrefs.hasUsageStatsPermission(ctx);
        boolean overlay = BlockerPrefs.hasOverlayPermission(ctx);
        boolean camera = BlockerPrefs.hasCameraPermission(ctx);
        boolean notifications = BlockerPrefs.hasNotificationPermission(ctx);

        JSArray blockedArr = new JSArray();
        for (String pkg : BlockerPrefs.getBlockedPackages(ctx)) {
            blockedArr.put(pkg);
        }

        JSObject obj = new JSObject();
        obj.put("usageStats", usageStats);
        obj.put("overlay", overlay);
        obj.put("camera", camera);
        obj.put("notifications", notifications);
        obj.put("allGranted", usageStats && overlay && camera && notifications);
        obj.put("monitoring", BlockerPrefs.isMonitoringEnabled(ctx));
        obj.put("availableMinutes", BlockerPrefs.getAvailableMinutes(ctx));
        obj.put("blockedApps", blockedArr);
        return obj;
    }
}
