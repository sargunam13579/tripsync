package com.tripsync.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.provider.Settings;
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
public class DeviceLocationPlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> intentSenderLauncher;
    private PluginCall pendingLocationCall;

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
}
