# R8 rules for the release build (T11).
#
# Release builds run with minifyEnabled and shrinkResources on. Everything the
# app reaches by reflection has to be named here, because R8 cannot see those
# references: a stripped class does not fail the build, it fails on the device.

# ── Capacitor bridge ──────────────────────────────────────────────────────
# Plugins are discovered by annotation and their methods are called by name from
# JavaScript. Without this the bridge finds nothing and every native call fails
# at runtime, out of a build that compiled perfectly cleanly.
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class com.getcapacitor.** { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
  @com.getcapacitor.PluginMethod public <methods>;
}

# Plugins shipped as separate modules (notifications, haptics, app, speech).
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.getcapacitor.community.** { *; }
-keep class org.apache.cordova.** { *; }

# ── This app ──────────────────────────────────────────────────────────────
# The activity, the plugin and both widget providers are named in the manifest
# and in PendingIntents, which R8 resolves by string rather than by reference.
-keep class com.scheduler.app.MainActivity { *; }
-keep class com.scheduler.app.WidgetBridgePlugin { *; }
-keep class com.scheduler.app.TodayWidgetProvider { *; }
-keep class com.scheduler.app.QuickActionsWidgetProvider { *; }

# ── Anything the WebView calls into ──────────────────────────────────────
-keepclassmembers class * {
  @android.webkit.JavascriptInterface <methods>;
}

# ── Crash reports worth reading ──────────────────────────────────────────
# A stack trace without line numbers costs more than the few kilobytes it saves.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# The bridge reads plugin metadata from annotations at runtime.
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
