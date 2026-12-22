package com.magarin.myforward;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class NotificationRetentionTest {

    private static final long NOW = 1_800_000_000_000L;
    private static final long DAY = 24L * 60 * 60 * 1000;

    private static JSONObject record(String pkg, long postTime, String text) throws Exception {
        return new JSONObject().put("packageName", pkg).put("postTime", postTime).put("text", text);
    }

    private static JSONArray merge(JSONObject... added) {
        return NotificationRetention.merge(new JSONArray(), Arrays.asList(added), NOW);
    }

    @Test
    public void 数字の無い通知は送り主と時刻だけ残す() throws Exception {
        JSONObject r = record("jp.example.chat", NOW, "今から帰るね").put("title", "家族").put("allText", "家族\n今から帰るね");
        JSONObject kept = merge(r).getJSONObject(0);
        assertEquals("jp.example.chat", kept.getString("packageName"));
        assertEquals(NOW, kept.getLong("postTime"));
        assertTrue(kept.getBoolean("redacted"));
        assertFalse(kept.toString().contains("帰る"));
        assertFalse(kept.toString().contains("家族"));
    }

    @Test
    public void 半角でも全角でも数字があれば本文を残す() throws Exception {
        JSONArray result = merge(record("a", NOW, "利用金額 1,840円"), record("b", NOW, "利用金額 １，８４０円"));
        assertEquals("利用金額 1,840円", result.getJSONObject(0).getString("text"));
        assertEquals("利用金額 １，８４０円", result.getJSONObject(1).getString("text"));
    }

    @Test
    public void 決め打ちの欄に無く全体から拾った文字にだけ数字があっても残す() throws Exception {
        JSONObject r = record("jp.co.jcb.my", NOW, "").put("allText", "【利用金額】1,840円");
        assertEquals("【利用金額】1,840円", merge(r).getJSONObject(0).getString("allText"));
    }

    @Test
    public void 文字の無い通知には伏せた印を付けない() throws Exception {
        assertFalse(merge(record("a", NOW, "")).getJSONObject(0).has("redacted"));
    }

    @Test
    public void 三十日を過ぎた記録は落とす() throws Exception {
        JSONArray result = merge(
            record("ちょうど", NOW - 30 * DAY, "1円"), record("過ぎた", NOW - 30 * DAY - 1, "1円"));
        assertEquals(1, result.length());
        assertEquals("ちょうど", result.getJSONObject(0).getString("packageName"));
    }

    @Test
    public void 三百件を超えたら足した順ではなく古いものから落とす() throws Exception {
        List<JSONObject> added = new ArrayList<>();
        for (int i = 0; i < 300; i++) added.add(record("a", NOW - i, "1円"));
        added.add(record("a", NOW - 1000, "1円"));
        added.add(record("a", NOW + 1, "1円"));
        JSONArray result = NotificationRetention.merge(new JSONArray(), added, NOW);
        assertEquals(300, result.length());
        assertEquals(NOW + 1, result.getJSONObject(0).getLong("postTime"));
        assertEquals(NOW - 298, result.getJSONObject(299).getLong("postTime"));
    }

    @Test
    public void 会話三百件でもカード通知が残る() throws Exception {
        List<JSONObject> added = new ArrayList<>();
        added.add(record("vpass", NOW - DAY, "金額：1,320円"));
        for (int i = 0; i < 300; i++) added.add(record("chat", NOW - i, "こんにちは"));
        JSONArray result = NotificationRetention.merge(new JSONArray(), added, NOW);
        assertEquals(51, result.length());
        assertEquals(NOW - 49, result.getJSONObject(49).getLong("postTime"));
        assertEquals("金額：1,320円", result.getJSONObject(50).getString("text"));
    }

    @Test
    public void 数字のある記録が三百件あっても本文なしの記録は残る() throws Exception {
        List<JSONObject> added = new ArrayList<>();
        for (int i = 0; i < 300; i++) added.add(record("a", NOW - i, "1円"));
        added.add(record("chat", NOW - DAY, "こんにちは"));
        JSONArray result = NotificationRetention.merge(new JSONArray(), added, NOW);
        assertEquals(301, result.length());
        assertEquals("chat", result.getJSONObject(300).getString("packageName"));
    }

    @Test
    public void 同じ時刻の見出しと本体はどちらが先でも数字のある方を残す() throws Exception {
        JSONObject heading = record("jp.co.jcb.my", NOW, "新着のお知らせ");
        JSONObject body = record("jp.co.jcb.my", NOW, "利用金額 1,840円");
        for (JSONArray result : Arrays.asList(merge(heading, body), merge(body, heading))) {
            assertEquals(1, result.length());
            assertEquals("利用金額 1,840円", result.getJSONObject(0).getString("text"));
        }
        // 見出しだけが先に貯まっていて、本体が後から届いたとき
        JSONArray later = NotificationRetention.merge(merge(heading), Arrays.asList(body), NOW);
        assertEquals("利用金額 1,840円", later.getJSONObject(0).getString("text"));
    }

    @Test
    public void 既に貯まっている分も同じ決まりで整える() throws Exception {
        JSONArray old = new JSONArray()
            .put(record("a", NOW, "こんにちは")).put(record("b", NOW - 31 * DAY, "500円"));
        JSONArray result = NotificationRetention.merge(old, Collections.<JSONObject>emptyList(), NOW);
        assertEquals(1, result.length());
        assertFalse(result.getJSONObject(0).has("text"));
    }

    @Test
    public void 同じ通知を足しても何度整えても中身は変わらない() throws Exception {
        JSONArray first = merge(record("a", NOW, "500円"), record("b", NOW - 1, "こんにちは"));
        String saved = first.toString();
        JSONArray again = NotificationRetention.merge(new JSONArray(saved),
            Arrays.asList(record("a", NOW, "500円"), record("b", NOW - 1, "こんにちは")), NOW);
        assertEquals(saved, again.toString());
    }
}
