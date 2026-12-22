package com.magarin.myforward;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 通知の取得状況を WebView 側から読むためのブリッジ。
 *
 * 通知そのものの受け取りは NotificationCaptureService が行い、ここは
 * 「許可されているか」「何が取れたか」を渡すだけ。
 */
@CapacitorPlugin(name = "NotificationCapture")
public class NotificationCapturePlugin extends Plugin {

    private final Runnable tellRecorded = () -> notifyListeners("recorded", new JSObject());

    /**
     * アプリを開いている間に記録したら、画面に知らせる。
     *
     * 切れていた受け取りがつながって通知欄を拾い直せるのは、アプリを開いてから少しあと。
     * 開いた瞬間の読み直し（getRecords）には間に合わず、もう一度開き直すまで出なかった
     */
    @Override
    public void load() {
        NotificationCaptureService.watch(tellRecorded);
    }

    @Override
    protected void handleOnDestroy() {
        NotificationCaptureService.unwatch(tellRecorded);
    }

    /**
     * 「通知へのアクセス」が許可されているか。
     *
     * この権限は実行時ダイアログでは取れないので、requestPermissions ではなく
     * 設定に書かれた一覧に自分がいるかで判定する。
     */
    @PluginMethod
    public void isPermissionGranted(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", hasNotificationAccess(getContext()));
        call.resolve(result);
    }

    /** 「通知へのアクセス」の設定画面を開く（ユーザー自身に許可してもらう） */
    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /**
     * 記録済みの通知を新しい順で返す。
     * 返す前に通知欄に残っている通知を拾い直す（リスナーが切れていた間の分）
     */
    @PluginMethod
    public void getRecords(PluginCall call) {
        NotificationCaptureService.syncActive(getContext());
        JSObject result = new JSObject();
        result.put("records", NotificationStore.getRecords(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void clearRecords(PluginCall call) {
        NotificationStore.clearRecords(getContext());
        call.resolve();
    }

    /** 設定画面で表示を絞り込む送り主（空配列＝すべて表示）。記録は絞らない */
    @PluginMethod
    public void getAllowedPackages(PluginCall call) {
        JSObject result = new JSObject();
        result.put("packages", NotificationStore.getAllowedPackages(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void setAllowedPackages(PluginCall call) {
        // getArray は Capacitor の JSArray（JSONArray のサブクラス）を返す
        JSArray packages = call.getArray("packages", new JSArray());
        NotificationStore.setAllowedPackages(getContext(), packages == null ? new JSArray() : packages);
        call.resolve();
    }

    private boolean hasNotificationAccess(Context context) {
        String enabled = Settings.Secure.getString(
                context.getContentResolver(), "enabled_notification_listeners");
        if (enabled == null || enabled.isEmpty()) return false;

        ComponentName self = new ComponentName(context, NotificationCaptureService.class);
        for (String entry : enabled.split(":")) {
            ComponentName component = ComponentName.unflattenFromString(entry);
            if (component != null && component.equals(self)) return true;
        }
        return false;
    }
}
