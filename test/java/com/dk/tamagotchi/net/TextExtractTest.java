package com.dk.tamagotchi.net;

import java.util.List;
import java.util.Map;

/** 인터넷 글 추출/정리 단위 테스트 (외부 라이브러리 없이 main 으로 실행) */
public final class TextExtractTest {

    private static int pass = 0;
    private static int fail = 0;

    public static void main(String[] args) {
        testHtmlToText();
        testEntities();
        testTitle();
        testWikiClean();
        testNormalize();
        testMiniJson();
        testWikiExtract();
        testWikiSearchJson();
        testDdgParse();
        testDdgUrl();
        testParagraphs();
        testSnippet();

        System.out.println();
        System.out.println("RESULT " + pass + " passed, " + fail + " failed");
        if (fail > 0) System.exit(1);
    }

    private static void check(String name, boolean cond, String detail) {
        if (cond) { pass++; System.out.println("PASS  " + name + (detail.isEmpty() ? "" : "  (" + detail + ")")); }
        else { fail++; System.out.println("FAIL  " + name + "  (" + detail + ")"); }
    }

    private static void testHtmlToText() {
        String html = "<html><head><title>아두이노 - 위키백과</title><style>.x{color:red}</style></head>"
                + "<body><nav>메뉴 홈 문서</nav><h1>아두이노</h1>"
                + "<p>아두이노는 <b>오픈 소스</b> 전자 보드이다.</p>"
                + "<script>var a=1;</script>"
                + "<div>센서를 읽고 모터를 움직인다.<br>학습이 쉽다.</div>"
                + "<footer>© 위키백과</footer></body></html>";
        String text = TextExtract.htmlToText(html);
        check("html: 본문 유지", text.contains("아두이노는 오픈 소스 전자 보드이다."), text.replace("\n", "\\n"));
        check("html: script 제거", !text.contains("var a=1"), "");
        check("html: style 제거", !text.contains("color:red"), "");
        check("html: nav 제거", !text.contains("메뉴 홈 문서"), "");
        check("html: footer 제거", !text.contains("© 위키백과"), "");
        check("html: br -> 줄바꿈", text.contains("센서를 읽고 모터를 움직인다.\n학습이 쉽다."), text);
        check("html: 태그 없음", text.indexOf('<') < 0, "");
    }

    private static void testEntities() {
        String s = TextExtract.decodeEntities("AT&amp;T &lt;ESP32&gt; &quot;센서&quot; &#54840;&#xD638; &nbsp;끝&hellip;");
        check("entity: and/lt/gt/quot", s.contains("AT&T <ESP32> \"센서\""), s);
        check("entity: 10진/16진", s.contains("호호"), s);
        check("entity: nbsp/hellip", s.contains("끝…"), s);
    }

    private static void testTitle() {
        String t = TextExtract.htmlTitle("<html><head><title>  ESP32 &amp; 와이파이  </title></head></html>");
        check("title: 추출+디코드", t.equals("ESP32 & 와이파이"), t);
    }

    private static void testWikiClean() {
        String wiki = "== 개요 ==\n아두이노는 마이크로컨트롤러 보드이다.[1] 1980년대에 시작되었다.[12]\n\n== 같이 보기 ==\n* 라즈베리 파이";
        String clean = TextExtract.cleanWikiText(wiki);
        check("wiki: 각주 제거", !clean.contains("[1]") && !clean.contains("[12]"), clean.replace("\n", "\\n"));
        check("wiki: 제목 유지", clean.contains("개요") && !clean.contains("=="), clean);
        check("wiki: 본문 유지", clean.contains("마이크로컨트롤러 보드이다."), "");
    }

    private static void testNormalize() {
        String n = TextExtract.normalize("첫 줄   입니다\n\n\n\n둘째   줄\t입니다\n");
        check("normalize: 공백/빈줄", n.equals("첫 줄 입니다\n\n둘째 줄 입니다"), n.replace("\n", "\\n"));
    }

    private static void testMiniJson() {
        String json = "{\"query\":{\"pages\":{\"123\":{\"title\":\"ESP32\",\"extract\":\"ESP32는\\n와이파이 보드 \\u0041\"}}},\"n\":3}";
        Map<String, Object> root = MiniJson.obj(MiniJson.parse(json));
        Map<String, Object> query = MiniJson.obj(root.get("query"));
        Map<String, Object> pages = MiniJson.obj(query.get("pages"));
        Map<String, Object> page = MiniJson.obj(pages.get("123"));
        check("json: 중첩 파싱", "ESP32".equals(MiniJson.str(page, "title")), String.valueOf(page));
        check("json: 이스케이프", MiniJson.str(page, "extract").contains("ESP32는\n와이파이 보드 A"), MiniJson.str(page, "extract"));
        check("json: 숫자", root.get("n") instanceof Number, String.valueOf(root.get("n")));
        check("json: serialize", MiniJson.escape("줄\n\"따옴표\"").equals("줄\\n\\\"따옴표\\\""), MiniJson.escape("줄\n\"따옴표\""));
    }

