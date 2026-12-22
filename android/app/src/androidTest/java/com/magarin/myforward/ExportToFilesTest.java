package com.magarin.myforward;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.os.SystemClock;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.provider.Settings;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.BySelector;
import androidx.test.uiautomator.Until;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TestRule;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * データの書き出し先に、スマホの「ファイル」を選べること。
 *
 * 保存先を選ぶのはアプリの外の画面なので、ブラウザのテストでは「呼んだ」ところまでしか
 * 見えない。端末に入れて押し、保存されたファイルの中身と、読み込んで戻るところまで確かめる。
 */
@RunWith(AndroidJUnit4.class)
public class ExportToFilesTest {

    private static final String KEY = "cc_fixed_jcb";
    private static final String RECORD =
        "[{\"id\":\"e2e\",\"name\":\"電気\",\"amount\":12345,\"category\":\"光熱費\",\"day\":10}]";
    private static final String FILE = "myforward_backup_" + today("yyyy-MM-dd") + ".json";

    private static final BySelector SAVE = By.res("android:id/button1");
    private static final BySelector FILE_NAME = By.clazz("android.widget.EditText");
    private static final BySelector SAVED_FILE = By.text(FILE).clazz("android.widget.TextView");

    private final AppDriver app = new AppDriver();

    @Rule
    public final TestRule keepScreen = app.keepScreenOnFailure();

    @Before
    public void データ管理を開く() throws Exception {
        app.shell("mkdir -p /sdcard/Documents");
        app.shell("find /sdcard/Download /sdcard/Documents -name myforward_* -delete");
        app.start(KEY, RECORD);
        app.tap("設定を開く");
        app.tap("データ管理");
        app.waitForText("まだ書き出していません");
    }

    private static String today(String pattern) {
        return new SimpleDateFormat(pattern, Locale.US).format(new Date());
    }

    /** 選んだ場所にできたファイル。無ければ空 */
    private String savedIn(String folder) throws Exception {
        return app.shell("cat /sdcard/" + folder + "/" + FILE);
    }

    private static String recordIn(String file) throws Exception {
        return new JSONObject(file).getJSONObject("data").getString(KEY);
    }

    @Test
    public void 保存先を選ぶ画面が開き_保存を押すとファイルができる() throws Exception {
        app.tap("書き出す");
        app.inFiles(SAVE);
        assertEquals(FILE, app.inFiles(FILE_NAME).getText());
        app.screenshot("1-picker");
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        app.screenshot("3-saved");
        assertTrue(app.shows("最後に書き出した日"));
        assertEquals(RECORD, recordIn(savedIn("Download")));
    }

    @Test
    public void 端末の中のフォルダを選んで保存できる() throws Exception {
        app.tap("書き出す");
        app.inFiles(SAVE);
        app.openPlaces();
        BySelector phone = By.text(Settings.Global.getString(app.context.getContentResolver(), "device_name"));
        app.inFiles(phone);
        app.screenshot("2-places");
        app.tapInFiles(phone);
        app.tapInFiles(By.text("Documents"));
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        assertEquals(RECORD, recordIn(savedIn("Documents")));
        assertFalse(savedIn("Download").contains("e2e"));
    }

    @Test
    public void SDカードを選んで保存できる() throws Exception {
        StorageVolume card = null;
        for (StorageVolume v : app.context.getSystemService(StorageManager.class).getStorageVolumes()) {
            if (v.isRemovable()) card = v;
        }
        assumeTrue("SD カードの無い端末", card != null);
        String file = "/storage/" + card.getUuid() + "/" + FILE;
        app.shell("rm -f " + file);

        app.tap("書き出す");
        app.inFiles(SAVE);
        app.openPlaces();
        app.tapInFiles(By.text(card.getDescription(app.context)));
        app.waitUntil("一覧が閉じる", () -> !app.device.hasObject(By.text("次に保存:")));
        app.screenshot("2-sd-card");
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        assertEquals(RECORD, recordIn(app.shell("cat " + file)));
    }

    private void openCloud() {
        app.tap("書き出す");
        app.inFiles(SAVE);
        app.openPlaces();
        app.tapInFiles(By.text(CloudLikeProvider.TITLE));
        app.waitUntil("一覧が閉じる", () -> !app.device.hasObject(By.text("次に保存:")));
    }

    /** 大きさが分からず、作ったばかりのファイルは開けず、閉じたあとに中身が変わる保存先 */
    @Test
    public void クラウドのような保存先にも保存できる() throws Exception {
        openCloud();
        app.screenshot("9-cloud");
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        assertEquals(Collections.emptyList(), keptFiles());
    }

    @Test
    public void 上書きの途中で通信が切れたら_保存したと言わず_前の中身を残す() throws Exception {
        openCloud();
        app.tapInFiles(By.text(CloudLikeProvider.BREAKS));
        app.tapInFiles(SAVE);
        app.tapInFiles(By.text("OK"));
        app.waitForText("書き込んだファイルを読み返すと、中身が違っていました");
        app.waitForText("この日時に上書きしたファイルの、元の中身");
        app.screenshot("9-cloud-broken");
        assertTrue(app.shows("まだ書き出していません"));
        assertEquals(1, keptFiles().size());
        File kept = new File(app.backups(), keptFiles().get(0));
        assertEquals(CloudLikeProvider.PREVIOUS, new String(Files.readAllBytes(kept.toPath()), StandardCharsets.UTF_8));
    }

