package space.reely.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The Reely Android TV app: the website at ?tv=1 in a full-screen WebView,
 * driven by the remote.
 *
 * It is deliberately a thin shell (no Gradle, no AndroidX): the site's own
 * TV mode (lib/tv-mode.ts + components/tv/tv-remote.tsx) owns focus while
 * browsing, and this class owns what the web cannot do on a TV box:
 *
 *   - Back: native fullscreen video first, then window.__reelyTvBack() (closes
 *     the player or a dialog, or steps through SPA history), then WebView
 *     history, then leaves the app.
 *   - Media keys: offered to window.__reelyTvMedia(), which steers the Reely
 *     Player. When it declines (an embed is playing), the key goes to the page.
 *   - Sign-in: Google OAuth cannot complete inside a WebView with no browser,
 *     so navigating to /api/auth/google opens a native device-code dialog
 *     (the same endpoints the Kodi add-on uses) and injects the session
 *     cookie the API returns.
 *
 * URL shape and cookie names are the contract with lib/auth/device.ts and
 * lib/auth/session.ts; change those together.
 */
public final class MainActivity extends Activity {
    private static final String START_URL = "https://www.reely.space/?tv=1";
    private static final String SITE_ORIGIN = "https://www.reely.space";
    private static final String TV_USER_AGENT = "ReelyTV/1.0";
    /** 90 days, matching SESSION_TTL_MS in lib/auth/session.ts. */
    private static final String SESSION_MAX_AGE_SECONDS = "7776000";
    private static final long DEFAULT_POLL_INTERVAL_MS = 5000L;
    private static final long DEFAULT_LINK_TTL_MS = 10L * 60L * 1000L;
    private static final String CONNECTION_ERROR =
            "Could not reach Reely. Check the connection and try again.";
    /** The oldest Chrome the site's stylesheet (Tailwind 4) renders in. */
    private static final int MIN_WEBVIEW = 111;

    private FrameLayout root;
    private WebView webView;
    private View customView;
    private View messageView;
    private String currentUrl = START_URL;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private Handler handler;
    private AlertDialog linkDialog;
    private TextView linkCodeView;
    private TextView linkStatusView;
    private String deviceCode;
    private long linkExpiresAt;
    private long pollIntervalMs = DEFAULT_POLL_INTERVAL_MS;
    private int linkGeneration;
    private boolean linkApproved;
    private Object api33BackCallback;

    private final Runnable pollTask = new Runnable() {
        @Override
        public void run() {
            pollDeviceLink(linkGeneration);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        handler = new Handler(Looper.getMainLooper());

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        createWebView();
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 33) {
            BackInvoked.register(this);
        }
        hideSystemBars();
        openStartPage(resolveStartUrl(getIntent()));
    }

    private void openStartPage(final String url) {
        currentUrl = url;
        int version = webViewVersion();
        if (version >= MIN_WEBVIEW) {
            webView.loadUrl(url);
            return;
        }
        showMessage(
                "This TV's web engine is too old for Reely (version " + version
                        + ", it needs " + MIN_WEBVIEW + "). Update Android System WebView in the"
                        + " TV's app store, or the TV's own software, then open Reely again.",
                "Open it anyway",
                () -> webView.loadUrl(url));
    }

    private int webViewVersion() {
        Matcher chrome = Pattern.compile("Chrome/(\\d+)")
                .matcher(webView.getSettings().getUserAgentString());
        return chrome.find() ? Integer.parseInt(chrome.group(1)) : MIN_WEBVIEW;
    }

    /** Covers the page when there is nothing worth showing behind it. */
    private void showMessage(String text, String action, final Runnable onAction) {
        hideMessage();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.BLACK);
        box.setPadding(dp(96), dp(48), dp(96), dp(48));

        TextView message = new TextView(this);
        message.setText(text);
        message.setTextColor(Color.WHITE);
        message.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        message.setGravity(Gravity.CENTER);
        message.setLineSpacing(0f, 1.2f);
        message.setPadding(0, 0, 0, dp(24));
        box.addView(message);

        Button button = new Button(this);
        button.setText(action);
        button.setAllCaps(false);
        button.setOnClickListener(v -> {
            hideMessage();
            onAction.run();
        });
        box.addView(button, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        messageView = box;
        root.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        button.requestFocus();
    }

