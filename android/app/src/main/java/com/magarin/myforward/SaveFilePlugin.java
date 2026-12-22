package com.magarin.myforward;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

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

    /** 書いている間だけ、渡されたファイルに付ける名前。残っていれば、途中でアプリが落とされている */
    private static final String WRITING = ".writing";

    /** 上書きする前の中身の退避先。自動バックアップの一覧（autoBackup.js）がこの名前で拾う */
    private static final String KEPT_PREFIX = "myforward_kept_";

    /** 画面が作り直されると、前の画面の書き込みがまだ続いていることがある */
    private static final Object LOCK = new Object();

    @PluginMethod
    public void save(PluginCall call) {
        File source = sourceOf(call);
        if (!source.isFile()) {
            call.reject(SafeWriter.NO_SOURCE);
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
        JSObject result = new JSObject();
        result.put("saved", target != null);
        result.put("name", source.getName());
        if (target == null) {
            // 家計の中身をキャッシュに残さない
            source.delete();
            call.resolve(result);
            return;
        }
        synchronized (LOCK) {
            File writing = new File(source.getPath() + WRITING);
            source.renameTo(writing);
            try {
                result.put("verified", SafeWriter.write(writing, new Picked(target), newShelter()));
                call.resolve(result);
            } catch (SafeWriter.Failure e) {
                call.reject(e.getMessage(), e);
            } finally {
                writing.delete();
            }
        }
    }

    /**
     * 起動のたびに 1 回呼ぶ。前の書き出しが途中で止まっていれば error で知らせ、
     * 家計の中身が入った、古い受け渡し用のファイルを消す。
     */
    @PluginMethod
    public void tidy(PluginCall call) {
        JSObject result = new JSObject();
        long old = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1);
        synchronized (LOCK) {
            for (File file : filesIn(getContext().getCacheDir())) {
                String name = file.getName();
                if (name.endsWith(WRITING)) {
                    result.put("error", "前の書き出しは途中で止まりました。もう一度書き出してください"
                        + (keptSince(file.lastModified()) ? "。" + SafeWriter.KEPT : ""));
                    file.delete();
                } else if (name.matches("my_?forward[_-].*\\.(json|apk)") && file.lastModified() < old) {
                    // 送った先のアプリがあとから読むことがあるので、1 日は残す
                    file.delete();
                }
            }
            for (File file : filesIn(backups())) {
                if (file.getName().endsWith(SafeWriter.PART)) file.delete();
            }
        }
        call.resolve(result);
    }

    /** 自動バックアップと同じフォルダ */
    private File backups() {
        return new File(getContext().getFilesDir(), "backups");
    }

    private File newShelter() {
        File folder = backups();
        folder.mkdirs();
        return new File(folder, KEPT_PREFIX + new SimpleDateFormat("yyyy-MM-dd_HHmmss", Locale.US).format(new Date()) + ".json");
    }

    private boolean keptSince(long time) {
        for (File file : filesIn(backups())) {
            if (file.getName().startsWith(KEPT_PREFIX) && file.lastModified() >= time) return true;
        }
        return false;
    }

    private static File[] filesIn(File folder) {
        File[] files = folder.listFiles();
        return files == null ? new File[0] : files;
    }

    /** 利用者が選んだ場所 */
    private final class Picked implements SafeWriter.Target {

        private final Uri uri;
        private final ContentResolver resolver = getContext().getContentResolver();

        Picked(Uri uri) {
            this.uri = uri;
        }

        @Override
        public InputStream read() throws IOException {
            InputStream in = resolver.openInputStream(uri);
            if (in == null) throw new FileNotFoundException(uri.toString());
            return in;
        }

        /**
         * 前の中身を消してから書く（"wt"）。"w" だけでは消えないことがあり、今あるファイルを
         * 選んで上書きすると、短くなったぶんだけ前の続きが後ろに残って読めないファイルになる。
         */
        @Override
        public OutputStream write() throws IOException {
            OutputStream out;
            try {
                out = resolver.openOutputStream(uri, "wt");
            } catch (FileNotFoundException | IllegalArgumentException | UnsupportedOperationException e) {
                // "wt" を受け付けない保存先
                out = resolver.openOutputStream(uri, "w");
            }
            if (out == null) throw new FileNotFoundException(uri.toString());
            return new Synced(out);
        }

        @Override
        public void delete() {
            try {
                DocumentsContract.deleteDocument(resolver, uri);
            } catch (Exception ignored) {
                // 消せない保存先もある。書けなかったことは呼び出し元が知らせる
            }
        }

        @Override
        public long size() {
            return column(Document.COLUMN_SIZE);
        }

        @Override
        public long modifiedAt() {
            return column(Document.COLUMN_LAST_MODIFIED);
        }

        /** すぐに読める保存先は待たせない。合わせて 5 秒 */
        @Override
        public void settle(int attempt) {
            SystemClock.sleep(attempt * 500L);
        }

        private long column(String name) {
            try (Cursor c = resolver.query(uri, new String[] { name }, null, null, null)) {
                return c != null && c.moveToFirst() && !c.isNull(0) ? c.getLong(0) : SafeWriter.UNKNOWN;
            } catch (RuntimeException e) {
                return SafeWriter.UNKNOWN;
            }
        }
    }

    /**
     * flush() で、端末に書き終わるまで待つ。
     *
     * 空きが無い・SD カードが壊れているといった失敗は、ここで初めて分かることがある。待たずに
     * 読み返すと、まだメモリにあるだけの中身が返り、書けたように見える。
     */
    private static final class Synced extends FilterOutputStream {

        Synced(OutputStream out) {
            super(out);
        }

        @Override
        public void write(byte[] bytes, int from, int length) throws IOException {
            out.write(bytes, from, length);
        }

        @Override
        public void flush() throws IOException {
            out.flush();
            if (!(out instanceof FileOutputStream)) return;
            try {
                Os.fsync(((FileOutputStream) out).getFD());
            } catch (ErrnoException e) {
                // 書けていないと分かるものだけを失敗にする。ほかは「待つ仕組みが無い」（クラウドなど。
                // 返す番号は保存先しだい）で、失敗にすると、書けているのに保存できない場所になる。
                // 中身は、このあと読み返して確かめる
                if (e.errno == OsConstants.EIO || e.errno == OsConstants.ENOSPC || e.errno == OsConstants.EDQUOT) {
                    throw new IOException(e);
                }
            }
        }
    }

    /** JS がキャッシュに書いたファイル。名前だけを見るので、ほかの場所は指せない */
    private File sourceOf(PluginCall call) {
        return new File(getContext().getCacheDir(), new File(call.getString("name", "")).getName());
    }
}