    @Test
    public void 前のファイルを選んで上書きすると_前の中身は残らない() throws Exception {
        String longer = RECORD.replace("電気", new String(new char[5000]).replace("\0", "電"));
        app.js("localStorage.setItem('" + KEY + "'," + JSONObject.quote(longer) + ")");
        app.tap("書き出す");
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        assertEquals(longer, recordIn(savedIn("Download")));

        app.js("localStorage.setItem('" + KEY + "'," + JSONObject.quote(RECORD) + ")");
        app.tap("書き出す");
        app.tapInFiles(SAVED_FILE);
        app.tapInFiles(SAVE);
        app.tapInFiles(By.text("OK"));
        app.waitUntil("短くなる", () -> {
            try {
                String file = savedIn("Download");
                return file.length() < 5000 && RECORD.equals(recordIn(file));
            } catch (Exception e) {
                return false; // 書いている途中
            }
        });
        // 書けたと確かめたら、前の中身を手元から消す
        app.waitUntil("退避した中身が消える", () -> keptFiles().isEmpty());
    }

    /** 上書きする前の中身を手元に残したファイル */
    private List<String> keptFiles() {
        List<String> kept = new ArrayList<>();
        String[] names = app.backups().list();
        if (names != null) for (String name : names) if (name.startsWith("myforward_kept_")) kept.add(name);
        return kept;
    }

    /** 書いている間に端末がアプリを落とした。書きかけの印と、上書きする前の中身が残っている */
    @Test
    public void 書いている途中で落とされたら_次に開いたときに知らせ_前の中身から戻せる() throws Exception {
        String before = RECORD.replace("12345", "67890");
        // 90 日たつと片付けられるので、決まった日付にしない
        String kept = "myforward_kept_" + today("yyyy-MM-dd") + "_174000.json";
        String at = today("M/d") + " 17:40";
        app.backups().mkdirs();
        File cache = app.context.getCacheDir();
        write(new File(cache, FILE + ".writing"), "{}");
        write(new File(app.backups(), kept), new JSONObject().put(KEY, before).toString());
        write(new File(app.backups(), kept.replace("174000", "174001") + SafeWriter.PART), "{");
        // 1 日より前に、ほかのアプリへ送ったときのもの
        File shared = new File(cache, "myforward_backup_2026-12-01.json");
        write(shared, "{}");
        assertTrue(shared.setLastModified(System.currentTimeMillis() - 25 * 60 * 60 * 1000L));

        app.reopen();
        app.waitForText("前の書き出しは途中で止まりました");
        app.screenshot("7-interrupted");
        assertFalse("家計の中身を残さない", shared.exists());
        assertEquals(Collections.singletonList(kept), keptFiles());

        app.tap("設定を開く");
        app.tap("データ管理");
        app.waitForText("この日時に上書きしたファイルの、元の中身");
        app.tap(at + " の控えから復元");
        app.waitForText(at + " に上書きしたファイルの、元の中身");
        app.tap("置き換える");
        app.waitForText("データを置き換えました");
        assertEquals(before, app.js("localStorage.getItem('" + KEY + "')"));

        // 知らせるのは 1 回だけ
        app.reopen();
        SystemClock.sleep(2000);
        assertFalse(app.shows("途中で止まりました"));
    }

    private static void write(File file, String text) throws IOException {
        Files.write(file.toPath(), text.getBytes(StandardCharsets.UTF_8));
    }

    /** メモリの少ない端末では、選んでいる間にアプリの画面が捨てられる */
    @Test
    public void 選んでいる間に画面が作り直されても_保存して知らせる() throws Exception {
        MainActivity before = app.current();
        app.tap("書き出す");
        app.inFiles(SAVE);
        app.instrumentation.runOnMainSync(before::recreate);
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        assertEquals(RECORD, recordIn(savedIn("Download")));
        assertTrue(app.isTrue("!!localStorage.getItem('cc_last_export_at')"));
    }

    @Test
    public void 選ばずに戻ったら_書き出したことにしない() throws Exception {
        app.tap("書き出す");
        app.inFiles(SAVE);
        app.backToApp();
        assertTrue(app.shows("まだ書き出していません"));
        assertFalse(app.shows("保存しました"));
        // もう一度押せる
        app.tap("書き出す");
        app.inFiles(SAVE);
        assertFalse(savedIn("Download").contains("e2e"));
    }

    @Test
    public void 保存したファイルを選んで_元に戻せる() throws Exception {
        app.tap("書き出す");
        app.tapInFiles(SAVE);
        app.waitForText("保存しました");
        app.js("localStorage.setItem('" + KEY + "', '[]')");

        app.tap("ファイルを選ぶ");
        app.inFiles(By.depth(0));
        if (app.device.wait(Until.findObject(SAVED_FILE), 5000) == null) {
            app.openPlaces();
            app.tapInFiles(By.text(Pattern.compile("Downloads|ダウンロード")));
        }
        app.screenshot("4-import");
        app.tapInFiles(SAVED_FILE);
        app.tap("置き換える");
        app.waitForText("データを置き換えました");
        assertEquals(RECORD, app.js("localStorage.getItem('" + KEY + "')"));
    }
}
