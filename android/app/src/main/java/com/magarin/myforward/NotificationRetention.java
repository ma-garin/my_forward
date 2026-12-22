package com.magarin.myforward;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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

    /** 数字のある記録（支出になりうるもの）の上限 */
    static final int MAX_RECORDS = 300;
    /**
     * 本文の無い記録の上限。枠を分けないと、会話の通知がたまっただけで
     * まだ読んでいないカードの利用通知が押し出される
     */
    static final int MAX_WITHOUT_TEXT = 50;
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
     * ただし先の方に数字が無ければ、数字のある方に替える（グループの見出しと本体が
     * 同じ時刻で届くと、見出しだけが残って金額のある本体が消える）。
     */
    static JSONArray merge(JSONArray current, List<JSONObject> added, long now) {
        Map<String, JSONObject> unique = new LinkedHashMap<>();
        for (int i = 0; i < current.length(); i++) collect(current.optJSONObject(i), now, unique);
        for (JSONObject record : added) collect(record, now, unique);
        List<JSONObject> all = new ArrayList<>(unique.values());

        // 通知欄から拾い直した古い通知が後から足されても、件数を超えて落ちるのは古い方
        Collections.sort(all, (a, b) -> Long.compare(b.optLong("postTime"), a.optLong("postTime")));

        JSONArray result = new JSONArray();
        int withDigit = 0;
        int withoutText = 0;
        for (JSONObject record : all) {
            boolean keep = hasDigit(record)
                ? withDigit++ < MAX_RECORDS
                : withoutText++ < MAX_WITHOUT_TEXT;
            if (keep) result.put(record);
        }
        return result;
    }

    private static void collect(JSONObject record, long now, Map<String, JSONObject> out) {
        if (record == null) return;
        long postTime = record.optLong("postTime");
        if (now - postTime > MAX_AGE_MS) return;
        String key = postTime + "|" + record.optString("packageName");
        JSONObject kept = out.get(key);
        boolean digit = hasDigit(record);
        if (kept != null && (!digit || hasDigit(kept))) return;
        out.put(key, digit ? record : withoutText(record));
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
