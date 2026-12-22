package com.magarin.myforward;

import static org.junit.Assert.assertTrue;

import android.content.Intent;

import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TestRule;
import org.junit.runner.RunWith;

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

    @Test
    public void カードの利用通知が_未確定の支出になる() throws Exception {
        app.shell("cmd notification allow_listener com.magarin.myforward/com.magarin.myforward.NotificationCaptureService");
        app.shell("cmd notification post -t MyJCB e2e 【カード名称】JCB【利用金額】1,840円【利用先】テスト店");
        app.waitUntil("通知が記録される", () -> NotificationStore.getRecords(app.context).toString().contains("1,840"));
        app.goHome();
        app.bringToFront();
        app.waitForText("未確定の支出");
        app.waitForText("1,840");
        app.screenshot("5-inbox");
    }
}
