package com.magarin.myforward;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * 通知の記録を「何を・いつまで・何件」残すかの決まり。
 *
 * 通知は全アプリぶん届く。支出になりうるのは金額（＝数字）を含むものだけなので、
 * 数字の無い通知（会話など）の本文は持たない。送り主と時刻は残し、
 * 「届いたが使えなかった」ことは設定画面で追えるようにする。
 *
 * 送り主では選り分けない。以前そうして利用通知を黙って捨てていた。
 * 端末が無くても確かめられるよう、Android の部品には触らない。
 */
final class NotificationRetention {

    static final int MAX_RECORDS = 300;
    static final long MAX_AGE_MS = TimeUnit.DAYS.toMillis(30);

    /** 本文を残さなかった印。空の通知と見分けるため */
    static final String KEY_REDACTED = "redacted";

    private static final String[] TEXT_KEYS = {
        "title", "text", "bigText", "subText", "infoText", "ticker", "allText",
    };

    private NotificationRetention() {}

    /**
     * 貯まっている分と新しい分を合わせ、決まりどおりに整える（新しい順）。
     * 同じ通知（送り主と投稿時刻が同じ）は先にある方、つまり current を残す。
     */
    static JSONArray merge(JSONArray current, List<JSONObject> added, long now) {
        List<JSONObject> all = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < current.length(); i++) collect(current.optJSONObject(i), now, seen, all);
        for (JSONObject record : added) collect(record, now, seen, all);

        // 通知欄から拾い直した古い通知が後から足されても、件数を超えて落ちるのは古い方
        Collections.sort(all, (a, b) -> Long.compare(b.optLong("postTime"), a.optLong("postTime")));

        JSONArray result = new JSONArray();
        for (JSONObject record : all) {
            if (result.length() >= MAX_RECORDS) break;
            result.put(record);
        }
        return result;
    }

    private static void collect(JSONObject record, long now, Set<String> seen, List<JSONObject> out) {
        if (record == null) return;
        long postTime = record.optLong("postTime");
        if (now - postTime > MAX_AGE_MS) return;
        if (!seen.add(postTime + "|" + record.optString("packageName"))) return;
        out.add(hasDigit(record) ? record : withoutText(record));
    }

    /** どこかの文字に数字があるか。Character.isDigit は全角（０〜９）も数字とみなす */
    private static boolean hasDigit(JSONObject record) {
        for (String key : TEXT_KEYS) {
            String value = record.optString(key);
            for (int i = 0; i < value.length(); i++) {
                if (Character.isDigit(value.charAt(i))) return true;
            }
        }
        return false;
    }

    private static JSONObject withoutText(JSONObject record) {
        boolean hadText = record.optBoolean(KEY_REDACTED);
        for (String key : TEXT_KEYS) hadText |= !record.optString(key).isEmpty();

        try {
            JSONObject kept = new JSONObject();
            kept.put("packageName", record.optString("packageName"));
            kept.put("postTime", record.optLong("postTime"));
            if (hadText) kept.put(KEY_REDACTED, true);
            return kept;
        } catch (org.json.JSONException e) {
            // 文字列・整数・真偽値を入れるだけなので起きない。起きても本文は残さない
            return new JSONObject();
        }
    }
}
