package com.tripsync.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.MediaScannerConnection;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Display;
import android.view.Surface;
import android.view.WindowManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;

@CapacitorPlugin(name = "DeviceLocation")
public class DeviceLocationPlugin extends Plugin implements SensorEventListener {
    private ActivityResultLauncher<IntentSenderRequest> intentSenderLauncher;
    private PluginCall pendingLocationCall;

    private SensorManager sensorManager;
    private Sensor rotationSensor;
    private Sensor accelSensor;
    private Sensor magSensor;
    private boolean compassRequested = false;
    private boolean compassRegistered = false;
    private final float[] rotationMatrix = new float[9];
    private final float[] accelValues = new float[3];
    private final float[] magValues = new float[3];
    private boolean hasAccel = false;
    private boolean hasMag = false;
    private double smoothSin = 0.0;
    private double smoothCos = 0.0;
    private boolean hasSmooth = false;
    private long lastEmitMs = 0L;
    private double lastEmittedDeg = -1.0;

    private FusedLocationProviderClient fusedLocationClient;
    private LocationCallback fusedLocationCallback;
    private LocationManager systemLocationManager;
    private LocationListener hardwareGpsListener;
    private BroadcastReceiver locationModeReceiver;
    private boolean receiverRegistered = false;
    private Ringtone activeAlarmRingtone;
    private Vibrator activeAlarmVibrator;
    private Runnable alarmLoopRunnable;
    private boolean locationWatchRequested = false;
    private boolean fusedWatchRegistered = false;
    private boolean gpsWatchRegistered = false;
    private long lastHardwareGpsFixMs = 0L;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private boolean isSystemLocationEnabled() {
        Context ctx = getContext();
        if (ctx == null) return false;
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        return lm != null && LocationManagerCompat.isLocationEnabled(lm);
    }

    @Override
    public void load() {
        super.load();
        if (getBridge() != null) {
            intentSenderLauncher = getBridge().registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                result -> {
                    PluginCall call = pendingLocationCall;
                    pendingLocationCall = null;
                    if (call != null) {
                        boolean enabledNow = isSystemLocationEnabled() || result.getResultCode() == Activity.RESULT_OK;
                        if (enabledNow && locationWatchRequested) {
                            reRegisterLocationUpdates();
                        }
                        JSObject ret = new JSObject();
                        ret.put("enabled", enabledNow);
                        call.resolve(ret);
                    }
                }
            );
        }

