package com.scheduler.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetBridgePlugin.class);
        rewriteShareIntent(getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onNewIntent(Intent intent) {
        // A share into an already-running app arrives here rather than onCreate.
        rewriteShareIntent(intent);
        super.onNewIntent(intent);
    }

    /**
     * J11/J12 — turn an ACTION_SEND intent into the app's own deep link.
     *
     * Capacitor only surfaces VIEW intents to the web layer (appUrlOpen), so
     * shared text would otherwise be dropped on the floor. Rewriting it here
     * means the web layer keeps a single entry point instead of growing a
     * second, Android-only path for the same job.
     */
    private void rewriteShareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;

        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        // Sharing a page usually sends its title as the subject and the bare URL
        // as the text; the title is the part a person would have typed.
        String captured = TextUtils.isEmpty(subject) ? text
            : TextUtils.isEmpty(text) ? subject
            : subject + " " + text;
        if (TextUtils.isEmpty(captured)) return;

        captured = captured.trim();
        // Long articles get shared too; a task title is not the place for them.
        if (captured.length() > 500) captured = captured.substring(0, 500);

        Uri url = new Uri.Builder()
            .scheme("nebulla")
            .authority("capture")
            .appendQueryParameter("text", captured)
            .build();

        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(url);
        intent.removeExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_SUBJECT);
        setIntent(intent);
    }
}
