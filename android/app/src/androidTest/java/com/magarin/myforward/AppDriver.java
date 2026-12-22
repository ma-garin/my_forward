package com.magarin.myforward;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.util.Log;

import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.BySelector;
import androidx.test.uiautomator.StaleObjectException;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.rules.TestWatcher;
import org.junit.runner.Description;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 端末（エミュレータ）に入れたアプリを、画面の文言で探して指で押すように動かす。
 *
 * アプリの画面は WebView の中なので、場所は JavaScript に聞き、押すのは端末の側から
 * 本物のタップで行う。アプリの外（保存先を選ぶ「ファイル」など）は UiAutomator で探す。
 */
final class AppDriver {

    /** 画面写真と記録の目印。CI はこの名前で拾う */
    private static final String TAG = "E2E";
    private static final long WAIT = 30_000;

    private static final Pattern FILES_APP = Pattern.compile("com\\.(google\\.)?android\\.documentsui");

    /** 押せる場所の中心（端末の画素）。ほかのものに覆われていて押せないものは除く */
    private static final String POINT_OF =
        "(function (label) {"
            + "var name = function (n) { return (n.getAttribute('aria-label') || n.innerText || '').trim(); };"
            + "var all = Array.from(document.querySelectorAll('button,[role=button],[role=tab],a[href]'));"
            + "var hits = all.filter(function (n) { return name(n) === label; })"
            + "  .concat(all.filter(function (n) { return name(n) !== label && name(n).indexOf(label) === 0; }));"
            + "var center = function (n) {"
            + "  var r = n.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;"
            + "  var top = r.width ? document.elementFromPoint(x, y) : null;"
            + "  return top && n.contains(top) ? [Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio)] : null;"
            + "};"
            + "for (var i = 0; i < hits.length; i++) {"
            + "  if (!center(hits[i])) hits[i].scrollIntoView({ block: 'center' });"
            + "  if (center(hits[i])) return center(hits[i]);"
            + "}"
            + "return null;"
            + "})(%s)";

    final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    final UiDevice device = UiDevice.getInstance(instrumentation);
    final Context context = instrumentation.getTargetContext();

    // ─── アプリの中 ───────────────────────────────────────────

    /** 記録をこの 1 件だけにして、開き直したところから始める */
    void start(String key, String value) throws IOException {
        // 使っているスマホで動かすと、家計の記録が消える
        if (!Build.MODEL.startsWith("sdk_")) throw new AssertionError("エミュレータでだけ動かす: " + Build.MODEL);

        for (String pkg : new String[] { "com.google.android.documentsui", "com.android.documentsui" }) {
            // 前の試験で選んだ場所を覚えていると、開く場所が変わる
            shell("pm clear " + pkg);
            shell("cmd locale set-app-locales " + pkg + " --locales ja-JP");
        }
        // 前の試験の控えが残っていると、復元の案内が画面をふさぐ
        File[] old = backups().listFiles();
        if (old != null) for (File f : old) f.delete();

        // 前の試験の画面が残っていると、消える前の画面を操作してしまう
        instrumentation.runOnMainSync(() -> opened(Stage.values()).forEach(Activity::finishAndRemoveTask));
        waitUntil("前の画面が閉じる", () -> !isIn(Stage.values()));

        bringToFront();
        waitUntil("アプリが開く", () -> isTrue("!!document.querySelector('nav')"));
        js("localStorage.clear();"
            + "localStorage.setItem(" + JSONObject.quote(key) + "," + JSONObject.quote(value) + ");"
            + "history.replaceState(null, '')");
        reopen();
    }

    /** 端末の中の控え（自動バックアップの一覧に出るもの） */
    File backups() {
        return new File(context.getFilesDir(), "backups");
    }

    /** 画面を捨てて、最初から開き直す */
    void reopen() {
        js("window.beforeReload = true; location.reload()");
        waitUntil("アプリが開き直す", () -> isTrue("!window.beforeReload && !!document.querySelector('nav')"));
    }

