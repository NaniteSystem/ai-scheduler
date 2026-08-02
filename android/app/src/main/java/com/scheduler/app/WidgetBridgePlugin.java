package com.scheduler.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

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

    private static String trim(String value, int max) {
        String cleaned = value.replaceAll("\\s+", " ").trim();
        return cleaned.length() <= max ? cleaned : cleaned.substring(0, max - 1) + "…";
    }
}
