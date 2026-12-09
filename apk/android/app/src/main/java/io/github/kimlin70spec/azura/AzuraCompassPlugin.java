package io.github.kimlin70spec.azura;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 그린 방향 화살표용. 폰 윗변이 향한 방향(진북 기준, 시계 방향 0~360도)을 "heading" 이벤트로 보낸다.
 * - 회전 벡터 센서(자력계+자이로+가속도계)는 자북 기준이라, 그 자리의 편각(GeomagneticField)을 더해 진북으로 바꾼다.
 * - 폰을 평평하게 들든 세워서 들든 같은 방향이 나오게, 윗변 방향과 뒷면 방향의 수평 성분을 더해서 쓴다.
 * - accuracy: 자력계가 알려 주는 정확도(0 믿을 수 없음, 1 낮음, 2 보통, 3 높음, -1 모름).
 * - error: 회전 벡터 센서가 스스로 추정한 방향 오차(도, 모르면 -1). GPS의 ±m와 같은 성격이다.
 * - field: 잰 자기장 세기 ÷ 그 자리의 정상 세기(모르면 -1). 1에서 많이 벗어나면 주변 쇠붙이나 자석의 영향이다.
 * 화면이 꺼지거나 앱이 뒤로 가면 센서를 끄고, 돌아오면 다시 켠다. 권한은 필요 없다.
 */
@CapacitorPlugin(name = "AzuraCompass")
public class AzuraCompassPlugin extends Plugin implements SensorEventListener {

    private SensorManager sensors;
    private Sensor rotation;
    private Sensor magnet;
    private boolean wanted = false;
    private boolean listening = false;
    private float declination = 0f;
    private int accuracy = -1;
    private boolean hasValue = false;
    private double sumSin = 0;
    private double sumCos = 0;
    private long lastSent = 0;
    private double lastHeading = -1000;
    private int lastAccuracy = -2;
    private float expected = 0f;       // 그 자리의 정상 자기장 세기(µT)
    private double field = -1;         // 잰 자기장 세기(µT, 떨림을 줄인 값)
    private double error = -1;         // 센서가 추정한 방향 오차(도)
    private final float[] matrix = new float[9];
    private final float[] vector = new float[4];

    @Override
    public void load() {
        sensors = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensors != null) {
            rotation = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            magnet = sensors.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (rotation == null) { call.reject("No compass sensor"); return; }
        final Double lat = call.getDouble("lat");
        final Double lon = call.getDouble("lon");
        if (lat != null && lon != null) {
            try {
                final GeomagneticField gf = new GeomagneticField(lat.floatValue(), lon.floatValue(), 0f, System.currentTimeMillis());
                declination = gf.getDeclination();
                expected = gf.getFieldStrength() / 1000f;          // nT → µT
            } catch (Exception e) { /* 편각을 모르면 그대로 둔다 */ }
        }
        synchronized (this) { wanted = true; register(); }
        final JSObject o = new JSObject();
        o.put("declination", declination);
        call.resolve(o);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (this) { wanted = false; unregister(); }
        call.resolve();
    }

    private void register() {
        if (listening || rotation == null) return;
        hasValue = false; field = -1; error = -1;
        sensors.registerListener(this, rotation, SensorManager.SENSOR_DELAY_UI);
        if (magnet != null) sensors.registerListener(this, magnet, SensorManager.SENSOR_DELAY_NORMAL);
        listening = true;
    }

    private void unregister() {
        if (!listening) return;
        sensors.unregisterListener(this);
        listening = false;
    }

    @Override
    protected void handleOnPause() { synchronized (this) { unregister(); } }

    @Override
    protected void handleOnResume() { synchronized (this) { if (wanted) register(); } }

    @Override
    protected void handleOnDestroy() { synchronized (this) { unregister(); } }

    @Override
    public void onAccuracyChanged(Sensor sensor, int value) {
        if (sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) accuracy = value;
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
            accuracy = event.accuracy;
            if (event.values.length >= 3) {
                final double m = Math.sqrt(event.values[0] * event.values[0] + event.values[1] * event.values[1] + event.values[2] * event.values[2]);
                field = field < 0 ? m : field + 0.2 * (m - field);
            }
            return;
        }
        if (event.sensor.getType() != Sensor.TYPE_ROTATION_VECTOR || event.values.length < 3) return;
        error = event.values.length >= 5 && event.values[4] >= 0 ? Math.toDegrees(event.values[4]) : -1;
        final int n = Math.min(event.values.length, 4);          // 일부 기기는 값을 5개 주는데 그대로 넘기면 예외가 난다
        final float[] v = n == 4 ? vector : new float[3];
        System.arraycopy(event.values, 0, v, 0, n);
        SensorManager.getRotationMatrixFromVector(matrix, v);
        // 행렬은 기기 좌표 → 세계 좌표(X 동, Y 북, Z 위). 윗변(+Y)과 뒷면(-Z)의 수평 성분을 더한다
        final double east = matrix[1] - matrix[2];
        final double north = matrix[4] - matrix[5];
        if (east * east + north * north < 1e-4) return;
        final double rad = Math.atan2(east, north);
        if (!hasValue) { sumSin = Math.sin(rad); sumCos = Math.cos(rad); hasValue = true; }
        else { sumSin += 0.2 * (Math.sin(rad) - sumSin); sumCos += 0.2 * (Math.cos(rad) - sumCos); }   // 떨림을 줄인다
        double heading = Math.toDegrees(Math.atan2(sumSin, sumCos)) + declination;
        heading = ((heading % 360) + 360) % 360;
        final long now = System.currentTimeMillis();
        double diff = Math.abs(heading - lastHeading);
        if (diff > 180) diff = 360 - diff;
        if (now - lastSent < 100) return;
        if (diff < 1 && accuracy == lastAccuracy && now - lastSent < 1000) return;
        lastSent = now; lastHeading = heading; lastAccuracy = accuracy;
        final JSObject o = new JSObject();
        o.put("heading", Math.round(heading * 10) / 10.0);
        o.put("accuracy", accuracy);
        o.put("error", error < 0 ? -1 : Math.round(error));
        o.put("field", field < 0 || expected <= 0 ? -1 : Math.round(field / expected * 100) / 100.0);
        notifyListeners("heading", o);
    }
}
