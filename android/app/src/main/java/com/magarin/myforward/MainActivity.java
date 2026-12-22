package com.magarin.myforward;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * 起動 Intent（ショートカット・共有シート・通知）は 1 回だけ渡す。
     *
     * getIntent() は画面が作り直されても同じものを返し続ける。Capacitor はそれを
     * 起動 URL として持ち続けるので、文字サイズの変更や、OS に落とされた後の復帰、
     * 画面の再読み込みのたびに「支出を追加」がまた開いてしまう。
     * そこで Capacitor に見せる前に外し、新しく来た Intent として 1 回だけ流す
     * （WebView の準備ができるまでは、各プラグインの通知が取っておく）。
     */
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Bridge の生成前に登録する必要がある
        registerPlugin(NotificationCapturePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(SharedTextPlugin.class);
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(IconPlugin.class);
        registerPlugin(SaveFilePlugin.class);

        Intent launch = getIntent();
        setIntent(new Intent(Intent.ACTION_MAIN));
        super.onCreate(savedInstanceState);

        if (savedInstanceState == null && !isReplay(launch)) onNewIntent(launch);
    }

    /** 「最近使ったアプリ」から開き直すと、前回の起動 Intent がもう一度届く */
    private static boolean isReplay(Intent intent) {
        return intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
    }
}
