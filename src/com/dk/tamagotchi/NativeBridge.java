package com.dk.tamagotchi;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import com.dk.tamagotchi.net.MiniJson;
import com.dk.tamagotchi.net.WebText;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 자바 <-> JS 다리. 결과는 여기 맵에 담아 두고, JS 가 getResult(id) 로 동기로 꺼내 간다.
 * (긴 글을 evaluateJavascript 문자열로 밀어 넣을 때 생기는 이스케이프/길이 문제를 피한다)
 */
public class NativeBridge {

    private final MainActivity act;
    private final WebView webView;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, String> results = new ConcurrentHashMap<String, String>();

    NativeBridge(MainActivity act, WebView webView) {
        this.act = act;
        this.webView = webView;
    }

    /* ---------------- 기본 ---------------- */

    @JavascriptInterface
    public String version() { return "1.0.0"; }

    @JavascriptInterface
    public String getResult(String id) {
        return results.remove(id);
    }

    @JavascriptInterface
    public void toast(final String msg) {
        ui.post(new Runnable() {
            @Override public void run() {
                Toast.makeText(act, msg, Toast.LENGTH_SHORT).show();
            }
        });
    }

    /* ---------------- 로컬 저장 ---------------- */

    private File stateFile(String name) {
        File dir = new File(act.getFilesDir(), "dkstate");
        if (!dir.exists()) dir.mkdirs();
        String safe = name == null ? "state" : name.replaceAll("[^a-zA-Z0-9_-]", "_");
        return new File(dir, safe + ".json");
    }

