package com.scheduler.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;

/**
 * Bridge for the home-screen "Today" widget: the web app pushes a snapshot of
 * today's agenda here; we persist it in SharedPreferences and refresh the widget.
 *
 * Also carries the dynamic launcher shortcuts (J10), which are the same kind of
 * thing — a small projection of today's plan onto a system surface.
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    static final String PREFS = "nebulla_widget";

    @PluginMethod
    public void setToday(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString("date", call.getString("date", ""));
        e.putString("lines", call.getString("lines", ""));
        e.putString("empty", call.getString("empty", ""));
        e.apply();
        TodayWidgetProvider.updateAll(ctx);
        call.resolve();
    }

    /**
     * J10 — today's tasks as long-press shortcuts on the launcher icon.
     *
     * These sit alongside the three static ones from shortcuts.xml. The launcher
     * shows a limited number of both combined, so the caller sends a short list
     * and we replace the whole set each time rather than accumulating stale
     * entries pointing at tasks that are long done.
     */
    @PluginMethod
    public void setTaskShortcuts(PluginCall call) {
        Context ctx = getContext();
        JSArray items = call.getArray("items");
        List<ShortcutInfoCompat> shortcuts = new ArrayList<>();

        try {
            List<Object> list = items == null ? new ArrayList<>() : items.toList();
            int max = Math.min(list.size(), Math.max(0, ShortcutManagerCompat.getMaxShortcutCountPerActivity(ctx) - 3));
            for (int i = 0; i < max; i++) {
                JSObject item = JSObject.fromJSONObject(new org.json.JSONObject(list.get(i).toString()));
                String id = item.getString("id", "");
                String title = item.getString("title", "");
                if (id.isEmpty() || title.isEmpty()) continue;

                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("nebulla://task/" + id));
                intent.setPackage(ctx.getPackageName());
                intent.setClass(ctx, MainActivity.class);

                shortcuts.add(new ShortcutInfoCompat.Builder(ctx, "task-" + id)
                    .setShortLabel(trim(title, 24))
                    .setLongLabel(trim(title, 48))
                    .setIcon(IconCompat.createWithResource(ctx, R.drawable.ic_shortcut_today))
                    .setIntent(intent)
                    .build());
            }
            ShortcutManagerCompat.removeAllDynamicShortcuts(ctx);
            if (!shortcuts.isEmpty()) ShortcutManagerCompat.addDynamicShortcuts(ctx, shortcuts);
        } catch (Exception ignored) {
            // Shortcuts are a nicety; a launcher that refuses them must not take
            // the app down with it.
        }
        call.resolve();
    }

    /**
     * C13 — is Android allowed to defer this app's alarms to save battery?
     *
     * Reported rather than acted on: the app asks nothing here, it only tells
     * the user why a reminder might arrive late and offers the screen where
     * that can be changed.
     */
    @PluginMethod
    public void batteryOptimized(PluginCall call) {
        JSObject result = new JSObject();
        try {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            result.put("optimized", pm != null && !pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        } catch (Exception e) {
            // An OEM that hides this is not a reason to show a warning we cannot
            // substantiate, so treat "unknown" as "nothing to report".
            result.put("optimized", false);
        }
        call.resolve(result);
    }

    /** Open the system screen where battery optimisation is granted (C13). */
    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) { }
        call.resolve();
    }

    /**
     * C17 — sound and vibration for a channel belong to Android, not to us: once
     * a channel exists its sound is fixed, and the system screen is the only
     * honest place to change it.
     */
    @PluginMethod
    public void openChannelSettings(PluginCall call) {
        String channelId = call.getString("channelId", "reminders");
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                intent.putExtra(Settings.EXTRA_CHANNEL_ID, channelId);
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) { }
        call.resolve();
    }

    private static String trim(String value, int max) {
        String cleaned = value.replaceAll("\\s+", " ").trim();
        return cleaned.length() <= max ? cleaned : cleaned.substring(0, max - 1) + "…";
    }
}
