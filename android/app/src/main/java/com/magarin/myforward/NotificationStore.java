package com.magarin.myforward;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.List;

/**
 * 取得した通知の保存先。
 *
 * 通知はアプリが閉じている間に届くので、WebView 側の localStorage には置けない。
 * ネイティブ側の SharedPreferences に即書きし、アプリを開いたときに読み出す。
 *
 * 解析用の下調べが目的なので DB は使わず、JSON 配列を 1 キーに入れるだけにする。
 * 何をいつまで残すかは NotificationRetention が決める。読むときにも同じ決まりを
 * 通すので、決まりを変える前に貯まった分もそこで整う。
 *
 * 他アプリの通知の中身なので、バックアップにも機種変更の移行にも含めない
 * （res/xml/data_extraction_rules.xml と full_backup_content.xml が PREFS の名前で除いている）。
 */
final class NotificationStore {

    private static final String PREFS = "notification_capture";
    private static final String KEY_RECORDS = "records";
    private static final String KEY_ALLOWED = "allowed_packages";

    /** 記録が変わったら呼ぶ相手（開いているアプリの画面）。開いていなければ null */
    private static volatile Runnable watcher;

    private NotificationStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** 記録が変わるたびに onChange を呼ぶ。呼ぶ相手は 1 つだけ（あとから来たほう） */
    static void watch(Runnable onChange) {
        watcher = onChange;
    }

    /** onChange を呼ぶのをやめる。もう別の相手に替わっていれば何もしない */
    static void unwatch(Runnable onChange) {
        if (watcher == onChange) watcher = null;
    }

    /** 記録を新しい順で返す */
    static JSONArray getRecords(Context context) {
        return addRecords(context, Collections.<JSONObject>emptyList());
    }

    /**
     * 記録を足して、足したあとの全件を新しい順で返す。
     *
     * 通知欄の読み直し（NotificationCaptureService.syncActive）は開くたびに同じ
     * 通知を見るので、何も変わらなければ書かない。1 件ずつ全件を読み書きしないよう、
     * まとめて受け取る。
     */
    static synchronized JSONArray addRecords(Context context, List<JSONObject> added) {
        String raw = prefs(context).getString(KEY_RECORDS, "[]");
        JSONArray next = NotificationRetention.merge(parse(raw), added, System.currentTimeMillis());
        String json = next.toString();
        if (!json.equals(raw)) {
            prefs(context).edit().putString(KEY_RECORDS, json).apply();
            Runnable onChange = watcher;
            if (onChange != null) onChange.run();
        }
        return next;
    }

    static synchronized void clearRecords(Context context) {
        prefs(context).edit().remove(KEY_RECORDS).apply();
    }

    /**
     * 設定画面で表示を絞り込む送り主（空なら全部表示）。
     * 記録はこれに関係なく全部取る。以前はここで記録まで絞っており、
     * チップを押したまま忘れると、その送り主以外の利用通知が届かなくなっていた
     */
    static JSONArray getAllowedPackages(Context context) {
        return parse(prefs(context).getString(KEY_ALLOWED, "[]"));
    }

    static void setAllowedPackages(Context context, JSONArray packages) {
        prefs(context).edit().putString(KEY_ALLOWED, packages.toString()).apply();
    }

    private static JSONArray parse(String raw) {
        try {
            return new JSONArray(raw);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
}
