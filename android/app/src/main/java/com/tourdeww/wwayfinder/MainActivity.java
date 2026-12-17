package com.tourdeww.wwayfinder;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RouteExportPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
