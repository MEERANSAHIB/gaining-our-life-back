package com.gainingourlifeback.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Local native plugins; must be registered before super.onCreate.
        registerPlugin(LifebackWidgetPlugin.class);
        registerPlugin(NativeStatePlugin.class);
        registerPlugin(LapNotificationPlugin.class);
        registerPlugin(ScreenTimePlugin.class);
        registerPlugin(FocusGuardPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