        Context ctx = getContext();
        if (ctx != null && !receiverRegistered) {
            locationModeReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (locationWatchRequested && hasAnyLocationPermission()) {
                        mainHandler.postDelayed(() -> reRegisterLocationUpdates(), 350L);
                    }
                }
            };
            IntentFilter filter = new IntentFilter();
            filter.addAction(LocationManager.PROVIDERS_CHANGED_ACTION);
            filter.addAction(LocationManager.MODE_CHANGED_ACTION);
            try {
                ContextCompat.registerReceiver(ctx, locationModeReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
                receiverRegistered = true;
            } catch (Exception ignored) {}
        }
    }

    private boolean hasAnyLocationPermission() {
        Context ctx = getContext();
        if (ctx == null) return false;
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isValidCoordinate(double lat, double lng) {
        return !Double.isNaN(lat) && !Double.isInfinite(lat)
            && !Double.isNaN(lng) && !Double.isInfinite(lng)
            && Math.abs(lat) <= 90.0 && Math.abs(lng) <= 180.0
            && !(lat == 0.0 && lng == 0.0);
    }

    private void emitLocationFix(Location loc, String sourceTag) {
        if (loc == null) return;
        double lat = loc.getLatitude();
        double lng = loc.getLongitude();
        if (!isValidCoordinate(lat, lng)) return;

        long nowMs = SystemClock.elapsedRealtime();
        float acc = loc.hasAccuracy() ? loc.getAccuracy() : 25f;
        String prov = loc.getProvider() != null ? loc.getProvider() : sourceTag;
        if (LocationManager.GPS_PROVIDER.equals(prov) || "gps_hw".equals(sourceTag)) {
            lastHardwareGpsFixMs = nowMs;
        } else if (acc > 35f && (nowMs - lastHardwareGpsFixMs) < 4000L) {
            return;
        }

        JSObject data = new JSObject();
        data.put("latitude", lat);
        data.put("longitude", lng);
        data.put("accuracy", loc.hasAccuracy() ? (double) loc.getAccuracy() : 25.0);
        data.put("speed", loc.hasSpeed() ? (double) loc.getSpeed() : -1.0);
        data.put("bearing", loc.hasBearing() ? (double) loc.getBearing() : -1.0);
        data.put("time", loc.getTime());
        data.put("provider", prov);
        notifyListeners("locationFix", data);
    }

    @SuppressLint("MissingPermission")
    private synchronized boolean registerLocationUpdates(boolean emitLastKnown) {
        Context ctx = getContext();
        if (ctx == null || !hasAnyLocationPermission()) {
            return false;
        }

        if (fusedLocationClient == null) {
            fusedLocationClient = LocationServices.getFusedLocationProviderClient(ctx);
        }
        if (fusedLocationCallback == null) {
            fusedLocationCallback = new LocationCallback() {
                @Override
                public void onLocationResult(LocationResult locationResult) {
                    if (locationResult == null) return;
                    Location best = locationResult.getLastLocation();
                    if (best != null) {
                        emitLocationFix(best, "fused");
                    }
                }
            };
        }

        if (emitLastKnown && fusedLocationClient != null) {
            try {
                fusedLocationClient.getLastLocation().addOnSuccessListener(loc -> {
                    if (loc != null && Math.abs(System.currentTimeMillis() - loc.getTime()) < 60000L) {
                        emitLocationFix(loc, "fused_last");
                    }
                });
            } catch (Exception ignored) {}
        }

        if (!fusedWatchRegistered && fusedLocationClient != null) {
            try {
                LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
                    .setMinUpdateIntervalMillis(500L)
                    .setMaxUpdateDelayMillis(1000L)
                    .setMinUpdateDistanceMeters(0f)
                    .setWaitForAccurateLocation(false)
                    .build();
                fusedLocationClient.requestLocationUpdates(req, fusedLocationCallback, Looper.getMainLooper());
                fusedWatchRegistered = true;
            } catch (Exception ignored) {}
        }

        if (systemLocationManager == null) {
            systemLocationManager = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        }
        if (hardwareGpsListener == null) {
            hardwareGpsListener = new LocationListener() {
                @Override
                public void onLocationChanged(Location location) {
                    emitLocationFix(location, "gps_hw");
                }

                @Override
                public void onProviderEnabled(String provider) {
                    if (locationWatchRequested && hasAnyLocationPermission()) {
                        mainHandler.post(() -> registerLocationUpdates(false));
                    }
                }

                @Override
                public void onProviderDisabled(String provider) {}

                @SuppressWarnings("deprecation")
                @Override
                public void onStatusChanged(String provider, int status, Bundle extras) {}
            };
        }

        if (!gpsWatchRegistered && systemLocationManager != null) {
            try {
                if (systemLocationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    systemLocationManager.requestLocationUpdates(
                        LocationManager.GPS_PROVIDER,
                        1000L,
                        0f,
                        hardwareGpsListener,
                        Looper.getMainLooper()
                    );
                    gpsWatchRegistered = true;
                }
            } catch (Exception ignored) {}
        }

        return fusedWatchRegistered || gpsWatchRegistered;
    }

    private synchronized void unregisterLocationUpdates() {
        if (fusedLocationClient != null && fusedLocationCallback != null && fusedWatchRegistered) {
            try {
                fusedLocationClient.removeLocationUpdates(fusedLocationCallback);
            } catch (Exception ignored) {}
        }
        fusedWatchRegistered = false;

        if (systemLocationManager != null && hardwareGpsListener != null && gpsWatchRegistered) {
            try {
                systemLocationManager.removeUpdates(hardwareGpsListener);
            } catch (Exception ignored) {}
        }
        gpsWatchRegistered = false;
    }

    private synchronized void reRegisterLocationUpdates() {
        unregisterLocationUpdates();
        if (locationWatchRequested && hasAnyLocationPermission()) {
            registerLocationUpdates(true);
        }
    }

    @PluginMethod
    public void startLocationWatch(PluginCall call) {
        locationWatchRequested = true;
        if (!hasAnyLocationPermission()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", "permission");
            call.resolve(ret);
            return;
        }
        boolean active = registerLocationUpdates(true);
        JSObject ret = new JSObject();
        ret.put("started", active);
        ret.put("locationEnabled", isSystemLocationEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void stopLocationWatch(PluginCall call) {
        locationWatchRequested = false;
        unregisterLocationUpdates();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                if (enabled) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void isLocationEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", isSystemLocationEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void promptEnableLocation(PluginCall call) {
        if (isSystemLocationEnabled()) {
            JSObject ret = new JSObject();
            ret.put("enabled", true);
            call.resolve(ret);
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            JSObject ret = new JSObject();
            ret.put("enabled", false);
            call.resolve(ret);
            return;
        }

        LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5000).build();
        LocationSettingsRequest settingsReq = new LocationSettingsRequest.Builder()
            .addLocationRequest(req)
            .setAlwaysShow(true)
            .build();

        LocationServices.getSettingsClient(activity)
            .checkLocationSettings(settingsReq)
            .addOnSuccessListener(response -> {
                if (isSystemLocationEnabled()) {
                    JSObject ret = new JSObject();
                    ret.put("enabled", true);
                    call.resolve(ret);
                } else {
                    openLocationSettingsFallback(activity, call);
                }
            })
            .addOnFailureListener(e -> activity.runOnUiThread(() -> {
                if (e instanceof ResolvableApiException && intentSenderLauncher != null) {
                    try {
                        pendingLocationCall = call;
                        if (getBridge() != null) {
                            getBridge().saveCall(call);
                        }
                        IntentSenderRequest senderReq = new IntentSenderRequest.Builder(
                            ((ResolvableApiException) e).getResolution()
                        ).build();
                        intentSenderLauncher.launch(senderReq);
                        return;
                    } catch (Exception ignored) {
                        pendingLocationCall = null;
                    }
                }
                openLocationSettingsFallback(activity, call);
            }));
    }

    private void openLocationSettingsFallback(Activity activity, PluginCall call) {
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                startActivityForResult(call, intent, "onSettingsReturned");
            } catch (Exception ignored) {
                JSObject ret = new JSObject();
                ret.put("enabled", isSystemLocationEnabled());
                call.resolve(ret);
            }
        });
    }

    @ActivityCallback
    private void onSettingsReturned(PluginCall call, ActivityResult result) {
        boolean enabledNow = isSystemLocationEnabled();
        if (enabledNow && locationWatchRequested) {
            reRegisterLocationUpdates();
        }
        if (call != null) {
            JSObject ret = new JSObject();
            ret.put("enabled", enabledNow);
            call.resolve(ret);
        }
    }

    private String registerCompassSensors() {
        if (compassRegistered) {
            if (rotationSensor != null) {
                return rotationSensor.getType() == Sensor.TYPE_ROTATION_VECTOR
                    ? "rotation_vector"
                    : "geomagnetic_rotation_vector";
            }
            return "accel_mag";
        }

        Context ctx = getContext();
        if (ctx == null) return null;
        if (sensorManager == null) {
            sensorManager = (SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE);
        }
        if (sensorManager == null) return null;

        rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        String sensorName = "rotation_vector";
        if (rotationSensor == null) {
            rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
            sensorName = "geomagnetic_rotation_vector";
        }

        if (rotationSensor != null) {
            boolean ok = sensorManager.registerListener(this, rotationSensor, SensorManager.SENSOR_DELAY_GAME);
            if (ok) {
                compassRegistered = true;
                return sensorName;
            }
            rotationSensor = null;
        }

        accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        magSensor = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        if (accelSensor != null && magSensor != null) {
            hasAccel = false;
            hasMag = false;
            boolean okA = sensorManager.registerListener(this, accelSensor, SensorManager.SENSOR_DELAY_GAME);
            boolean okM = sensorManager.registerListener(this, magSensor, SensorManager.SENSOR_DELAY_GAME);
            if (okA && okM) {
                compassRegistered = true;
                return "accel_mag";
            }
            sensorManager.unregisterListener(this);
        }

        compassRegistered = false;
        return null;
    }

    private void unregisterCompassSensors() {
        if (sensorManager != null && compassRegistered) {
            sensorManager.unregisterListener(this);
        }
        compassRegistered = false;
    }

    @PluginMethod
    public void startCompass(PluginCall call) {
        compassRequested = true;
        hasSmooth = false;
        lastEmitMs = 0L;
        lastEmittedDeg = -1.0;

        String sensorName = registerCompassSensors();
        JSObject ret = new JSObject();
        ret.put("started", sensorName != null);
        ret.put("sensor", sensorName != null ? sensorName : "none");
        call.resolve(ret);
    }

    @PluginMethod
    public void stopCompass(PluginCall call) {
        compassRequested = false;
        unregisterCompassSensors();
        hasSmooth = false;
        lastEmitMs = 0L;
        lastEmittedDeg = -1.0;

        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @SuppressWarnings("deprecation")
    private int getDisplayRotationOffsetDeg() {
        Activity activity = getActivity();
        if (activity == null) return 0;
        Display display = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display = activity.getDisplay();
        } else {
            WindowManager wm = (WindowManager) activity.getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                display = wm.getDefaultDisplay();
            }
        }
        if (display == null) return 0;
        switch (display.getRotation()) {
            case Surface.ROTATION_90:
                return 90;
            case Surface.ROTATION_180:
                return 180;
            case Surface.ROTATION_270:
                return 270;
            case Surface.ROTATION_0:
            default:
                return 0;
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (!compassRequested || event == null || event.sensor == null) return;

        int type = event.sensor.getType();
        boolean matrixReady = false;
        if (type == Sensor.TYPE_ROTATION_VECTOR || type == Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) {
            SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values);
            matrixReady = true;
        } else if (type == Sensor.TYPE_ACCELEROMETER) {
            if (!hasAccel) {
                System.arraycopy(event.values, 0, accelValues, 0, 3);
                hasAccel = true;
            } else {
                for (int i = 0; i < 3; i++) {
                    accelValues[i] = accelValues[i] * 0.72f + event.values[i] * 0.28f;
                }
            }
            if (hasMag) {
                matrixReady = SensorManager.getRotationMatrix(rotationMatrix, null, accelValues, magValues);
            }
        } else if (type == Sensor.TYPE_MAGNETIC_FIELD) {
            if (!hasMag) {
                System.arraycopy(event.values, 0, magValues, 0, 3);
                hasMag = true;
            } else {
                for (int i = 0; i < 3; i++) {
                    magValues[i] = magValues[i] * 0.72f + event.values[i] * 0.28f;
                }
            }
            if (hasAccel) {
                matrixReady = SensorManager.getRotationMatrix(rotationMatrix, null, accelValues, magValues);
            }
        }

        if (!matrixReady) return;

        // Gimbal-lock-free continuous tilt-compensated horizontal heading (flat 0 deg through upright 90 deg)
        float wZ = Math.max(0f, rotationMatrix[7]);
        float east = rotationMatrix[1] + wZ * (-rotationMatrix[2]);
        float north = rotationMatrix[4] + wZ * (-rotationMatrix[5]);
        if (east * east + north * north < 1e-6f) return;

        double azimuthDeg = Math.toDegrees(Math.atan2(east, north));
        double headingDeg = ((azimuthDeg + getDisplayRotationOffsetDeg()) % 360.0 + 360.0) % 360.0;
        double rad = Math.toRadians(headingDeg);

        if (!hasSmooth) {
            smoothSin = Math.sin(rad);
            smoothCos = Math.cos(rad);
            hasSmooth = true;
        } else {
            smoothSin = smoothSin * 0.70 + Math.sin(rad) * 0.30;
            smoothCos = smoothCos * 0.70 + Math.cos(rad) * 0.30;
        }

        double filteredDeg = ((Math.toDegrees(Math.atan2(smoothSin, smoothCos))) % 360.0 + 360.0) % 360.0;
        double roundedDeg = Math.round(filteredDeg * 10.0) / 10.0;
        long now = SystemClock.elapsedRealtime();

        if (lastEmittedDeg < 0.0) {
            lastEmittedDeg = roundedDeg;
            lastEmitMs = now;
            JSObject ret = new JSObject();
            ret.put("heading", roundedDeg);
            notifyListeners("compassHeading", ret);
            return;
        }

        if (now - lastEmitMs < 30L) return;

        double rawDiff = Math.abs(roundedDeg - lastEmittedDeg);
        double shortestDiff = rawDiff > 180.0 ? 360.0 - rawDiff : rawDiff;
        if (shortestDiff < 0.4) return;

        lastEmittedDeg = roundedDeg;
        lastEmitMs = now;
        JSObject ret = new JSObject();
        ret.put("heading", roundedDeg);
        notifyListeners("compassHeading", ret);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        // No-op
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        unregisterCompassSensors();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (compassRequested && !compassRegistered) {
            registerCompassSensors();
        }
        if (locationWatchRequested && hasAnyLocationPermission()) {
            registerLocationUpdates(true);
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopAlarmInternal();
        compassRequested = false;
        unregisterCompassSensors();
        locationWatchRequested = false;
        unregisterLocationUpdates();
        if (receiverRegistered && locationModeReceiver != null && getContext() != null) {
            try {
                getContext().unregisterReceiver(locationModeReceiver);
            } catch (Exception ignored) {}
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }

    @SuppressWarnings("deprecation")
    private synchronized void stopAlarmInternal() {
        if (alarmLoopRunnable != null) {
            mainHandler.removeCallbacks(alarmLoopRunnable);
            alarmLoopRunnable = null;
        }
        if (activeAlarmRingtone != null) {
            try {
                if (activeAlarmRingtone.isPlaying()) {
                    activeAlarmRingtone.stop();
                }
            } catch (Exception ignored) {}
            activeAlarmRingtone = null;
        }
        if (activeAlarmVibrator != null) {
            try {
                activeAlarmVibrator.cancel();
            } catch (Exception ignored) {}
            activeAlarmVibrator = null;
        }
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void startAlarmSound(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(new JSObject().put("started", false));
            return;
        }
        stopAlarmInternal();

        boolean audioStarted = false;
        try {
            Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

            if (alarmUri != null) {
                Ringtone rt = RingtoneManager.getRingtone(ctx, alarmUri);
                if (rt != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        rt.setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                        );
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        rt.setLooping(true);
                    }
                    rt.play();
                    activeAlarmRingtone = rt;
                    audioStarted = true;

                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
                        alarmLoopRunnable = new Runnable() {
                            @Override
                            public void run() {
                                if (activeAlarmRingtone != null) {
                                    try {
                                        if (!activeAlarmRingtone.isPlaying()) {
                                            activeAlarmRingtone.play();
                                        }
                                    } catch (Exception ignored) {}
                                    mainHandler.postDelayed(this, 3000L);
                                }
                            }
                        };
                        mainHandler.postDelayed(alarmLoopRunnable, 3000L);
                    }
                }
            }
        } catch (Exception ignored) {}

        try {
            Vibrator vib = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vib = vm.getDefaultVibrator();
            } else {
                vib = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vib != null && vib.hasVibrator()) {
                long[] pattern = new long[]{0L, 650L, 300L, 650L, 400L};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vib.vibrate(pattern, 0);
                }
                activeAlarmVibrator = vib;
            }
        } catch (Exception ignored) {}

        JSObject ret = new JSObject();
        ret.put("started", audioStarted || activeAlarmVibrator != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAlarmSound(PluginCall call) {
        stopAlarmInternal();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveQrImage(PluginCall call) {
        String dataUrl = call.getString("dataUrl");
        String fileName = call.getString("fileName", "TripSync-QR.png");
        if (dataUrl == null || dataUrl.isEmpty()) {
            call.reject("Missing QR image data.");
            return;
        }
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Unavailable context.");
            return;
        }

        try {
            String base64Part = dataUrl.contains(",") ? dataUrl.substring(dataUrl.indexOf(',') + 1) : dataUrl;
            byte[] pngBytes = Base64.decode(base64Part, Base64.DEFAULT);
            if (pngBytes == null || pngBytes.length == 0) {
                call.reject("Invalid QR image bytes.");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = ctx.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, "image/png");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/TripSync");
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Could not create MediaStore entry.");
                    return;
                }
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        call.reject("Could not open MediaStore stream.");
                        return;
                    }
                    out.write(pngBytes);
                    out.flush();
                }
                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(uri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("location", "Pictures/TripSync/" + fileName);
                call.resolve(ret);
                return;
            }

            File dir = ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
            if (dir == null) dir = ctx.getFilesDir();
            if (!dir.exists()) dir.mkdirs();
            File outFile = new File(dir, fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(pngBytes);
                fos.flush();
            }
            MediaScannerConnection.scanFile(ctx, new String[]{outFile.getAbsolutePath()}, new String[]{"image/png"}, null);

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("location", outFile.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Failed to save QR image.");
        }
    }

    @PluginMethod
    public void openExternalUri(PluginCall call) {
        String uriStr = call.getString("uri", "");
        String title = call.getString("chooserTitle", "Pay with UPI");
        if (uriStr == null || uriStr.trim().isEmpty()) {
            call.reject("URI is required.");
            return;
        }
        try {
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(uriStr.trim()));
            viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Intent chooser = Intent.createChooser(viewIntent, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("launched", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("launched", false);
            ret.put("error", e.getMessage() != null ? e.getMessage() : "No compatible UPI app found.");
            call.resolve(ret);
        }
    }
}
