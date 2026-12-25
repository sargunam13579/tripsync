package com.tripsync.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.LocationManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.SystemClock;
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
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.LocationRequest;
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
                        JSObject ret = new JSObject();
                        ret.put("enabled", isSystemLocationEnabled() || result.getResultCode() == Activity.RESULT_OK);
                        call.resolve(ret);
                    }
                }
            );
        }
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
        if (call != null) {
            JSObject ret = new JSObject();
            ret.put("enabled", isSystemLocationEnabled());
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
    }

    @Override
    protected void handleOnDestroy() {
        compassRequested = false;
        unregisterCompassSensors();
        super.handleOnDestroy();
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
}
