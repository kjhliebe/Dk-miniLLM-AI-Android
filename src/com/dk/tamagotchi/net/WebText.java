package com.dk.tamagotchi.net;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

/**
 * 인터넷에서 (1) 위키백과 문서, (2) 임의 주소의 글, (3) 검색 요약을 가져온다.
 * 안드로이드 의존성 없음 → JVM 단위 테스트 가능.
 */
public final class WebText {

    public static final String UA =
            "Mozilla/5.0 (Linux; Android 13; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/120.0 Mobile Safari/537.36";
    /** 위키미디어는 연락처가 보이는 앱 UA 를 요구한다 (브라우저 UA 로 대량 요청하면 429) */
    public static final String UA_WIKI = "DK-Tamagotchi/1.0 (Android personal app; on-device AI pet)";

    public static class Article {
        public String title = "";
        public String url = "";
        public String source = "";
        public String text = "";
    }

    public static class Item {
        public String title = "";
        public String snippet = "";
        public String url = "";
        public String source = "";
        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("title", title);
            m.put("snippet", snippet);
            m.put("url", url);
            m.put("source", source);
            return m;
        }
    }

    private WebText() { }

    /* ---------------- HTTP ---------------- */

    public static String fetch(String url, String method, String body, int timeoutMs) throws IOException {
        return fetch(url, method, body, timeoutMs, UA, true);
    }

    static String fetch(String url, String method, String body, int timeoutMs, String ua, boolean retry)
            throws IOException {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(url).openConnection();
            con.setConnectTimeout(Math.min(timeoutMs, 8000));
            con.setReadTimeout(timeoutMs);
            con.setRequestMethod(method);
            con.setInstanceFollowRedirects(true);
            con.setRequestProperty("User-Agent", ua);
            con.setRequestProperty("Accept-Language", "ko-KR,ko;q=0.9,en;q=0.6");
            con.setRequestProperty("Accept-Encoding", "gzip");
            con.setRequestProperty("Accept", "text/html,application/json,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5");
            if (body != null) {
                con.setDoOutput(true);
                con.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
                byte[] bytes = body.getBytes("UTF-8");
                con.setFixedLengthStreamingMode(bytes.length);
                OutputStream os = con.getOutputStream();
                os.write(bytes);
                os.flush();
                os.close();
            }
            int code = con.getResponseCode();
            if ((code == 429 || code == 503) && retry) {
                try { Thread.sleep(retryAfterMs(con)); } catch (InterruptedException ignored) { }
                con.disconnect();
                return fetch(url, method, body, timeoutMs, ua, false);
            }
            InputStream is = code >= 400 ? con.getErrorStream() : con.getInputStream();
            if (is == null) throw new IOException("HTTP " + code);
            String enc = con.getContentEncoding();
            if (enc != null && enc.toLowerCase().contains("gzip")) is = new GZIPInputStream(is);
            String text = readAll(is, 3 * 1024 * 1024);
            if (code >= 400) throw new IOException("HTTP " + code + " " + text.substring(0, Math.min(120, text.length())));
            return text;
        } finally {
            if (con != null) con.disconnect();
        }
    }

    public static String fetchUrl(String url) throws IOException {
        return fetch(url, "GET", null, 12000);
    }

    static String fetchWiki(String url) throws IOException {
        return fetch(url, "GET", null, 12000, UA_WIKI, true);
    }

    private static long retryAfterMs(HttpURLConnection con) {
        try {
            String ra = con.getHeaderField("Retry-After");
            if (ra != null) {
                long sec = Long.parseLong(ra.trim());
                return Math.min(5000, Math.max(600, sec * 1000));
            }
        } catch (Exception ignored) { }
        return 1200;
    }

    private static String readAll(InputStream is, int limit) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0, n;
        while ((n = is.read(buf)) > 0) {
            int take = Math.min(n, limit - total);
            if (take <= 0) break;
            bos.write(buf, 0, take);
            total += take;
        }
        is.close();
        return new String(bos.toByteArray(), "UTF-8");
    }

    /* ---------------- 문서 가져오기 ---------------- */

    public static boolean looksLikeUrl(String s) {
        return s != null && s.matches("(?i)^https?://\\S+$");
    }

    /** 키워드면 위키백과, 주소면 그 페이지 */
    public static Article article(String queryOrUrl) throws Exception {
        String q = queryOrUrl == null ? "" : queryOrUrl.trim();
        if (q.isEmpty()) throw new IllegalArgumentException("키워드나 주소를 넣어 주세요");
        if (looksLikeUrl(q)) return fromUrl(q);
        try {
            Article a = wikipedia(q);
            if (a != null && a.text != null && a.text.length() >= 40) return a;
        } catch (Exception ignored) { }
        // 위키에 없으면 검색해서 첫 결과라도
        List<Item> items = search(q);
        for (Item it : items) {
            try {
                Article a = fromUrl(it.url);
                if (a.text.length() >= 40) { a.source = it.source; return a; }
            } catch (Exception ignored) { }
        }
        throw new IOException("자료를 찾지 못했어요");
    }

    public static Article wikipedia(String keyword) throws Exception {
        String api = "https://ko.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1"
                + "&exsectionformat=plain&redirects=1&format=json&titles=" + enc(keyword);
        String json = fetchWiki(api);
        Article a = parseWikiExtract(json);
        if (a != null) return a;
        // 제목이 정확하지 않으면 검색해서 가장 가까운 문서
        List<Item> items = wikiSearch(keyword);
        if (!items.isEmpty()) {
            String api2 = "https://ko.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1"
                    + "&exsectionformat=plain&redirects=1&format=json&titles=" + enc(items.get(0).title);
            Article b = parseWikiExtract(fetchWiki(api2));
            if (b != null) return b;
        }
        return null;
    }

    static Article parseWikiExtract(String json) {
        try {
            Map<String, Object> root = MiniJson.obj(MiniJson.parse(json));
            Map<String, Object> query = MiniJson.obj(root.get("query"));
            Map<String, Object> pages = MiniJson.obj(query.get("pages"));
            for (Map.Entry<String, Object> e : pages.entrySet()) {
                Map<String, Object> page = MiniJson.obj(e.getValue());
                String title = MiniJson.str(page, "title");
                String extract = MiniJson.str(page, "extract");
                if (extract != null && extract.trim().length() > 0) {
                    Article a = new Article();
                    a.title = title == null ? "" : title;
                    a.text = TextExtract.cleanWikiText(extract);
                    a.url = "https://ko.wikipedia.org/wiki/" + enc(a.title);
                    a.source = "위키백과";
                    return a;
                }
            }
        } catch (Exception ignored) { }
        return null;
    }

    public static Article fromUrl(String url) throws Exception {
        String host = hostOf(url);
        String html = (host.endsWith("wikipedia.org") || host.endsWith("wikimedia.org"))
                ? fetchWiki(url) : fetchUrl(url);
        Article a = new Article();
        a.url = url;
        String title = TextExtract.htmlTitle(html);
        a.title = title.isEmpty() ? hostOf(url) : title;
        String text = TextExtract.htmlToText(html);
        if (text.length() < 40) text = TextExtract.normalize(html); // HTML 이 아닐 수도
        a.text = text;
        a.source = hostOf(url);
        return a;
    }

    /* ---------------- 검색 ---------------- */

    /** DuckDuckGo HTML -> 위키백과 검색 순서로 시도 */
    public static List<Item> search(String query) {
        String q = query == null ? "" : query.trim();
        List<Item> items = new ArrayList<Item>();
        if (q.isEmpty()) return items;
        try { items = ddgSearch(q); } catch (Exception ignored) { }
        if (items.isEmpty()) {
            try { items = wikiSearch(q); } catch (Exception ignored) { }
        }
        if (items.size() > 5) items = new ArrayList<Item>(items.subList(0, 5));
        return items;
    }

    static List<Item> ddgSearch(String query) throws Exception {
        String html = fetch("https://html.duckduckgo.com/html/", "POST", "q=" + enc(query), 12000);
        return parseDdg(html);
    }

    static List<Item> parseDdg(String html) {
        List<Item> out = new ArrayList<Item>();
        if (html == null) return out;
        Pattern link = Pattern.compile("(?is)<a[^>]+class=\"result__a\"[^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>");
        Pattern snip = Pattern.compile("(?is)<a[^>]+class=\"result__snippet\"[^>]*>(.*?)</a>");
        Matcher lm = link.matcher(html);
        Matcher sm = snip.matcher(html);
        List<String> snippets = new ArrayList<String>();
        while (sm.find()) snippets.add(TextExtract.cleanSnippet(sm.group(1)));
        int i = 0;
        while (lm.find() && out.size() < 5) {
            Item it = new Item();
            it.title = TextExtract.cleanSnippet(lm.group(2));
            it.url = cleanDdgUrl(lm.group(1));
            it.snippet = i < snippets.size() ? snippets.get(i) : "";
            it.source = hostOf(it.url);
            if (!it.title.isEmpty() && !it.url.isEmpty()) out.add(it);
            i++;
        }
        return out;
    }

    static String cleanDdgUrl(String href) {
        String h = href;
        try {
            if (h.startsWith("//")) h = "https:" + h;
            int i = h.indexOf("uddg=");
            if (i >= 0) {
                String v = h.substring(i + 5);
                int amp = v.indexOf('&');
                if (amp >= 0) v = v.substring(0, amp);
                return URLDecoder.decode(v, "UTF-8");
            }
        } catch (Exception ignored) { }
        return h;
    }

    static List<Item> wikiSearch(String query) throws Exception {
        String api = "https://ko.wikipedia.org/w/api.php?action=query&list=search&srsearch=" + enc(query)
                + "&srlimit=4&format=json";
        String json = fetchWiki(api);
        List<Item> out = new ArrayList<Item>();
        Map<String, Object> root = MiniJson.obj(MiniJson.parse(json));
        Map<String, Object> queryObj = MiniJson.obj(root.get("query"));
        List<Object> arr = MiniJson.arr(queryObj.get("search"));
        for (Object o : arr) {
            Map<String, Object> m = MiniJson.obj(o);
            Item it = new Item();
            it.title = MiniJson.str(m, "title");
            it.snippet = TextExtract.cleanSnippet(MiniJson.str(m, "snippet"));
            it.url = "https://ko.wikipedia.org/wiki/" + enc(it.title == null ? "" : it.title);
            it.source = "위키백과";
            if (it.title != null && !it.title.isEmpty()) out.add(it);
        }
        return out;
    }

    /* ---------------- 도우미 ---------------- */

    public static String enc(String s) {
        try { return URLEncoder.encode(s == null ? "" : s, "UTF-8"); } catch (Exception e) { return ""; }
    }

    public static String hostOf(String url) {
        try {
            String host = new URL(url).getHost();
            return host == null ? "" : host.replaceFirst("^www\\.", "");
        } catch (Exception e) { return ""; }
    }
}
