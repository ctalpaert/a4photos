package io.github.ctalpaert.a4photos;

import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must run before super.onCreate(): the bridge is built from the plugins registered so far.
        registerPlugin(DeviceKindPlugin.class);
        registerPlugin(GoogleAuthorizePlugin.class);
        registerPlugin(ImageConvertPlugin.class);
        registerPlugin(ProjectFilePlugin.class);
        super.onCreate(savedInstanceState);

        // Without a usable WebView (disabled, or being updated) BridgeActivity shows its
        // own "no WebView" screen and builds no bridge.
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }

        // The page is a print layout: text must keep its exact size whatever the system
        // font size, and small captions must not be enlarged to a minimum font size.
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setTextZoom(100);
        settings.setMinimumFontSize(1);
        settings.setMinimumLogicalFontSize(1);
    }
}