    private void hideMessage() {
        if (messageView == null) return;
        root.removeView(messageView);
        messageView = null;
        if (webView != null) webView.requestFocus();
    }

    /** A wrong clock fails every certificate, and TV boxes often have one. */
    private void showLoadError() {
        showMessage(
                "Reely could not load. Check that the TV is online and that its date and time are right.",
                "Try again",
                () -> webView.loadUrl(currentUrl));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        hideSystemBars();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (handler != null) handler.removeCallbacks(pollTask);
        linkGeneration++;
        if (linkDialog != null) {
            try {
                linkDialog.dismiss();
            } catch (Exception ignored) {
            }
            linkDialog = null;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            BackInvoked.unregister(this);
        }
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        hideSystemBars();
        if (linkDialog == null && messageView == null && webView != null) webView.requestFocus();
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (isMediaKey(event.getKeyCode())) {
            // A held key repeats some 20 times a second; one press is one action.
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                sendMediaKey(event.getKeyCode());
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /** A media key name understood by window.__reelyTvMedia (components/tv/tv-remote.tsx). */
    private static String mediaActionForKeyCode(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                return "toggle";
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                return "play";
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                return "pause";
            case KeyEvent.KEYCODE_MEDIA_STOP:
                return "stop";
            // Fire TV remotes carry these two and not NEXT / PREVIOUS.
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                return "next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                return "prev";
            default:
                return null;
        }
    }

    private static boolean isMediaKey(int keyCode) {
        return mediaActionForKeyCode(keyCode) != null;
    }

    private void sendMediaKey(final int keyCode) {
        final String action = mediaActionForKeyCode(keyCode);
        if (action == null || webView == null) return;
        webView.evaluateJavascript(
                "(function(){try{return !!(window.__reelyTvMedia&&window.__reelyTvMedia('"
                        + action + "'))}catch(e){return false}})()",
                value -> {
                    if ("true".equals(value) || webView == null) return;
                    // Straight to the WebView, so this never comes back through
                    // dispatchKeyEvent above.
                    webView.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
                    webView.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyCode));
                });
    }

    private void createWebView() {
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        webView.setBackgroundColor(Color.BLACK);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // The Reely Player starts on a press of play, not on a second tap inside the iframe.
        settings.setMediaPlaybackRequiresUserGesture(false);
        // Third-party players open adverts in new windows. With this on, each one
        // asks onCreateWindow first, which never makes one; with it off they
        // would load over Reely itself.
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " " + TV_USER_AGENT);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new ReelyWebViewClient());
        webView.setWebChromeClient(new ReelyWebChromeClient());
        root.addView(webView, 0);
    }

    /**
     * Lets local builds be exercised against `pnpm dev` over `adb reverse`
     * without making the shipped app open arbitrary pages: only Reely over
     * HTTPS, or localhost/emulator loopback, are accepted from the intent.
     */
    private static String resolveStartUrl(Intent intent) {
        if (intent != null) {
            String override = intent.getStringExtra("start_url");
            if (override != null) {
                Uri uri = Uri.parse(override);
                String scheme = uri.getScheme();
                String host = uri.getHost();
                if (host != null) {
                    String lowerHost = host.toLowerCase(Locale.US);
                    boolean local = "localhost".equals(lowerHost)
                            || "127.0.0.1".equals(lowerHost)
                            || "10.0.2.2".equals(lowerHost);
                    boolean reely = "reely.space".equals(lowerHost)
                            || lowerHost.endsWith(".reely.space");
                    if (local && ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))) {
                        return override;
                    }
                    if (reely && "https".equalsIgnoreCase(scheme)) {
                        return override;
                    }
                }
            }
        }
        return START_URL;
    }

    private static boolean isReelyHost(String host) {
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.US);
        return "reely.space".equals(lower) || lower.endsWith(".reely.space");
    }

    /**
     * A link off the site, handed to whatever browser the TV has. Never while a
     * title is playing: then it is an embed steering the page to an advert.
     */
    private void openExternal(final Uri uri) {
        if (webView == null) return;
        webView.evaluateJavascript("document.body.dataset.playerOpen==='1'", value -> {
            if (!"false".equals(value)) return;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException | SecurityException noBrowser) {
                Toast.makeText(this, "Open this on your phone: " + uri.getHost(), Toast.LENGTH_LONG)
                        .show();
            }
        });
    }

    private boolean handleUri(Uri uri, boolean mainFrame) {
        if (!mainFrame || uri == null) return false;
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if ("javascript".equalsIgnoreCase(scheme)
                || "about".equalsIgnoreCase(scheme)
                || "data".equalsIgnoreCase(scheme)
                || "blob".equalsIgnoreCase(scheme)) {
            return false;
        }
        // intent:, market: and the rest only ever come from an advert.
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return true;
        if (isReelyHost(host)) {
            if ("/api/auth/google".equals(uri.getPath())) {
                final View anchor = root;
                anchor.post(new Runnable() {
                    @Override
                    public void run() {
                        showTvSignIn();
                    }
                });
                return true;
            }
            return false;
        }
        openExternal(uri);
        return true;
    }

    /** The site owns Back first; only an unhandled Back leaves the page or app. */
    private void handleBack() {
        if (linkDialog != null && linkDialog.isShowing()) {
            linkDialog.dismiss();
            return;
        }
        if (customView != null) {
            hideCustomView();
            return;
        }
        final WebView view = webView;
        if (view == null || messageView != null) {
            finish();
            return;
        }
        view.evaluateJavascript(
                "(function(){try{return !!(window.__reelyTvBack&&window.__reelyTvBack())}catch(e){return false}})()",
                value -> {
                    if ("true".equals(value)) return;
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        finish();
                    }
                });
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars()
                        | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private void showCustomView(View view, WebChromeClient.CustomViewCallback callback) {
        if (customView != null) {
            callback.onCustomViewHidden();
            return;
        }
        customView = view;
        customViewCallback = callback;
        view.setBackgroundColor(Color.BLACK);
        // Added over the WebView, not instead of it: focus stays on the WebView
        // so the remote's keys still reach the player's own controls.
        root.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        if (webView != null) webView.requestFocus();
        hideSystemBars();
    }

    private void hideCustomView() {
        if (customView == null) return;
        root.removeView(customView);
        customView = null;
        WebChromeClient.CustomViewCallback callback = customViewCallback;
        customViewCallback = null;
        if (callback != null) callback.onCustomViewHidden();
        if (webView != null) webView.requestFocus();
        hideSystemBars();
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    /**
     * Native device-code sign-in. Opened instead of loading /api/auth/google:
     * a TV WebView has no browser to finish Google's consent redirect, but
     * /api/device/start + poll + /link already link the Kodi add-on, so the
     * TV asks for the same code and collects the same session token.
     */
    private void showTvSignIn() {
        if (isFinishing() || isDestroyed()) return;
        if (linkDialog != null && linkDialog.isShowing()) return;
        linkApproved = false;
        final int generation = ++linkGeneration;
        handler.removeCallbacks(pollTask);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        int side = dp(24);
        content.setPadding(side, dp(4), side, 0);

        TextView intro = new TextView(this);
        intro.setText("On your phone, open\nreely.space/link\nand enter this code:");
        intro.setTextColor(Color.parseColor("#E2E8F0"));
        intro.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        intro.setGravity(Gravity.CENTER);
        intro.setLineSpacing(0f, 1.2f);
        content.addView(intro);

        linkCodeView = new TextView(this);
        linkCodeView.setText("—");
        linkCodeView.setTextColor(Color.WHITE);
        linkCodeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 40);
        linkCodeView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        linkCodeView.setLetterSpacing(0.12f);
        linkCodeView.setGravity(Gravity.CENTER);
        linkCodeView.setPadding(0, dp(14), 0, dp(10));
        content.addView(linkCodeView);

        linkStatusView = new TextView(this);
        linkStatusView.setText("Getting a code…");
        linkStatusView.setTextColor(Color.parseColor("#94A3B8"));
        linkStatusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        linkStatusView.setGravity(Gravity.CENTER);
        content.addView(linkStatusView);

        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Link this TV")
                .setView(content)
                .setPositiveButton("Get a new code", null)
                .setNegativeButton("Cancel", (d, which) -> d.dismiss())
                .create();
        dialog.setOnDismissListener(d -> {
            if (linkDialog != d) return;
            linkDialog = null;
            linkGeneration++;
            handler.removeCallbacks(pollTask);
            deviceCode = null;
            linkCodeView = null;
            linkStatusView = null;
            if (webView != null) webView.requestFocus();
        });
        linkDialog = dialog;
        dialog.show();
        // Set after show(): a listener given to the builder closes the dialog too.
        dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(v -> requestDeviceCode(linkGeneration));
        setRetryEnabled(false);
        requestDeviceCode(generation);
    }

    private void setRetryEnabled(boolean enabled) {
        if (linkDialog == null) return;
        Button retry = linkDialog.getButton(AlertDialog.BUTTON_POSITIVE);
        if (retry == null) return;
        retry.setEnabled(enabled);
        if (enabled) retry.requestFocus();
    }

    private void requestDeviceCode(final int generation) {
        if (generation != linkGeneration || linkDialog == null || !linkDialog.isShowing()) return;
        handler.removeCallbacks(pollTask);
        deviceCode = null;
        setRetryEnabled(false);
        if (linkCodeView != null) linkCodeView.setText("—");
        if (linkStatusView != null) linkStatusView.setText("Getting a code…");

        new Thread(() -> {
            try {
                String response = postJson(SITE_ORIGIN + "/api/device/start", "{}");
                JSONObject json = new JSONObject(response);
                if (!json.optBoolean("success", false)) {
                    final String error = json.optString("error", CONNECTION_ERROR);
                    postUi(() -> {
                        if (generation == linkGeneration) {
                            showLinkProblem(error.isEmpty() ? CONNECTION_ERROR : error);
                        }
                    });
                    return;
                }
                final String code = json.optString("userCode", "");
                final String device = json.optString("deviceCode", "");
                final long ttlSeconds = json.optLong("expiresIn", DEFAULT_LINK_TTL_MS / 1000L);
                final long intervalSeconds = json.optLong("interval", 5L);
                if (code.isEmpty() || device.isEmpty()) {
                    postUi(() -> {
                        if (generation == linkGeneration) showLinkProblem(CONNECTION_ERROR);
                    });
                    return;
                }
                postUi(() -> {
                    if (generation != linkGeneration || linkDialog == null || !linkDialog.isShowing()) {
                        return;
                    }
                    deviceCode = device;
                    linkExpiresAt = System.currentTimeMillis() + ttlSeconds * 1000L;
                    pollIntervalMs = intervalSeconds > 0
                            ? intervalSeconds * 1000L : DEFAULT_POLL_INTERVAL_MS;
                    if (linkCodeView != null) linkCodeView.setText(code);
                    if (linkStatusView != null) linkStatusView.setText("Waiting for approval…");
                    schedulePoll();
                });
            } catch (Exception error) {
                postUi(() -> {
                    if (generation == linkGeneration) showLinkProblem(CONNECTION_ERROR);
                });
            }
        }, "reely-tv-device-start").start();
    }

    private void schedulePoll() {
        // The task reads linkGeneration when it fires; a replaced dialog has a
        // new generation, so a stale schedule is harmless.
        handler.removeCallbacks(pollTask);
        handler.postDelayed(pollTask, pollIntervalMs);
    }

    private void pollDeviceLink(final int generation) {
        if (generation != linkGeneration
                || linkDialog == null
                || !linkDialog.isShowing()
                || deviceCode == null
                || linkApproved) {
            return;
        }
        if (System.currentTimeMillis() > linkExpiresAt) {
            showLinkProblem("That code expired. Get a new one.");
            return;
        }
        final String code = deviceCode;
        new Thread(() -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("deviceCode", code);
                String response = postJson(SITE_ORIGIN + "/api/device/poll", payload.toString());
                JSONObject json = new JSONObject(response);
                final String status = json.optString("status", "");
                final String token = json.optString("token", "");
                if (json.optBoolean("success", false) && "approved".equals(status) && !token.isEmpty()) {
                    postUi(() -> {
                        if (generation == linkGeneration && !linkApproved) finishDeviceLink(token);
                    });
                    return;
                }
                postUi(() -> {
                    if (generation != linkGeneration) return;
                    if ("pending".equals(status) || json.optBoolean("success", false)) {
                        if (linkStatusView != null) linkStatusView.setText("Waiting for approval…");
                        schedulePoll();
                    } else {
                        showLinkProblem("That code expired. Get a new one.");
                    }
                });
            } catch (Exception error) {
                // A dropped packet should not end a link the user is mid-way through.
                postUi(() -> {
                    if (generation != linkGeneration
                            || linkDialog == null
                            || !linkDialog.isShowing()) {
                        return;
                    }
                    if (System.currentTimeMillis() > linkExpiresAt) {
                        showLinkProblem("That code expired. Get a new one.");
                        return;
                    }
                    if (linkStatusView != null) linkStatusView.setText("Reconnecting…");
                    schedulePoll();
                });
            }
        }, "reely-tv-device-poll").start();
    }

    private void showLinkProblem(String message) {
        handler.removeCallbacks(pollTask);
        deviceCode = null;
        if (linkCodeView != null) linkCodeView.setText("—");
        if (linkStatusView != null) linkStatusView.setText(message);
        setRetryEnabled(true);
    }

    private void finishDeviceLink(String token) {
        linkApproved = true;
        handler.removeCallbacks(pollTask);
        injectSessionCookies(token);
        AlertDialog dialog = linkDialog;
        linkDialog = null;
        linkGeneration++;
        linkCodeView = null;
        linkStatusView = null;
        deviceCode = null;
        if (dialog != null) {
            try {
                dialog.dismiss();
            } catch (Exception ignored) {
            }
        }
        if (webView != null) webView.reload();
    }

    /**
     * Mirrors sessionCookieHeaders() in lib/auth/session.ts. Host-only like
     * those: with a Domain it would be a second cookie that signing out never
     * clears, sent to every subdomain.
     */
    private void injectSessionCookies(String token) {
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        String shared = "; Path=/; Max-Age=" + SESSION_MAX_AGE_SECONDS + "; Secure; SameSite=Lax";
        cookies.setCookie(SITE_ORIGIN, "reely_session=" + token + shared + "; HttpOnly");
        cookies.setCookie(SITE_ORIGIN, "reely_account=1" + shared);
        cookies.flush();
    }

    private void postUi(Runnable action) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            action.run();
        });
    }

    private static String postJson(String endpoint, String body) throws IOException {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(endpoint);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(10000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Origin", SITE_ORIGIN);
            connection.setRequestProperty("User-Agent", TV_USER_AGENT + " (Android)");
            connection.setDoOutput(true);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(bytes);
            }
            int status = connection.getResponseCode();
            InputStream input = status >= 400
                    ? connection.getErrorStream()
                    : connection.getInputStream();
            if (input == null) return "{}";
            StringBuilder text = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(input, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) text.append(line);
            }
            return text.toString();
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private final class ReelyWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return handleUri(request.getUrl(), request.isForMainFrame());
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return handleUri(Uri.parse(url), true);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (webView != null && messageView == null) webView.requestFocus();
            hideSystemBars();
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            if (isReelyHost(Uri.parse(url).getHost())) currentUrl = url;
        }

        @Override
        public void onReceivedError(
                WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showLoadError();
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            if (currentUrl.equals(error.getUrl())) showLoadError();
        }

        /** Without this the whole app dies with the page's process. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != webView) return true;
            if (customView != null) root.removeView(customView);
            customView = null;
            customViewCallback = null;
            root.removeView(view);
            view.destroy();
            createWebView();
            if (detail.didCrash()) {
                showMessage("This page stopped working.", "Open it again",
                        () -> webView.loadUrl(currentUrl));
            } else {
                webView.loadUrl(currentUrl);
            }
            return true;
        }
    }

    private final class ReelyWebChromeClient extends WebChromeClient {
        @Override
        public boolean onCreateWindow(
                WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            return false;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            showCustomView(view, callback);
        }

        @Override
        public void onHideCustomView() {
            hideCustomView();
        }
    }

    /** Kept in its own class so older devices never load the API 33 back APIs. */
    private static final class BackInvoked {
        static void register(final MainActivity activity) {
            OnBackInvokedCallback callback = new OnBackInvokedCallback() {
                @Override
                public void onBackInvoked() {
                    activity.handleBack();
                }
            };
            activity.api33BackCallback = callback;
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
        }

        static void unregister(MainActivity activity) {
            Object callback = activity.api33BackCallback;
            if (callback instanceof OnBackInvokedCallback) {
                activity.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(
                        (OnBackInvokedCallback) callback);
            }
            activity.api33BackCallback = null;
        }
    }
}