    /** アイコンを押したときと同じ開き方。開いていれば前に出す */
    void bringToFront() {
        context.startActivity(context.getPackageManager().getLaunchIntentForPackage(context.getPackageName())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** ホームに戻る。見えなくなるまで待たないと、アプリは後ろに回ったと気づかない */
    void goHome() {
        device.pressHome();
        waitUntil("アプリが後ろに回る", () -> isIn(Stage.STOPPED));
    }

    /** 前面にあるアプリの画面。出ていなければ null */
    MainActivity current() {
        AtomicReference<MainActivity> found = new AtomicReference<>();
        instrumentation.runOnMainSync(() -> opened(Stage.RESUMED).forEach(found::set));
        return found.get();
    }

    private boolean isIn(Stage... stages) {
        boolean[] found = new boolean[1];
        instrumentation.runOnMainSync(() -> found[0] = !opened(stages).isEmpty());
        return found[0];
    }

    /** その段階にあるアプリの画面（画面のスレッドで呼ぶ） */
    private static List<MainActivity> opened(Stage... stages) {
        List<MainActivity> found = new ArrayList<>();
        for (Stage stage : stages) {
            if (stage == Stage.DESTROYED) continue;
            for (Activity a : ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(stage)) {
                if (a instanceof MainActivity) found.add((MainActivity) a);
            }
        }
        return found;
    }

    /** 画面の中で JavaScript を動かす。画面が無い・読み込み中のときは null */
    Object js(String script) {
        MainActivity activity = current();
        if (activity == null) return null;
        AtomicReference<String> json = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> {
            if (activity.getBridge() == null) {
                done.countDown();
                return;
            }
            activity.getBridge().getWebView().evaluateJavascript(script, (value) -> {
                json.set(value);
                done.countDown();
            });
        });
        try {
            if (!done.await(5, TimeUnit.SECONDS) || json.get() == null) return null;
            Object value = new JSONTokener(json.get()).nextValue();
            return value == JSONObject.NULL ? null : value;
        } catch (Exception e) {
            return null;
        }
    }

    boolean isTrue(String expression) {
        return Boolean.TRUE.equals(js(expression));
    }

    boolean shows(String text) {
        return isTrue("document.body.innerText.includes(" + JSONObject.quote(text) + ")");
    }

    void waitForText(String text) {
        waitUntil("「" + text + "」が出る", () -> shows(text));
    }

    /** ボタンを文言（または読み上げ名）で探し、その場所を押す。動いている間は待つ */
    void tap(String label) {
        String script = String.format(POINT_OF, JSONObject.quote(label));
        AtomicReference<String> last = new AtomicReference<>("");
        waitUntil("「" + label + "」を押せる", () -> {
            Object point = js(script);
            String now = point instanceof JSONArray ? point.toString() : "";
            return !now.isEmpty() && now.equals(last.getAndSet(now));
        });
        int[] origin = new int[2];
        MainActivity activity = current();
        instrumentation.runOnMainSync(() -> activity.getBridge().getWebView().getLocationOnScreen(origin));
        try {
            JSONArray point = new JSONArray(last.get());
            device.click(origin[0] + point.getInt(0), origin[1] + point.getInt(1));
        } catch (org.json.JSONException e) {
            throw new AssertionError(e);
        }
    }

    // ─── アプリの外（Android の画面） ─────────────────────────

    /** 端末の「ファイル」の画面にあるもの */
    UiObject2 inFiles(BySelector selector) {
        UiObject2 found = device.wait(Until.findObject(By.copy(selector).pkg(FILES_APP)), WAIT);
        if (found == null) throw new AssertionError("「ファイル」の画面に無い: " + selector);
        return found;
    }

    /** 端末の「ファイル」の画面にあるものを押す。読み込みで並べ直されたら、探し直して押す */
    void tapInFiles(BySelector selector) {
        waitUntil("「ファイル」の画面で押せる: " + selector, () -> {
            UiObject2 found = device.findObject(By.copy(selector).pkg(FILES_APP));
            if (found == null) return false;
            try {
                found.click();
                return true;
            } catch (StaleObjectException e) {
                return false;
            }
        });
    }

    /** 「ファイル」の左の一覧（ダウンロード・端末の中・SD カード・ドライブ）を開く */
    void openPlaces() {
        tapInFiles(By.desc(Pattern.compile(".*(Show roots|ルートを表示).*")));
    }

    /** 戻るを押して、アプリの画面まで戻る（キーボードを閉じるだけの 1 回がありうる） */
    void backToApp() {
        for (int i = 0; i < 3 && current() == null; i++) {
            device.pressBack();
            // 戻りきる前にもう一度押すと、アプリの中まで戻ってしまう
            long until = SystemClock.uptimeMillis() + 3000;
            while (current() == null && SystemClock.uptimeMillis() < until) SystemClock.sleep(150);
        }
        waitUntil("アプリに戻る", () -> current() != null);
    }

    /** 端末側の操作。アプリの権限ではなく adb shell と同じ権限で動く */
    String shell(String command) throws IOException {
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(
                instrumentation.getUiAutomation().executeShellCommand(command))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        }
    }

    void screenshot(String name) throws IOException {
        device.waitForIdle();
        SystemClock.sleep(500); // 開く動きが終わるのを待つ
        shell("screencap -p /sdcard/Pictures/e2e-" + name + ".png");
    }

    // ─── 待つ・残す ───────────────────────────────────────────

    void waitUntil(String what, BooleanSupplier condition) {
        long until = SystemClock.uptimeMillis() + WAIT;
        while (!condition.getAsBoolean()) {
            if (SystemClock.uptimeMillis() > until) throw new AssertionError("待っても、" + what + "ことが無い");
            SystemClock.sleep(150);
        }
    }

    /** 落ちたときに、そのときの画面を写真と文字で残す */
    TestWatcher keepScreenOnFailure() {
        return new TestWatcher() {
            @Override
            protected void failed(Throwable e, Description description) {
                String name = "failed-" + Integer.toHexString(description.getMethodName().hashCode());
                Log.e(TAG, name + " = " + description.getMethodName(), e);
                try {
                    screenshot(name);
                    ByteArrayOutputStream xml = new ByteArrayOutputStream();
                    device.dumpWindowHierarchy(xml);
                    Matcher node = Pattern.compile("<node [^>]*>").matcher(xml.toString("UTF-8"));
                    while (node.find()) {
                        String line = node.group().replaceAll(" [a-z-]+=\"(false|true|)\"", "");
                        if (line.contains(" text=") || line.contains(" content-desc=")) Log.e(TAG, line);
                    }
                } catch (IOException io) {
                    Log.e(TAG, "画面を残せませんでした", io);
                }
            }
        };
    }
}
