package com.magarin.myforward;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.Intent;
import android.os.SystemClock;

import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TestRule;
import org.junit.runner.RunWith;

import java.io.IOException;

/** Android とのつなぎ目（戻るボタン・共有・通知）。ブラウザのテストでは本物が無いところ */
@RunWith(AndroidJUnit4.class)
public class OnDeviceTest {

    private static final String DIALOGS = "document.querySelectorAll('.MuiDialog-root').length";

    private final AppDriver app = new AppDriver();

    @Rule
    public final TestRule keepScreen = app.keepScreenOnFailure();

    @Before
    public void 記録の無い状態で開く() throws Exception {
        app.start("cc_fixed_jcb", "[]");
    }

    @Test
    public void 戻るボタンは手前の1枚だけを閉じる() throws Exception {
        app.tap("設定を開く");
        app.tap("カード設定");
        app.tap("カードを追加");
        app.waitUntil("入力画面が開く", () -> app.isTrue(DIALOGS + " === 1"));

        app.device.pressBack();
        app.waitUntil("入力画面だけ閉じる", () -> app.isTrue(DIALOGS + " === 0"));
        assertTrue(app.isTrue("!!document.querySelector('[aria-label=\"設定の一覧へ戻る\"]')"));

        app.device.pressBack();
        app.waitUntil("設定の一覧に戻る", () -> app.isTrue("!!document.querySelector('[aria-label=\"設定を閉じる\"]')"));

        app.device.pressBack();
        app.waitUntil("設定が閉じる", () -> app.isTrue("!document.querySelector('[aria-label=\"設定を閉じる\"]')"));
        assertTrue("アプリは開いたまま", app.current() != null);
    }

    @Test
    public void ほかのアプリから共有した金額が_支出の追加に入る() {
        app.context.startActivity(new Intent(Intent.ACTION_SEND)
            .setClass(app.context, MainActivity.class)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, "ユニクロ 2,990円")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        app.waitForText("支出を追加");
        app.waitForText("2,990");
    }

    private void allowListener(boolean allow) throws Exception {
        app.shell("cmd notification " + (allow ? "allow" : "disallow")
            + "_listener com.magarin.myforward/com.magarin.myforward.NotificationCaptureService");
    }

    private void postCardUse(String shop, String amount) throws Exception {
        app.shell("cmd notification post -t MyJCB " + shop + " 【カード名称】JCB【利用金額】" + amount + "円【利用先】" + shop);
    }

    private void waitUntilCaptured(String amount) {
        app.waitUntil("通知が記録される", () -> NotificationStore.getRecords(app.context).toString().contains(amount));
    }

    @Test
    public void カードの利用通知が_未確定の支出になる() throws Exception {
        allowListener(true);
        postCardUse("テスト店", "1,840");
        waitUntilCaptured("1,840");
        app.goHome();
        app.bringToFront();
        app.waitForText("未確定の支出");
        app.waitForText("1,840");
        app.screenshot("5-inbox");
    }

    /** 省電力などで受け取りが切れていると、つながって拾い直せるのは、アプリを開いたあとになる */
    @Test
    public void 受け取りが切れていた間の通知も_つながれば開いたまま出る() throws Exception {
        allowListener(false);
        postCardUse("切れていた間の店", "2,340");
        SystemClock.sleep(2000);
        assertFalse(app.shows("2,340"));
        allowListener(true);
        app.waitForText("切れていた間の店");

        // つながっている間に届いた分も、開いたまま出る
        postCardUse("開いている間の店", "3,450");
        app.waitForText("開いている間の店");
        app.screenshot("6-inbox-live");
    }

    /** 厳密な時刻の許可（アラームとリマインダー）は既定で下りない。求めると、開くたびに端末の設定画面が前に出る */
    @Test
    public void 締め日の知らせをオンにしても_端末の設定画面は開かず_予定は登録される() throws Exception {
        app.shell("pm grant com.magarin.myforward android.permission.POST_NOTIFICATIONS");
        app.start("cc_reminders_enabled", "1");
        app.waitUntil("予定が登録される", () -> alarms().contains("TimedNotificationPublisher"));
        SystemClock.sleep(2000);
        assertTrue("アプリが前に出たまま", app.current() != null);
        app.screenshot("9-reminders");
    }

    private String alarms() {
        try {
            return app.shell("dumpsys alarm");
        } catch (IOException e) {
            throw new AssertionError(e);
        }
    }

    /** GitHub の API は回線ごとに回数の上限があり、使い切られていると 403 を返す。リリースの画面は実物を見にいく */
    @Test
    public void 更新の確認は_APIに断られても_リリースの画面から番号を読む() throws Exception {
        app.js("window.fetch = () => Promise.resolve(new Response('', { status: 403 }))");
        app.tap("設定を開く");
        app.tap("アプリ情報");
        app.tap("更新を確認");
        app.waitForText("最新: android-");
        app.screenshot("8-update-check");
    }
}