    private static void testWikiExtract() {
        String json = "{\"query\":{\"pages\":{\"42\":{\"pageid\":42,\"title\":\"아두이노\",\"extract\":"
                + "\"아두이노(Arduino)는 오픈 소스 하드웨어이다.[1]\\n\\n== 역사 ==\\n2005년에 시작되었다.\"}}}}";
        WebText.Article a = WebText.parseWikiExtract(json);
        check("wiki json: 문서 파싱", a != null && "아두이노".equals(a.title), a == null ? "null" : a.title);
        check("wiki json: 각주 제거", a != null && !a.text.contains("[1]"), a == null ? "" : a.text);
        check("wiki json: url", a != null && a.url.contains("%EC%95%84%EB%91%90%EC%9D%B4%EB%85%B8"), a == null ? "" : a.url);
        WebText.Article missing = WebText.parseWikiExtract("{\"query\":{\"pages\":{\"-1\":{\"title\":\"X\",\"missing\":\"\"}}}}");
        check("wiki json: 없는 문서", missing == null, "null expected");
    }

    private static void testWikiSearchJson() {
        String json = "{\"query\":{\"search\":[{\"title\":\"ESP32\",\"snippet\":\"<span class=\\\"searchmatch\\\">ESP32</span>는 와이파이 칩이다\"},"
                + "{\"title\":\"아두이노\",\"snippet\":\"오픈 소스 보드\"}]}}";
        Map<String, Object> root = MiniJson.obj(MiniJson.parse(json));
        List<Object> arr = MiniJson.arr(MiniJson.obj(root.get("query")).get("search"));
        check("search json: 개수", arr.size() == 2, "size=" + arr.size());
        String snip = MiniJson.str(MiniJson.obj(arr.get(0)), "snippet");
        String clean = TextExtract.cleanSnippet(snip);
        check("search json: 태그 제거", clean.equals("ESP32는 와이파이 칩이다"), clean);
    }

    private static void testDdgParse() {
        String html = "<div class=\"result\">"
                + "<a rel=\"nofollow\" class=\"result__a\" href=\"//duckduckgo.com/l/?uddg=https%3A%2F%2Fko.wikipedia.org%2Fwiki%2FESP32&amp;rut=abc\">ESP32 - 위키백과</a>"
                + "<a class=\"result__snippet\" href=\"#\">ESP32는 <b>와이파이</b>와 블루투스가 내장된 칩이다.</a>"
                + "</div><div class=\"result\">"
                + "<a rel=\"nofollow\" class=\"result__a\" href=\"https://www.arduino.cc/\">Arduino 공식</a>"
                + "<a class=\"result__snippet\" href=\"#\">아두이노 보드와 IDE</a></div>";
        List<WebText.Item> items = WebText.parseDdg(html);
        check("ddg: 결과 2개", items.size() == 2, "size=" + items.size());
        if (items.size() == 2) {
            check("ddg: 제목", items.get(0).title.equals("ESP32 - 위키백과"), items.get(0).title);
            check("ddg: uddg 디코드", items.get(0).url.equals("https://ko.wikipedia.org/wiki/ESP32"), items.get(0).url);
            check("ddg: 요약 태그 제거", items.get(0).snippet.equals("ESP32는 와이파이와 블루투스가 내장된 칩이다."), items.get(0).snippet);
            check("ddg: 두번째 url", items.get(1).url.equals("https://www.arduino.cc/"), items.get(1).url);
        }
    }

    private static void testDdgUrl() {
        check("ddg url: 일반", WebText.cleanDdgUrl("https://a.com/b").equals("https://a.com/b"), "");
        check("ddg url: // 처리", WebText.cleanDdgUrl("//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.com%2Fb&rut=1").equals("https://a.com/b"), "");
    }

    private static void testParagraphs() {
        List<String> ps = TextExtract.paragraphs("첫 문단\n입니다\n\n둘째 문단\n\n\n셋째", 80);
        check("paragraphs: 나누기", ps.size() == 3, "size=" + ps.size());
        check("paragraphs: 내용", ps.get(0).equals("첫 문단\n입니다"), ps.get(0));
    }

    private static void testSnippet() {
        check("snippet: 엔티티", TextExtract.cleanSnippet("A &amp; B <b>굵게</b>").equals("A & B 굵게"), TextExtract.cleanSnippet("A &amp; B <b>굵게</b>"));
        check("host", WebText.hostOf("https://www.arduino.cc/en/").equals("arduino.cc"), WebText.hostOf("https://www.arduino.cc/en/"));
    }
}
