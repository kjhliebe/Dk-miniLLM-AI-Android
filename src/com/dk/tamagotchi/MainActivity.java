package com.dk.tamagotchi;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;

/**
 * 다마고치 AI 단독형 - WebView 한 장 + 네이티브 다리.
 * 화면(HTML/JS)은 assets/www 에서 https://dk.local/ 로 내려 준다.
 */
public class MainActivity extends Activity {

    static final int REQ_CREATE_BACKUP = 11;
    static final int REQ_OPEN_BACKUP = 12;
    static final int REQ_OPEN_TEXT = 13;

    WebView webView;
    NativeBridge bridge;

    private String pendingJson;
    private String pendingName;
    private String pendingCb;

    private String pendingOpenCb;
    private int pendingOpenKind;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setJavaScriptCanOpenWindowsAutomatically(false);

        webView.setBackgroundColor(0xFF100E0C);
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);

        bridge = new NativeBridge(this, webView);
        webView.addJavascriptInterface(bridge, "DK");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (u != null && "dk.local".equals(u.getHost())) {
                    String path = u.getPath();
                    if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
                    try {
                        InputStream is = getAssets().open("www" + path);
                        return new WebResourceResponse(mimeOf(path), "utf-8", is);
                    } catch (IOException e) {
                        return new WebResourceResponse("text/plain", "utf-8",
                                new ByteArrayInputStream("not found".getBytes(Charset.forName("UTF-8"))));
                    }
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (u == null) return false;
                if ("dk.local".equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) { }
                return true;
            }
        });

        if (BuildConfigLike.DEBUG_WEBVIEW) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView.loadUrl("https://dk.local/index.html");
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    /* ---------------- 백업 파일 저장/열기 ---------------- */

    void startCreateBackup(String json, String filename, String cbId) {
        pendingJson = json;
        pendingName = filename;
        pendingCb = cbId;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/json");
        i.putExtra(Intent.EXTRA_TITLE, filename);
        try {
            startActivityForResult(i, REQ_CREATE_BACKUP);
        } catch (Exception e) {
            pendingCb = null;
            bridge.finishError(cbId, "파일 저장 창을 열지 못했어요: " + e.getMessage());
        }
    }

    void startOpenBackup(String cbId) {
        pendingOpenCb = cbId;
        pendingOpenKind = REQ_OPEN_BACKUP;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
        try {
            startActivityForResult(i, REQ_OPEN_BACKUP);
        } catch (Exception e) {
            pendingOpenCb = null;
            bridge.finishError(cbId, "파일 선택 창을 열지 못했어요: " + e.getMessage());
        }
    }

    void startOpenText(String cbId) {
        pendingOpenCb = cbId;
        pendingOpenKind = REQ_OPEN_TEXT;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"text/plain", "text/markdown", "application/octet-stream"});
        try {
            startActivityForResult(i, REQ_OPEN_TEXT);
        } catch (Exception e) {
            pendingOpenCb = null;
            bridge.finishError(cbId, "파일 선택 창을 열지 못했어요: " + e.getMessage());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_CREATE_BACKUP) {
            String cb = pendingCb;
            String json = pendingJson;
            String name = pendingName;
            pendingCb = null;
            pendingJson = null;
            pendingName = null;
            if (cb == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                bridge.finishError(cb, "저장을 취소했어요");
                return;
            }
            Uri uri = data.getData();
            try {
                OutputStream os = getContentResolver().openOutputStream(uri, "wt");
                if (os == null) throw new IOException("스트림을 열 수 없어요");
                os.write((json == null ? "" : json).getBytes(Charset.forName("UTF-8")));
                os.flush();
                os.close();
                String shown = displayName(uri);
                bridge.finishOk(cb, "path", shown == null ? (name == null ? "backup.json" : name) : shown,
                        "uri", uri.toString());
            } catch (Exception e) {
                bridge.finishError(cb, "파일을 쓰지 못했어요: " + e.getMessage());
            }
            return;
        }

        if (requestCode == REQ_OPEN_BACKUP || requestCode == REQ_OPEN_TEXT) {
            String cb = pendingOpenCb;
            pendingOpenCb = null;
            if (cb == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                bridge.finishError(cb, "선택을 취소했어요");
                return;
            }
            Uri uri = data.getData();
            try {
                String text = readAll(uri);
                String name = displayName(uri);
                bridge.finishOk(cb, "text", text, "name", name == null ? "text.txt" : name, "uri", uri.toString());
            } catch (Exception e) {
                bridge.finishError(cb, "파일을 읽지 못했어요: " + e.getMessage());
            }
        }
    }

    private String readAll(Uri uri) throws IOException {
        InputStream is = getContentResolver().openInputStream(uri);
        if (is == null) throw new IOException("파일을 열 수 없어요");
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n, total = 0;
        int limit = 32 * 1024 * 1024;
        while ((n = is.read(buf)) > 0) {
            bos.write(buf, 0, n);
            total += n;
            if (total > limit) break;
        }
        is.close();
        byte[] bytes = bos.toByteArray();
        String text = new String(bytes, Charset.forName("UTF-8"));
        if (looksBroken(text)) {
            try {
                String alt = new String(bytes, Charset.forName("MS949"));
                if (!looksBroken(alt)) text = alt;
            } catch (Exception ignored) { }
        }
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        return text;
    }

    /** UTF-8 로 읽었을 때 깨진 글자가 많으면 다른 인코딩으로 다시 읽는다 */
    private static boolean looksBroken(String t) {
        if (t == null || t.isEmpty()) return false;
        int bad = 0;
        for (int i = 0; i < t.length(); i++) if (t.charAt(i) == '\uFFFD') bad++;
        return bad > Math.max(2, t.length() / 200);
    }

    private String displayName(Uri uri) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, null, null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        String last = uri.getLastPathSegment();
        return last == null ? null : last;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            try {
                webView.evaluateJavascript("window.DKApp && window.DKApp.store && window.DKApp.store.saveAll && window.DKApp.store.saveAll();", null);
            } catch (Exception ignored) { }
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("DK");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /** 작은 상수 모음 (BuildConfig 없이 빌드하기 위해) */
    static final class BuildConfigLike {
        static final boolean DEBUG_WEBVIEW = true;
    }
}
