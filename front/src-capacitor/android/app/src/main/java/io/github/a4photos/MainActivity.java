package io.github.a4photos;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must run before super.onCreate(): the bridge is built from the plugins registered so far.
        registerPlugin(GoogleAuthorizePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
