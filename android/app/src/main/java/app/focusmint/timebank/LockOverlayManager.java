package app.focusmint.timebank;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Displays a full-screen FocusMint lock overlay using WindowManager (TYPE_APPLICATION_OVERLAY)
 * whenever the user opens a blocked app with 0 available FocusMint minutes.
 */
public final class LockOverlayManager {

    public static final String EXTRA_TARGET_ROUTE = "focusmint_route";

    private final Context context;
    private final WindowManager windowManager;
    private View overlayView;
    private TextView appLabelView;
    private String currentPackage;

    public LockOverlayManager(Context context) {
        this.context = context.getApplicationContext();
        this.windowManager = (WindowManager) this.context.getSystemService(Context.WINDOW_SERVICE);
    }

    public void show(String packageName) {
        if (windowManager == null || !BlockerPrefs.hasOverlayPermission(context)) {
            return;
        }
        String appName = resolveAppLabel(packageName);
        if (overlayView != null) {
            if (!packageName.equals(currentPackage) && appLabelView != null) {
                currentPackage = packageName;
                appLabelView.setText(appName + " is locked because your FocusMint Time Wallet balance is 0 minutes.");
            }
            return;
        }

        currentPackage = packageName;
        overlayView = buildOverlayView(appName);

        int flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            flags,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.CENTER;

        try {
            windowManager.addView(overlayView, params);
        } catch (RuntimeException ex) {
            overlayView = null;
            currentPackage = null;
        }
    }

    public void dismiss() {
        if (overlayView == null || windowManager == null) {
            return;
        }
        try {
            windowManager.removeViewImmediate(overlayView);
        } catch (RuntimeException ignored) {
            // View was already detached
        } finally {
            overlayView = null;
            appLabelView = null;
            currentPackage = null;
        }
    }

    private View buildOverlayView(String appName) {
        FrameLayout root = new FrameLayout(context);
        root.setBackgroundColor(Color.parseColor("#F2090D16"));
        root.setClickable(true);
        root.setFocusable(true);
        root.setFocusableInTouchMode(true);
        root.requestFocus();
        root.setOnKeyListener((v, keyCode, event) -> {
            if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                goHome();
                return true;
            }
            return false;
        });

        LinearLayout card = new LinearLayout(context);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = dp(28);
        card.setPadding(pad, pad, pad, pad);

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#111827"));
        cardBg.setCornerRadius(dp(20));
        cardBg.setStroke(dp(1), Color.parseColor("#F59E0B"));
        card.setBackground(cardBg);

        TextView badge = new TextView(context);
        badge.setText("00:00  •  TIME'S UP");
        badge.setTextColor(Color.parseColor("#F59E0B"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        badge.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        badge.setPadding(dp(14), dp(6), dp(14), dp(6));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#33F59E0B"));
        badgeBg.setCornerRadius(dp(999));
        badgeBg.setStroke(dp(1), Color.parseColor("#F59E0B"));
        badge.setBackground(badgeBg);
        card.addView(badge);

        TextView title = new TextView(context);
        title.setText("FocusMint Lock Active");
        title.setTextColor(Color.parseColor("#F9FAFB"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(18);
        card.addView(title, titleLp);

        TextView body = new TextView(context);
        body.setText(appName + " is locked because your FocusMint Time Wallet balance is 0 minutes.");
        body.setTextColor(Color.parseColor("#9CA3AF"));
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        body.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = dp(10);
        card.addView(body, bodyLp);
        appLabelView = body;

        Button earnBtn = new Button(context);
        earnBtn.setText("Earn Minutes in FocusMint");
        earnBtn.setAllCaps(false);
        earnBtn.setTextColor(Color.parseColor("#052E16"));
        earnBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        earnBtn.setTypeface(Typeface.DEFAULT_BOLD);
        earnBtn.setPadding(dp(20), dp(14), dp(20), dp(14));
        GradientDrawable earnBg = new GradientDrawable();
        earnBg.setColor(Color.parseColor("#10B981"));
        earnBg.setCornerRadius(dp(999));
        earnBtn.setBackground(earnBg);
        earnBtn.setOnClickListener(v -> openFocusMintEarn());
        LinearLayout.LayoutParams earnLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        earnLp.topMargin = dp(24);
        card.addView(earnBtn, earnLp);

        Button homeBtn = new Button(context);
        homeBtn.setText("Go to Home Screen");
        homeBtn.setAllCaps(false);
        homeBtn.setTextColor(Color.parseColor("#D1D5DB"));
        homeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        homeBtn.setPadding(dp(20), dp(12), dp(20), dp(12));
        GradientDrawable homeBg = new GradientDrawable();
        homeBg.setColor(Color.parseColor("#1F2937"));
        homeBg.setCornerRadius(dp(999));
        homeBg.setStroke(dp(1), Color.parseColor("#374151"));
        homeBtn.setBackground(homeBg);
        homeBtn.setOnClickListener(v -> goHome());
        LinearLayout.LayoutParams homeLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        homeLp.topMargin = dp(10);
        card.addView(homeBtn, homeLp);

        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        cardLp.gravity = Gravity.CENTER;
        cardLp.leftMargin = dp(24);
        cardLp.rightMargin = dp(24);
        root.addView(card, cardLp);

        return root;
    }

    private void openFocusMintEarn() {
        dismiss();
        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra(EXTRA_TARGET_ROUTE, "/earn");
        context.startActivity(launch);
    }

    private void goHome() {
        dismiss();
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(home);
    }

    private String resolveAppLabel(String packageName) {
        try {
            PackageManager pm = context.getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(packageName, 0);
            CharSequence label = pm.getApplicationLabel(info);
            if (label != null && label.length() > 0) {
                return label.toString();
            }
        } catch (PackageManager.NameNotFoundException ignored) {
            // Fall through to friendly known package mapping
        }
        if ("com.instagram.android".equals(packageName)) return "Instagram";
        if ("com.google.android.youtube".equals(packageName)) return "YouTube";
        if ("com.zhiliaoapp.musically".equals(packageName) || "com.ss.android.ugc.trill".equals(packageName)) {
            return "TikTok";
        }
        return packageName;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.getResources().getDisplayMetrics()));
    }
}
