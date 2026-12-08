import com.dk.tamagotchi.net.WebText;
import java.util.List;
public class LiveTest {
  public static void main(String[] a) throws Exception {
    try {
      List<WebText.Item> items = WebText.search("ESP32");
      System.out.println("search items=" + items.size());
      for (WebText.Item it : items) System.out.println("  - " + it.title + " | " + it.url + " | " + it.snippet.substring(0, Math.min(60, it.snippet.length())));
    } catch (Exception e) { System.out.println("search ERR " + e); }
    try {
      WebText.Article art = WebText.article("아두이노");
      System.out.println("article title=" + art.title + " source=" + art.source + " len=" + art.text.length());
      System.out.println("  head: " + art.text.substring(0, Math.min(160, art.text.length())).replace("\n"," / "));
    } catch (Exception e) { System.out.println("article ERR " + e); }
    try {
      WebText.Article art = WebText.article("https://ko.wikipedia.org/wiki/ESP32");
      System.out.println("url title=" + art.title + " len=" + art.text.length());
    } catch (Exception e) { System.out.println("url ERR " + e); }
  }
}
