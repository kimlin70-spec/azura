package io.github.kimlin70spec.azura;

import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * 음성 안내용. 안드로이드 내장 음성(TextToSpeech, 한국어)으로 한 문장을 읽는다. 권한은 필요 없다.
 * 소리는 미디어 음량으로 나가고, 말하는 동안만 다른 소리(음악)를 잠깐 줄여 달라고 요청한다.
 * 그 요청이 거절돼도(화면이 꺼진 상태 등) 말하기는 그대로 한다.
 * status(): 음성 준비 여부, 한국어 음성 유무, 미디어 음량(0~1), 배터리 최적화 예외 여부.
 */
@CapacitorPlugin(name = "AzuraVoice")
public class AzuraVoicePlugin extends Plugin {

    private final AudioAttributes attrs = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build();
    private AudioManager audio;
    private AudioFocusRequest focus;
    private TextToSpeech tts;
    private boolean ready = false;
    private boolean korean = false;
    private String pending = null;

    @Override
    public void load() {
        audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        init();
    }

    private synchronized void init() {
        ready = false;
        try {
            tts = new TextToSpeech(getContext().getApplicationContext(), this::onReady);
        } catch (Exception e) {
            tts = null;
        }
    }

    private synchronized void onReady(int status) {
        if (status != TextToSpeech.SUCCESS || tts == null) return;
        try {
            korean = tts.setLanguage(Locale.KOREAN) >= TextToSpeech.LANG_AVAILABLE;
            tts.setAudioAttributes(attrs);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { }
                @Override public void onDone(String id) { releaseFocus(); }
                @Override public void onError(String id) { releaseFocus(); }
            });
        } catch (Exception e) {
            return;
        }
        ready = true;
        if (pending != null) {
            final String text = pending;
            pending = null;
            say(text, false);
        }
    }

    /** 준비 전이면 준비되는 대로 읽는다. 엔진이 끊겨 실패하면 한 번만 다시 연결해 읽는다. */
    private synchronized void say(String text, boolean retry) {
        if (!ready || tts == null) {
            pending = text;
            if (tts == null) init();
            return;
        }
        requestFocus();
        int r;
        try {
            r = tts.speak(text, TextToSpeech.QUEUE_ADD, new Bundle(), "azura-" + System.nanoTime());
        } catch (Exception e) {
            r = TextToSpeech.ERROR;
        }
        if (r != TextToSpeech.SUCCESS) {
            releaseFocus();
            if (!retry) return;
            try { tts.shutdown(); } catch (Exception e) { /* 이미 끊김 */ }
            tts = null;
            pending = text;
            init();
        }
    }

    private void requestFocus() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || audio == null) return;
        try {
            if (focus == null) {
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attrs).build();
            }
            audio.requestAudioFocus(focus);
        } catch (Exception e) { /* 거절돼도 말하기는 한다 */ }
    }

    private void releaseFocus() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || audio == null || focus == null) return;
        try { audio.abandonAudioFocusRequest(focus); } catch (Exception e) { /* 무시 */ }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        final String text = call.getString("text", "");
        if (text == null || text.isEmpty()) { call.reject("No text"); return; }
        say(text, true);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        final JSObject o = new JSObject();
        synchronized (this) {
            o.put("ready", ready);
            if (ready) o.put("korean", korean);
        }
        try {
            final int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max > 0) o.put("volume", (double) audio.getStreamVolume(AudioManager.STREAM_MUSIC) / max);
        } catch (Exception e) { /* 음량을 모르면 뺀다 */ }
        try {
            final PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            o.put("battery", pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        } catch (Exception e) { /* 모르면 뺀다 */ }
        call.resolve(o);
    }

    /** 이 앱의 정보 화면(배터리 항목이 있는 곳)을 연다. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            final Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Cannot open settings");
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (this) {
            if (tts != null) { try { tts.shutdown(); } catch (Exception e) { /* 무시 */ } tts = null; }
            ready = false;
        }
        releaseFocus();
    }
}
