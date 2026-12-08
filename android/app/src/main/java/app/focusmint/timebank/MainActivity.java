package app.focusmint.timebank;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppBlockerPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        handleTargetRouteIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleTargetRouteIntent(intent);
    }

    private void handleTargetRouteIntent(Intent intent) {
        if (intent == null) return;
        String targetRoute = intent.getStringExtra(LockOverlayManager.EXTRA_TARGET_ROUTE);
        if (targetRoute != null && targetRoute.startsWith("/") && bridge != null && bridge.getWebView() != null) {
            String safePath = targetRoute.replace("'", "");
            bridge
                .getWebView()
                .post(() ->
                    bridge
                        .getWebView()
                        .evaluateJavascript(
                            "if (window.location.pathname !== '" + safePath + "') { window.location.assign('" + safePath + "'); }",
                            null
                        )
                );
        }
    }
}
