package com.dk.tamagotchi.net;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * HTML/JSON 에서 사람이 읽을 글만 골라내는 순수 자바 도구.
 * 안드로이드 의존성이 없어서 그대로 단위 테스트한다.
 */
public final class TextExtract {

    private static final Pattern SCRIPT = Pattern.compile("(?is)<script\\b[^>]*>.*?</script>");
    private static final Pattern STYLE = Pattern.compile("(?is)<style\\b[^>]*>.*?</style>");
    private static final Pattern NOSCRIPT = Pattern.compile("(?is)<noscript\\b[^>]*>.*?</noscript>");
    private static final Pattern COMMENT = Pattern.compile("(?s)<!--.*?-->");
    private static final Pattern HEAD = Pattern.compile("(?is)<head\\b[^>]*>.*?</head>");
    private static final Pattern NOISE = Pattern.compile("(?is)<(nav|footer|aside|form|header|iframe|svg)\\b[^>]*>.*?</\\1>");
    private static final Pattern BLOCK = Pattern.compile("(?i)<(br|/p|/div|/li|/h[1-6]|/tr|/section|/article|/table)\\b[^>]*>");
    private static final Pattern TAG = Pattern.compile("(?s)<[^>]+>");
    private static final Pattern TITLE = Pattern.compile("(?is)<title\\b[^>]*>(.*?)</title>");
    private static final Pattern SPACES = Pattern.compile("[ \\t\\u00A0\\u200B]+");
    private static final Pattern MANY_NL = Pattern.compile("\\n{3,}");
    private static final Pattern WIKI_REF = Pattern.compile("\\[[0-9]{1,3}\\]");
    private static final Pattern ENTITY = Pattern.compile("&(#x?[0-9a-fA-F]{1,6}|[a-zA-Z]{2,10});");

    private TextExtract() { }

    /** HTML 한 장에서 본문만 남긴다. */
    public static String htmlToText(String html) {
        if (html == null) return "";
        String s = html;
        s = COMMENT.matcher(s).replaceAll(" ");
        s = SCRIPT.matcher(s).replaceAll(" ");
        s = STYLE.matcher(s).replaceAll(" ");
        s = NOSCRIPT.matcher(s).replaceAll(" ");
        s = HEAD.matcher(s).replaceAll(" ");
        s = NOISE.matcher(s).replaceAll("\n");
        s = BLOCK.matcher(s).replaceAll("\n");
        s = TAG.matcher(s).replaceAll(" ");
        s = decodeEntities(s);
        return normalize(s);
    }

    /** 페이지 제목 뽑기 */
    public static String htmlTitle(String html) {
        if (html == null) return "";
        Matcher m = TITLE.matcher(html);
        if (m.find()) {
            String t = normalizeInline(decodeEntities(TAG.matcher(m.group(1)).replaceAll(" ")));
            return t.replaceFirst("\\s*[-–—]\\s*위키백과.*$", "").trim();
        }
        return "";
    }

    /** 위키백과 extracts 응답을 읽기 좋게 */
    public static String cleanWikiText(String text) {
        if (text == null) return "";
        String s = WIKI_REF.matcher(text).replaceAll("");
        s = s.replace("\r\n", "\n").replace('\r', '\n');
        s = s.replaceAll("(?m)^=+\\s*(.*?)\\s*=+$", "\n$1\n");
        s = s.replaceAll("(?m)^\\s*(참고 문헌|외부 링크|같이 보기|각주)\\s*$", "\n[$1]\n");
        return normalize(s);
    }

    /** 공백/줄바꿈 정리 */
    public static String normalize(String text) {
        if (text == null) return "";
        String s = text.replace("\r\n", "\n").replace('\r', '\n');
        s = SPACES.matcher(s).replaceAll(" ");
        StringBuilder sb = new StringBuilder(s.length());
        int newlines = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\n') {
                // 줄 끝 공백 제거 + 빈 줄은 최대 한 줄까지만 (문단 구분 유지)
                while (sb.length() > 0 && sb.charAt(sb.length() - 1) == ' ') sb.setLength(sb.length() - 1);
                if (sb.length() == 0) continue;
                if (newlines < 2) { sb.append('\n'); newlines++; }
            } else if (c == ' ') {
                // 줄 첫머리 공백은 버린다
                if (sb.length() == 0 || sb.charAt(sb.length() - 1) == '\n') continue;
                sb.append(c);
                newlines = 0;
            } else {
                sb.append(c);
                newlines = 0;
            }
        }
        String out = MANY_NL.matcher(sb.toString()).replaceAll("\n\n");
        return out.trim();
    }

    public static String normalizeInline(String s) {
        if (s == null) return "";
        return SPACES.matcher(s.replace('\n', ' ')).replaceAll(" ").trim();
    }

    /** HTML 엔티티 풀기 */
    public static String decodeEntities(String s) {
        if (s == null) return "";
        Matcher m = ENTITY.matcher(s);
        StringBuffer out = new StringBuffer(s.length());
        while (m.find()) {
            String body = m.group(1);
            String rep;
            if (body.startsWith("#")) {
                try {
                    int cp = body.startsWith("#x") || body.startsWith("#X")
                            ? Integer.parseInt(body.substring(2), 16)
                            : Integer.parseInt(body.substring(1));
                    rep = new String(Character.toChars(cp));
                } catch (Exception e) {
                    rep = m.group(0);
                }
            } else {
                rep = named(body);
            }
            m.appendReplacement(out, Matcher.quoteReplacement(rep));
        }
        m.appendTail(out);
        return out.toString();
    }

    private static String named(String name) {
        String n = name.toLowerCase();
        switch (n) {
            case "nbsp": return " ";
            case "amp": return "&";
            case "lt": return "<";
            case "gt": return ">";
            case "quot": return "\"";
            case "apos": return "'";
            case "ndash": return "-";
            case "mdash": return "—";
            case "hellip": return "…";
            case "middot": return "·";
            case "times": return "×";
            case "rsquo": case "lsquo": return "'";
            case "ldquo": case "rdquo": return "\"";
            case "deg": return "°";
            case "bulla": return "•";
            default: return "&" + name + ";";
        }
    }

    /** 검색 결과 요약문에서 태그/엔티티 정리 */
    public static String cleanSnippet(String html) {
        if (html == null) return "";
        String s = TAG.matcher(html).replaceAll("");
        s = decodeEntities(s);
        return normalizeInline(s);
    }

    /** 긴 글을 여러 구절로 나눈다 (책장 검색/미리보기용) */
    public static List<String> paragraphs(String text, int maxLen) {
        List<String> out = new ArrayList<String>();
        if (text == null) return out;
        String[] lines = text.split("\n");
        StringBuilder cur = new StringBuilder();
        for (String line : lines) {
            String t = line.trim();
            if (t.isEmpty()) {
                if (cur.length() > 0) { out.add(cur.toString()); cur.setLength(0); }
                continue;
            }
            if (cur.length() + t.length() + 1 > maxLen && cur.length() > 0) {
                out.add(cur.toString());
                cur.setLength(0);
            }
            if (cur.length() > 0) cur.append('\n');
            cur.append(t);
        }
        if (cur.length() > 0) out.add(cur.toString());
        return out;
    }
}
