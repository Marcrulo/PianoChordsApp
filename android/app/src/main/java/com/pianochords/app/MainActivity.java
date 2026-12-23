package com.pianochords.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.pianochords.app.ytaudio.YtAudioPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(YtAudioPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
