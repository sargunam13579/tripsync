package com.tripsync.app;

import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "TripSyncMain";
    private static long lastRendererRecreateMs = 0L;
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DeviceLocationPlugin.class);
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            android.webkit.WebSettings ws = getBridge().getWebView().getSettings();
            ws.setSupportZoom(false);
            ws.setBuiltInZoomControls(false);
            ws.setDisplayZoomControls(false);

            // Recover gracefully if Android kills the WebView renderer under memory pressure
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    long now = SystemClock.elapsedRealtime();
                    Log.w(TAG, "WebView render process gone (didCrash=" +
                        (detail != null && detail.didCrash()) + "), attempting recovery");
                    if (now - lastRendererRecreateMs > 3000L) {
                        lastRendererRecreateMs = now;
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                recreate();
                            }
                        });
                    }
                    return true;
                }
            });
        }

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        int barColor = Color.parseColor("#0f172a");
        getWindow().setStatusBarColor(barColor);
        getWindow().setNavigationBarColor(barColor);

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            rootView.setBackgroundColor(barColor);
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, windowInsets) -> {
                Insets sys = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
                boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
                // adjustResize already shrinks the window above the keyboard; only pad system nav bar when keyboard is closed
                int bottom = imeVisible ? 0 : sys.bottom;
                v.setPadding(sys.left, sys.top, sys.right, bottom);
                return windowInsets;
            });
        }
    }
}
