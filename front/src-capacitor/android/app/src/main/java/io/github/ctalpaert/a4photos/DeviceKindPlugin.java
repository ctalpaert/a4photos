package io.github.ctalpaert.a4photos;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tells the web side what kind of device the app runs on. On a Chromebook the
 * system photo picker only shows local files, so the app puts Google Photos first there.
 * The Android version tells whether the in-app browser tab reports its closing reliably
 * (from Android 14 on).
 */
@CapacitorPlugin(name = "DeviceKind")
public class DeviceKindPlugin extends Plugin {

    /** The system feature Android declares when it runs inside ChromeOS (ARC). */
    private static final String FEATURE_CHROME_OS = "org.chromium.arc";

    @PluginMethod
    public void get(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("chromeOs", getContext().getPackageManager().hasSystemFeature(FEATURE_CHROME_OS));
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }
}
