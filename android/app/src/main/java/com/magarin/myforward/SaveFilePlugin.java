package com.magarin.myforward;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * キャッシュに書いたファイルを、利用者が選んだ場所に保存する。
 *
 * 保存先は Android の「ファイル」で選んでもらう。端末の中・SD カード・Google ドライブ
 * などが並び、ストレージの許可は要らない。共有シートでは代わりにならない
 * （「端末に保存」が無く、並ぶのは受け取れるアプリだけ）。
 *
 * 受け取るのはファイル名だけにする。選んでいる間に端末がアプリを落とすと、Capacitor は
 * 引数を控えておき、開き直したあとに続き（onPicked）を呼ぶ。中身まで引数に入れると、
 * 控えられる大きさを超えてアプリが落ちる。
 */
@CapacitorPlugin(name = "SaveFile")
public class SaveFilePlugin extends Plugin {

    /** 保存先を選ぶ画面が無い端末。JS はこれを見て共有シートに切り替える */
    private static final String NO_PICKER = "NO_PICKER";

    private static final String NO_SOURCE = "保存するファイルが見つかりません";

    @PluginMethod
    public void save(PluginCall call) {
        File source = sourceOf(call);
        if (!source.isFile()) {
            call.reject(NO_SOURCE);
            return;
        }

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, source.getName());
        try {
            startActivityForResult(call, intent, "onPicked");
        } catch (ActivityNotFoundException e) {
            call.reject("保存先を選ぶ画面がありません", NO_PICKER, e);
        }
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri target = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        // 画面のスレッドでは書かない。ドライブなどは書き終わるまで待たされる
        execute(() -> finish(call, target));
    }

    /** target が null なら、選ばずに閉じた */
    private void finish(PluginCall call, Uri target) {
        File source = sourceOf(call);
        try {
            if (target != null) copy(source, target);
            JSObject result = new JSObject();
            result.put("saved", target != null);
            result.put("name", source.getName());
            call.resolve(result);
        } catch (IOException | RuntimeException e) {
            call.reject(source.isFile() ? "選んだ場所に書き込めませんでした" : NO_SOURCE, e);
        } finally {
            // 家計の中身をキャッシュに残さない
            source.delete();
        }
    }

    private void copy(File source, Uri target) throws IOException {
        try (InputStream in = new FileInputStream(source)) {
            // ここまでの失敗では、選んだ場所にあるものに触れていない
            OutputStream out = openForWrite(target);
            try (OutputStream closing = out) {
                byte[] buffer = new byte[64 * 1024];
                for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) closing.write(buffer, 0, n);
            } catch (IOException | RuntimeException e) {
                // 途中までのファイルを、使える控えだと思わせない
                discard(target);
                throw e;
            }
        }
    }

    /**
     * 前の中身を消してから書く（"wt"）。"w" だけでは消えないことがあり、今あるファイルを
     * 選んで上書きすると、短くなったぶんだけ前の続きが後ろに残って読めないファイルになる。
     */
    private OutputStream openForWrite(Uri target) throws IOException {
        OutputStream out;
        try {
            out = getContext().getContentResolver().openOutputStream(target, "wt");
        } catch (FileNotFoundException | IllegalArgumentException | UnsupportedOperationException e) {
            // "wt" を受け付けない保存先
            out = getContext().getContentResolver().openOutputStream(target, "w");
        }
        if (out == null) throw new FileNotFoundException(target.toString());
        return out;
    }

    private void discard(Uri target) {
        try {
            DocumentsContract.deleteDocument(getContext().getContentResolver(), target);
        } catch (Exception ignored) {
            // 消せない保存先もある。書けなかったことは呼び出し元が知らせる
        }
    }

    /** JS がキャッシュに書いたファイル。名前だけを見るので、ほかの場所は指せない */
    private File sourceOf(PluginCall call) {
        return new File(getContext().getCacheDir(), new File(call.getString("name", "")).getName());
    }
}
