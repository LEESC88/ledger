package com.leesc88.ledger;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private static volatile String pendingOAuthPayload = null;
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        cleanupOldUpdateApk();
        handleIncomingOAuthIntent(getIntent());
        registerHardwareBackHandler();
    }

    /**
     * Route Android hardware / gesture back presses through the web app's 4-layer back stack
     * (modals -> inline panels -> sub-pages -> double-back exit on ledger home).
     */
    private void registerHardwareBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__handleHardwareBackPress === 'function' ? window.__handleHardwareBackPress() : 'exit'; } catch (e) { return 'handled'; } })()",
                    value -> {
                        if (isFinishing() || isDestroyed()) {
                            return;
                        }
                        if (value != null && value.contains("handled")) {
                            return;
                        }
                        finish();
                    }
                );
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingOAuthIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        registerNativeUpdaterInterface();
        flushPendingOAuthPayload();
    }

    /**
     * Delete any leftover installation APK from cache to prevent wasting user disk storage
     */
    private void cleanupOldUpdateApk() {
        try {
            File apkFile = new File(getCacheDir(), "update.apk");
            if (apkFile.exists()) {
                apkFile.delete();
            }
        } catch (Exception ignored) {}
    }

    /**
     * Bridge JavaScript with Native Android In-App APK Downloader & Installer
     */
    private void registerNativeUpdaterInterface() {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().addJavascriptInterface(new NativeUpdaterInterface(), "NativeUpdater");
            }
        });
    }

    public class NativeUpdaterInterface {

        @JavascriptInterface
        public void downloadAndInstall(String apkUrl) {
            if (apkUrl == null || apkUrl.trim().isEmpty()) {
                notifyDownloadError("Invalid download URL");
                return;
            }

            // Check Unknown Sources installation permission on Android 8.0+
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!getPackageManager().canRequestPackageInstalls()) {
                    try {
                        Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                        settingsIntent.setData(Uri.parse("package:" + getPackageName()));
                        settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(settingsIntent);
                    } catch (Exception e) {
                        // Fall through
                    }
                }
            }

            downloadExecutor.execute(() -> {
                HttpURLConnection conn = null;
                InputStream input = null;
                OutputStream output = null;
                File targetFile = new File(getCacheDir(), "update.apk");

                try {
                    if (targetFile.exists()) {
                        targetFile.delete();
                    }

                    String currentUrl = apkUrl;
                    int redirects = 0;

                    // Follow HTTP redirects (GitHub Releases redirect to GitHub CDN)
                    while (redirects < 6) {
                        URL url = new URL(currentUrl);
                        if (!isAllowedApkUrl(url, redirects == 0)) {
                            throw new Exception("Blocked untrusted update URL: " + url.getHost());
                        }
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setInstanceFollowRedirects(false);
                        conn.setRequestProperty("User-Agent", "MonetaX-Android-Client/1.7.5");

                        int responseCode = conn.getResponseCode();
                        if (responseCode == HttpURLConnection.HTTP_MOVED_PERM
                                || responseCode == HttpURLConnection.HTTP_MOVED_TEMP
                                || responseCode == 307
                                || responseCode == 308) {
                            String newUrl = conn.getHeaderField("Location");
                            if (newUrl == null || newUrl.isEmpty()) {
                                throw new Exception("HTTP redirect without Location header");
                            }
                            conn.disconnect();
                            currentUrl = newUrl;
                            redirects++;
                        } else if (responseCode == HttpURLConnection.HTTP_OK) {
                            break;
                        } else {
                            throw new Exception("Server returned HTTP " + responseCode);
                        }
                    }

                    long fileLength = conn.getContentLengthLong();
                    input = new BufferedInputStream(conn.getInputStream(), 16384);
                    output = new FileOutputStream(targetFile);

                    byte[] data = new byte[16384];
                    long total = 0;
                    int count;
                    int lastReportedPercent = -1;

                    while ((count = input.read(data)) != -1) {
                        total += count;
                        output.write(data, 0, count);

                        if (fileLength > 0) {
                            int percent = (int) ((total * 100) / fileLength);
                            if (percent != lastReportedPercent) {
                                lastReportedPercent = percent;
                                notifyDownloadProgress(percent, total, fileLength);
                            }
                        } else {
                            notifyDownloadProgress(50, total, total);
                        }
                    }

                    output.flush();
                    output.close();
                    output = null;

                    input.close();
                    input = null;

                    notifyDownloadProgress(100, total, total);
                    triggerPackageInstallation(targetFile);

                } catch (Exception e) {
                    notifyDownloadError(e.getMessage() != null ? e.getMessage() : "Download failed");
                } finally {
                    try {
                        if (output != null) output.close();
                        if (input != null) input.close();
                        if (conn != null) conn.disconnect();
                    } catch (Exception ignored) {}
                }
            });
        }

        private boolean isAllowedApkUrl(URL url, boolean isInitialRequest) {
            if (url == null || !"https".equalsIgnoreCase(url.getProtocol())) {
                return false;
            }
            String host = url.getHost();
            if (host == null) return false;
            String normalizedHost = host.toLowerCase();
            if (isInitialRequest) {
                String path = url.getPath();
                return "github.com".equals(normalizedHost)
                    && path != null
                    && path.startsWith("/LEESC88/ledger/releases/");
            }
            return "github.com".equals(normalizedHost)
                || "objects.githubusercontent.com".equals(normalizedHost)
                || "release-assets.githubusercontent.com".equals(normalizedHost)
                || "github-releases.githubusercontent.com".equals(normalizedHost);
        }

        private void launchShareSheet(File targetFile, String mimeType, String subject, String chooserTitle) {
            Uri fileUri = FileProvider.getUriForFile(
                MainActivity.this,
                getPackageName() + ".fileprovider",
                targetFile
            );

            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, fileUri);
            shareIntent.putExtra(Intent.EXTRA_SUBJECT, subject);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, chooserTitle);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(chooser);
        }

        @JavascriptInterface
        public void performHaptic(String type) {
            runOnUiThread(() -> {
                View target = (getBridge() != null && getBridge().getWebView() != null)
                    ? getBridge().getWebView()
                    : getWindow().getDecorView();
                if (target == null) return;
                String kind = type != null ? type.toLowerCase() : "light";
                int constant;
                if ("error".equals(kind)) {
                    constant = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                        ? HapticFeedbackConstants.REJECT
                        : HapticFeedbackConstants.LONG_PRESS;
                } else if ("success".equals(kind)) {
                    constant = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                        ? HapticFeedbackConstants.CONFIRM
                        : HapticFeedbackConstants.CONTEXT_CLICK;
                } else {
                    constant = HapticFeedbackConstants.KEYBOARD_TAP;
                }
                target.performHapticFeedback(constant, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
            });
        }

        @JavascriptInterface
        public void shareCsvFile(String fileName, String csvContent, String chooserTitle) {
            if (csvContent == null) return;
            final String safeName = (fileName != null && !fileName.trim().isEmpty())
                ? fileName.replaceAll("[^a-zA-Z0-9._\\-\\u4e00-\\u9fa5]", "_")
                : "ledger_export.csv";
            final String finalFileName = safeName.toLowerCase().endsWith(".csv") ? safeName : (safeName + ".csv");
            final String title = (chooserTitle != null && !chooserTitle.trim().isEmpty())
                ? chooserTitle
                : "Export CSV";

            runOnUiThread(() -> {
                try {
                    File csvFile = new File(getCacheDir(), finalFileName);
                    try (FileOutputStream fos = new FileOutputStream(csvFile, false)) {
                        if (!csvContent.startsWith("\uFEFF")) {
                            fos.write(new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF});
                        }
                        fos.write(csvContent.getBytes(StandardCharsets.UTF_8));
                        fos.flush();
                    }
                    launchShareSheet(csvFile, "text/csv", finalFileName, title);
                } catch (Exception e) {
                    notifyDownloadError("CSV export failed: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void shareBinaryFile(String fileName, String base64Content, String mimeType, String chooserTitle) {
            if (base64Content == null || base64Content.trim().isEmpty()) return;
            final String safeName = (fileName != null && !fileName.trim().isEmpty())
                ? fileName.replaceAll("[^a-zA-Z0-9._\\-\\u4e00-\\u9fa5]", "_")
                : "monetax_export.bin";
            final String mime = (mimeType != null && !mimeType.trim().isEmpty())
                ? mimeType
                : "application/octet-stream";
            final String title = (chooserTitle != null && !chooserTitle.trim().isEmpty())
                ? chooserTitle
                : "Share File";

            final int commaIdx = base64Content.indexOf(',');
            final String rawBase64 = (base64Content.startsWith("data:") && commaIdx != -1)
                ? base64Content.substring(commaIdx + 1)
                : base64Content;

            runOnUiThread(() -> {
                try {
                    byte[] bytes = Base64.decode(rawBase64, Base64.DEFAULT);
                    File outFile = new File(getCacheDir(), safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    launchShareSheet(outFile, mime, safeName, title);
                } catch (Exception e) {
                    notifyDownloadError("File export failed: " + e.getMessage());
                }
            });
        }
    }

    private void notifyDownloadProgress(int percent, long currentBytes, long totalBytes) {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String js = String.format(
                    "if (window.__onNativeDownloadProgress) { window.__onNativeDownloadProgress(%d, %d, %d); }",
                    percent, currentBytes, totalBytes
                );
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void notifyDownloadError(String errorMessage) {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String escaped = JSONObject.quote(errorMessage);
                String js = "if (window.__onNativeDownloadError) { window.__onNativeDownloadError(" + escaped + "); }";
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void triggerPackageInstallation(File apkFile) {
        runOnUiThread(() -> {
            try {
                Context context = MainActivity.this;
                Uri apkUri = FileProvider.getUriForFile(
                    context,
                    getPackageName() + ".fileprovider",
                    apkFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(installIntent);
            } catch (Exception e) {
                notifyDownloadError("Cannot launch package installer: " + e.getMessage());
            }
        });
    }

    private void handleIncomingOAuthIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data != null && "com.leesc88.ledger".equals(data.getScheme())) {
            String query = data.getEncodedQuery();
            String fragment = data.getEncodedFragment();
            String payload = (fragment != null && !fragment.isEmpty()) ? fragment : query;
            if (payload != null && !payload.isEmpty()) {
                deliverOAuthPayload(payload);
            }
        }
    }

    private void deliverOAuthPayload(String payload) {
        if (payload == null || payload.isEmpty()) return;
        pendingOAuthPayload = payload;
        flushPendingOAuthPayload();
    }

    private void flushPendingOAuthPayload() {
        final String payload = pendingOAuthPayload;
        if (payload == null || payload.isEmpty()) return;

        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String escaped = JSONObject.quote(payload);
                String js =
                    "if (window.__handleNativeOAuthCallback) { " +
                    "window.__handleNativeOAuthCallback(" + escaped + "); " +
                    "} else { " +
                    "window.location.hash = " + escaped + "; " +
                    "}";
                getBridge().getWebView().evaluateJavascript(js, value -> {
                    pendingOAuthPayload = null;
                });
            }
        });
    }
}
