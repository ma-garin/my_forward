package com.magarin.myforward;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * ホーム画面ウィジェット（今週の生活費）。
 *
 * ウィジェットは別プロセスから描かれるので WebView の localStorage は読めない。
 * アプリ側が計算した結果を SharedPreferences に写しておき、ここはそれを
 * 貼るだけにしている（書き込みは WidgetBridgePlugin）。
 *
 * 中身はアプリが最後に書いた時点の値。週が変わると「今週」の意味がずれるため、
 * 保存した週の範囲に今日が入っていなければ数字を出さず、開いて更新するよう促す。
 */
public class LivingWidgetProvider extends AppWidgetProvider {

    static final String PREFS = "widget_living";
    static final String KEY_USED = "used";
    static final String KEY_BUDGET = "budget";
    static final String KEY_REMAIN = "remain";
    static final String KEY_PCT = "pct";
    static final String KEY_WEEK_FROM = "weekFrom";
    static final String KEY_WEEK_TO = "weekTo";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            manager.updateAppWidget(id, buildViews(context));
        }
    }

    /** アプリ側から数字が変わったときに呼ぶ */
    static void refreshAll(Context context) {
        WidgetCommon.refresh(context, LivingWidgetProvider.class, buildViews(context));
    }

    private static RemoteViews buildViews(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_living);

        boolean fresh = isCurrentWeek(prefs);
        boolean hasData = prefs.contains(KEY_USED);

        if (hasData && fresh) {
            int budget = prefs.getInt(KEY_BUDGET, 0);
            int remain = prefs.getInt(KEY_REMAIN, 0);
            if (budget <= 0) {
                views.setTextViewText(R.id.widget_value, WidgetCommon.yen(prefs.getInt(KEY_USED, 0)));
                views.setTextViewText(R.id.widget_sub, "予算未設定");
            } else if (remain <= 0) {
                views.setTextViewText(R.id.widget_value, "超過 " + WidgetCommon.yen(-remain));
                views.setTextViewText(R.id.widget_sub, WidgetCommon.yen(prefs.getInt(KEY_USED, 0)) + " / " + WidgetCommon.yen(budget));
            } else {
                // 今日使える額は日付が変わるだけで動くので、アプリの計算を待たずにここで割る
                int days = daysLeft(prefs.getString(KEY_WEEK_TO, null));
                views.setTextViewText(R.id.widget_value, "今日 " + WidgetCommon.yen(remain / days));
                views.setTextViewText(R.id.widget_sub, "残額 " + WidgetCommon.yen(remain) + "・残り" + days + "日");
            }
            views.setProgressBar(R.id.widget_bar, 100, clamp(prefs.getInt(KEY_PCT, 0)), false);
            views.setViewVisibility(R.id.widget_bar, budget > 0 ? View.VISIBLE : View.GONE);
        } else {
            // 週が変わったあとは、前の週の数字を「今週」として出さない
            views.setTextViewText(R.id.widget_value, "—");
            views.setTextViewText(R.id.widget_sub, hasData ? "タップして更新" : "アプリを開いてください");
            views.setViewVisibility(R.id.widget_bar, View.GONE);
        }

        views.setOnClickPendingIntent(R.id.widget_root, WidgetCommon.open(context, null, 0));
        views.setOnClickPendingIntent(R.id.widget_add, WidgetCommon.open(context, "myforward://add", 1));
        return views;
    }

    /** 保存した週の範囲に今日が入っているか */
    private static boolean isCurrentWeek(SharedPreferences prefs) {
        String from = prefs.getString(KEY_WEEK_FROM, null);
        String to = prefs.getString(KEY_WEEK_TO, null);
        if (from == null || to == null) return false;
        String today = WidgetCommon.today();
        return from.compareTo(today) <= 0 && today.compareTo(to) <= 0;
    }

    /** 今日から週の終わり（to）までの日数。今日を含む。最低 1 */
    private static int daysLeft(String to) {
        if (to == null) return 1;
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Date today = f.parse(WidgetCommon.today());
            Date end = f.parse(to);
            long days = Math.round((end.getTime() - today.getTime()) / 86_400_000.0) + 1;
            return (int) Math.max(1, days);
        } catch (java.text.ParseException e) {
            return 1;
        }
    }

    private static int clamp(int pct) {
        return Math.max(0, Math.min(100, pct));
    }
}