    @JavascriptInterface
    public boolean saveState(String name, String data) {
        try {
            File f = stateFile(name);
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            FileOutputStream fos = new FileOutputStream(tmp);
            fos.write((data == null ? "" : data).getBytes(Charset.forName("UTF-8")));
            fos.flush();
            fos.getFD().sync();
            fos.close();
            if (f.exists() && !f.delete()) { /* 아래 복사로 재시도 */ }
            if (tmp.renameTo(f)) return true;
            // rename 이 안 되는 파일 시스템이면 직접 복사
            FileInputStream in = new FileInputStream(tmp);
            FileOutputStream out = new FileOutputStream(f);
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
            out.getFD().sync();
            out.close();
            in.close();
            tmp.delete();
            return f.exists();
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String loadState(String name) {
        try {
            File f = stateFile(name);
            if (!f.exists()) return null;
            FileInputStream fis = new FileInputStream(f);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
            fis.close();
            return new String(bos.toByteArray(), Charset.forName("UTF-8"));
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public void clearState() {
        try {
            File dir = new File(act.getFilesDir(), "dkstate");
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) f.delete();
        } catch (Exception ignored) { }
    }

    /* ---------------- 파일 선택 ---------------- */

    @JavascriptInterface
    public void exportBackup(String json, String filename, String cbId) {
        final String j = json, f = filename, cb = cbId;
        ui.post(new Runnable() {
            @Override public void run() { act.startCreateBackup(j, f, cb); }
        });
    }

    @JavascriptInterface
    public void importBackup(String cbId) {
        final String cb = cbId;
        ui.post(new Runnable() {
            @Override public void run() { act.startOpenBackup(cb); }
        });
    }

    @JavascriptInterface
    public void pickTextFile(String cbId) {
        final String cb = cbId;
        ui.post(new Runnable() {
            @Override public void run() { act.startOpenText(cb); }
        });
    }

    /* ---------------- 인터넷 ---------------- */

    @JavascriptInterface
    public void fetchArticle(final String queryOrUrl, final String cbId) {
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    WebText.Article a = WebText.article(queryOrUrl);
                    if (a == null || a.text == null || a.text.trim().length() < 20) {
                        finishError(cbId, "글이 거의 없는 문서예요");
                        return;
                    }
                    Map<String, Object> m = new LinkedHashMap<String, Object>();
                    m.put("ok", true);
                    m.put("title", a.title);
                    m.put("url", a.url);
                    m.put("source", a.source);
                    m.put("text", a.text);
                    putAndNotify(cbId, m);
                } catch (Exception e) {
                    finishError(cbId, e.getMessage() == null ? "자료를 가져오지 못했어요" : e.getMessage());
                }
            }
        }, "dk-fetch-article").start();
    }

    @JavascriptInterface
    public void webSearch(final String query, final String cbId) {
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    List<WebText.Item> items = WebText.search(query);
                    List<Object> list = new ArrayList<Object>();
                    for (WebText.Item it : items) list.add(it.toMap());
                    Map<String, Object> m = new LinkedHashMap<String, Object>();
                    m.put("ok", true);
                    m.put("query", query);
                    m.put("items", list);
                    if (list.isEmpty()) m.put("error", "검색 결과가 없어요");
                    putAndNotify(cbId, m);
                } catch (Exception e) {
                    finishError(cbId, e.getMessage() == null ? "검색하지 못했어요" : e.getMessage());
                }
            }
        }, "dk-web-search").start();
    }

    @JavascriptInterface
    public void httpGet(final String url, final String cbId) {
        doHttp(url, "GET", null, "{}", cbId);
    }

    @JavascriptInterface
    public void httpPost(final String url, final String headersJson, final String body, final String cbId) {
        doHttp(url, "POST", body, headersJson, cbId);
    }

    private void doHttp(final String url, final String method, final String body, final String headersJson,
                        final String cbId) {
        new Thread(new Runnable() {
            @Override public void run() {
                java.net.HttpURLConnection con = null;
                try {
                    con = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    con.setRequestMethod(method);
                    con.setConnectTimeout(8000);
                    con.setReadTimeout(60000);
                    con.setInstanceFollowRedirects(true);
                    con.setRequestProperty("User-Agent", WebText.UA);
                    Map<String, Object> headers = MiniJson.obj(safeParse(headersJson));
                    for (Map.Entry<String, Object> e : headers.entrySet()) {
                        con.setRequestProperty(e.getKey(), String.valueOf(e.getValue()));
                    }
                    if (body != null) {
                        con.setDoOutput(true);
                        byte[] bytes = body.getBytes(Charset.forName("UTF-8"));
                        con.setFixedLengthStreamingMode(bytes.length);
                        java.io.OutputStream os = con.getOutputStream();
                        os.write(bytes);
                        os.flush();
                        os.close();
                    }
                    int code = con.getResponseCode();
                    java.io.InputStream is = code >= 400 ? con.getErrorStream() : con.getInputStream();
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    if (is != null) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
                        is.close();
                    }
                    String text = new String(bos.toByteArray(), Charset.forName("UTF-8"));
                    Map<String, Object> m = new LinkedHashMap<String, Object>();
                    m.put("ok", code >= 200 && code < 300);
                    m.put("status", code);
                    m.put("body", text);
                    putAndNotify(cbId, m);
                } catch (Exception e) {
                    finishError(cbId, e.getMessage() == null ? "연결하지 못했어요" : e.getMessage());
                } finally {
                    if (con != null) con.disconnect();
                }
            }
        }, "dk-http").start();
    }

    private Object safeParse(String json) {
        try { return MiniJson.parse(json == null || json.isEmpty() ? "{}" : json); }
        catch (Exception e) { return new LinkedHashMap<String, Object>(); }
    }

    /* ---------------- 콜백 ---------------- */

    void finishOk(String id, Object... kv) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", true);
        for (int i = 0; i + 1 < kv.length; i += 2) m.put(String.valueOf(kv[i]), kv[i + 1]);
        putAndNotify(id, m);
    }

    void finishError(String id, String message) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", false);
        m.put("error", message);
        putAndNotify(id, m);
    }

    private void putAndNotify(String id, Map<String, Object> m) {
        if (id == null) return;
        results.put(id, toJson(m));
        notify(id);
    }

    private void notify(final String id) {
        ui.post(new Runnable() {
            @Override public void run() {
                try {
                    webView.evaluateJavascript("window.__dkcb && window.__dkcb('" + id + "')", null);
                } catch (Exception ignored) { }
            }
        });
    }

    /* 아주 단순한 JSON 직렬화 (Map/List/String/Number/Boolean) */
    @SuppressWarnings("unchecked")
    static String toJson(Object o) {
        if (o == null) return "null";
        if (o instanceof String) return "\"" + MiniJson.escape((String) o) + "\"";
        if (o instanceof Boolean) return o.toString();
        if (o instanceof Number) return o.toString();
        if (o instanceof Map) {
            StringBuilder sb = new StringBuilder("{");
            boolean first = true;
            for (Map.Entry<String, Object> e : ((Map<String, Object>) o).entrySet()) {
                if (!first) sb.append(',');
                first = false;
                sb.append('"').append(MiniJson.escape(e.getKey())).append("\":").append(toJson(e.getValue()));
            }
            return sb.append('}').toString();
        }
        if (o instanceof Iterable) {
            StringBuilder sb = new StringBuilder("[");
            boolean first = true;
            for (Object v : (Iterable<Object>) o) {
                if (!first) sb.append(',');
                first = false;
                sb.append(toJson(v));
            }
            return sb.append(']').toString();
        }
        return "\"" + MiniJson.escape(String.valueOf(o)) + "\"";
    }
}
